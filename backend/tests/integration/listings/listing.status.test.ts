import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
} from "vitest";

import { randomUUID } from "node:crypto";
import request from "supertest";

import app from "../../../src/app.js";
import prisma from "../../../src/db/prisma.js";

import {
    changeListingStatus,
} from "../../../src/modules/listings/listing.service.js";

import {
    readDatabaseClock,
} from "../../../src/modules/listings/listing.transaction.js";

describe("Listing lifecycle", () => {
    const marker = randomUUID();
    const listingIds: string[] = [];
    const userIds: string[] = [];

    let collegeId: string;
    let ownerId: string;
    let borrowerId: string;
    let listingId: string;
    let categoryId: number;

    beforeAll(async () => {
        const college = await prisma.college.create({
            data: { name: `Lifecycle ${marker}` },
        });

        collegeId = college.id;

        const category = await prisma.category.findUniqueOrThrow({
            where: { slug: "others" },
        });

        categoryId = category.id;

        const owner = await prisma.user.create({
            data: {
                googleSub: `${marker}-owner`,
                email: `${marker}-owner@example.com`,
                name: "Owner",
                collegeId,
            },
        });

        ownerId = owner.id;
        userIds.push(ownerId);

        const borrower = await prisma.user.create({
            data: {
                googleSub: `${marker}-borrower`,
                email: `${marker}-borrower@example.com`,
                name: "Borrower",
                collegeId,
            },
        });

        borrowerId = borrower.id;
        userIds.push(borrowerId);
    });

    beforeEach(async () => {
        const listing = await prisma.listing.create({
            data: {
                ownerId,
                collegeId,
                categoryId,
                title: "Lifecycle test listing",
                description: "Test listing",
                condition: "GOOD",
                dailyPrice: "50.00",
                preferredPickupLocation: "Library",

                images: {
                    create: {
                        position: 1,
                        imageUrl:
                            "https://res.cloudinary.com/test/image/upload/item.webp",
                        cloudinaryPublicId: randomUUID(),
                    },
                },
            },
        });

        listingId = listing.id;
        listingIds.push(listingId);
    });

    afterAll(async () => {
        await prisma.notificationOutbox.deleteMany({
            where: {
                booking: {
                    listingId: { in: listingIds },
                },
            },
        });

        await prisma.calendarClaim.deleteMany({
            where: { listingId: { in: listingIds } },
        });

        await prisma.booking.deleteMany({
            where: { listingId: { in: listingIds } },
        });

        await prisma.listing.deleteMany({
            where: { id: { in: listingIds } },
        });

        await prisma.user.deleteMany({
            where: { id: { in: userIds } },
        });

        if (collegeId) {
            await prisma.college.delete({
                where: { id: collegeId },
            });
        }
    });

    async function createBooking(
        status: "PENDING" | "CONFIRMED" | "ACTIVE",
        stale = false,
    ) {
        const { now, today } = await readDatabaseClock(prisma);
        const hour = 3_600_000;

        const date = new Date(`${today}T00:00:00.000Z`);

        const offset =
            status === "ACTIVE" ? 0 :
            status === "CONFIRMED" ? (stale ? -1 : 2) :
            1;

        date.setUTCDate(date.getUTCDate() + offset);

        const createdAt = new Date(
            now.getTime() - (stale ? 72 : 1) * hour
        );

        const booking = await prisma.booking.create({
            data: {
                listingId,
                borrowerId,
                startDate: date,
                endDate: date,
                dailyPriceSnapshot: "50.00",
                status,
                createdAt,

                pendingExpiresAt: new Date(
                    Math.min(
                        createdAt.getTime() + 48 * hour,
                        date.getTime() + 18.5 * hour
                    )
                ),

                approvedAt: status === "PENDING"
                    ? null
                    : new Date(createdAt.getTime() + 60_000),

                actualHandoverAt: status === "ACTIVE"
                    ? now
                    : null,

                borrowerContactEmail: "borrower@example.com",
                lenderContactEmail: status === "PENDING"
                    ? null
                    : "owner@example.com",
            },
        });

        if (status !== "PENDING") {
            await prisma.calendarClaim.create({
                data: {
                    listingId,
                    bookingId: booking.id,
                    claimDate: date,
                    claimType: "RESERVATION",
                },
            });
        }

        return booking;
    }

    it("pauses, rejects pending requests and preserves commitments", async () => {
        const pending = await createBooking("PENDING");
        const confirmed = await createBooking("CONFIRMED");

        const result = await changeListingStatus(
            ownerId, listingId, "PAUSED"
        );

        expect(result.listing.status).toBe("PAUSED");
        expect(result.rejectedPendingCount).toBe(1);

        const rejected = await prisma.booking.findUniqueOrThrow({
            where: { id: pending.id },
        });

        expect(rejected.status).toBe("REJECTED");
        expect(rejected.closedReason).toBe("LISTING_PAUSED");
        expect(rejected.borrowerContactEmail).toBeNull();

        expect(await prisma.notificationOutbox.count({
            where: {
                bookingId: pending.id,
                recipientId: borrowerId,
                eventType: "BOOKING_REJECTED",
            },
        })).toBe(1);

        expect(await prisma.booking.findUnique({
            where: { id: confirmed.id },
        })).toMatchObject({
            status: "CONFIRMED",
        });

        expect(await prisma.calendarClaim.count({
            where: { bookingId: confirmed.id },
        })).toBe(1);

        const repeated = await changeListingStatus(
            ownerId, listingId, "PAUSED"
        );

        expect(repeated.rejectedPendingCount).toBe(0);
        expect(repeated.listing.updatedAt)
            .toBe(result.listing.updatedAt);

        const resumed = await changeListingStatus(
            ownerId, listingId, "PUBLISHED"
        );

        expect(resumed.listing.status).toBe("PUBLISHED");

        expect(await prisma.booking.findUnique({
            where: { id: pending.id },
        })).toMatchObject({
            status: "REJECTED",
        });
    });

    it.each(["CONFIRMED", "ACTIVE"] as const)(
        "prevents archiving with a %s booking",
        async status => {
            await createBooking(status);
            const expired = await createBooking("PENDING", true);

            await expect(
                changeListingStatus(ownerId, listingId, "ARCHIVED")
            ).rejects.toMatchObject({
                statusCode: 409,
                code: "COMMITMENT_EXISTS",
            });

            // Reconciliation must survive the business rejection.
            expect(await prisma.booking.findUnique({
                where: { id: expired.id },
            })).toMatchObject({
                status: "EXPIRED",
                closedReason: "PENDING_EXPIRED",
            });

            expect(await prisma.listing.findUnique({
                where: { id: listingId },
            })).toMatchObject({
                status: "PUBLISHED",
            });
        }
    );

    it("archives after reconciling confirmed no-shows", async () => {
        const noShow = await createBooking("CONFIRMED", true);
        const pending = await createBooking("PENDING");

        const result = await changeListingStatus(
            ownerId, listingId, "ARCHIVED"
        );

        expect(result.listing.status).toBe("ARCHIVED");
        expect(result.rejectedPendingCount).toBe(1);
        expect(result.listing.images).toHaveLength(1);

        expect(await prisma.booking.findUnique({
            where: { id: noShow.id },
        })).toMatchObject({
            status: "EXPIRED",
            closedReason: "NO_SHOW",
        });

        expect(await prisma.calendarClaim.count({
            where: { bookingId: noShow.id },
        })).toBe(0);

        expect(await prisma.booking.findUnique({
            where: { id: pending.id },
        })).toMatchObject({
            status: "REJECTED",
            closedReason: "LISTING_ARCHIVED",
        });

        const repeated = await changeListingStatus(
            ownerId, listingId, "ARCHIVED"
        );

        expect(repeated.rejectedPendingCount).toBe(0);
        expect(repeated.listing.updatedAt)
            .toBe(result.listing.updatedAt);

        await expect(
            changeListingStatus(ownerId, listingId, "PUBLISHED")
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "INVALID_STATE",
        });
    });

    it("prevents non-owners from changing listing status", async () => {
        await expect(
            changeListingStatus(borrowerId, listingId, "PAUSED")
        ).rejects.toMatchObject({
            statusCode: 403,
            code: "FORBIDDEN",
        });

        await changeListingStatus(ownerId, listingId, "PAUSED");

        await expect(
            changeListingStatus(borrowerId, listingId, "PUBLISHED")
        ).rejects.toMatchObject({
            statusCode: 404,
            code: "NOT_FOUND",
        });
    });

    it("requires authentication", async () => {
        await request(app)
            .patch(`/api/v1/listings/${listingId}/status`)
            .send({ status: "PAUSED" })
            .expect(401);
    });
});