import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it,
} from "vitest";

import { randomUUID } from "node:crypto";
import request from "supertest";

import app from "../../../src/app.js";
import prisma from "../../../src/db/prisma.js";

import {
    changeListingBlocks,
    getListingAvailability,
} from "../../../src/modules/listings/listing.availability.service.js";

import {
    readDatabaseClock,
} from "../../../src/modules/listings/listing.transaction.js";

import {
    browseListings,
    changeListingStatus,
} from "../../../src/modules/listings/listing.service.js";

import {
    browseListingsQuerySchema,
} from "../../../src/modules/listings/listing.validators.js";

describe("Listing availability", () => {
    const marker = randomUUID();
    const listingIds: string[] = [];
    const userIds: string[] = [];

    let collegeId: string;
    let ownerId: string;
    let listingId: string;
    let pausedId: string;
    let today: string;
    let activeBookingId: string;
    let borrowerId: string;

    function dateAt(offset: number): Date {
        const date = new Date(`${today}T00:00:00.000Z`);
        date.setUTCDate(date.getUTCDate() + offset);
        return date;
    }

    function dateString(offset: number): string {
        return dateAt(offset).toISOString().slice(0, 10);
    }

    beforeAll(async () => {
        const clock = await readDatabaseClock(prisma);
        today = clock.today;

        const college = await prisma.college.create({
            data: { name: `Availability ${marker}` },
        });

        collegeId = college.id;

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

        userIds.push(borrower.id);

        const category = await prisma.category.findUniqueOrThrow({
            where: { slug: "others" },
        });

        async function createListing(status: string) {
            const listing = await prisma.listing.create({
                data: {
                    ownerId,
                    collegeId,
                    categoryId: category.id,
                    title: "Availability test",
                    description: "Test listing",
                    condition: "GOOD",
                    dailyPrice: "50.00",
                    preferredPickupLocation: "Library",
                    status,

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

            listingIds.push(listing.id);
            return listing.id;
        }

        listingId = await createListing("PUBLISHED");
        pausedId = await createListing("PAUSED");

        await prisma.calendarClaim.create({
            data: {
                listingId,
                claimDate: dateAt(1),
                claimType: "BLOCK",
            },
        });

        async function createBooking(
            status: "ACTIVE" | "CONFIRMED" | "PENDING",
            offset: number,
        ) {
            const now = clock.now.getTime();
            const hour = 3_600_000;

            const createdAt = new Date(
                now - (status === "ACTIVE" ? 72 : 1) * hour
            );

            const booking = await prisma.booking.create({
                data: {
                    listingId,
                    borrowerId: borrower.id,
                    startDate: dateAt(offset),
                    endDate: dateAt(offset),
                    dailyPriceSnapshot: "50.00",
                    status,
                    createdAt,

                    pendingExpiresAt: new Date(
                        Math.min(
                            createdAt.getTime() + 48 * hour,
                            dateAt(offset).getTime() + 18.5 * hour
                        )
                    ),

                    approvedAt: status === "PENDING"
                        ? null
                        : new Date(createdAt.getTime() + 60_000),

                    actualHandoverAt: status === "ACTIVE"
                        ? new Date(now - 24 * hour)
                        : null,

                    borrowerContactEmail: borrower.email,
                    lenderContactEmail: status === "PENDING"
                        ? null
                        : owner.email,
                },
            });

            if (status !== "PENDING") {
                await prisma.calendarClaim.create({
                    data: {
                        listingId,
                        bookingId: booking.id,
                        claimType: "RESERVATION",
                        claimDate: dateAt(offset),
                    },
                });
            }

            return booking;
        }

        const active = await createBooking("ACTIVE", -1);
        activeBookingId = active.id;

        await createBooking("CONFIRMED", 2);
        await createBooking("PENDING", 3);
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

    it("returns the correct calendar states and overdue warning", async () => {
        const result = await getListingAvailability(
            listingId,
            dateString(-1),
            dateString(3)
        );

        expect(result.currentlyOverdue).toBe(true);

        expect(result.days.map(day => day.state)).toEqual([
            "PAST",
            "PHYSICALLY_UNAVAILABLE",
            "BLOCKED",
            "RESERVED",
            "AVAILABLE",
        ]);

        // A return today must not allow same-day turnover.
        const { now } = await readDatabaseClock(prisma);

        await prisma.booking.update({
            where: { id: activeBookingId },
            data: {
                status: "COMPLETED",
                actualReturnAt: now,
                closedAt: now,
                updatedAt: now,

                borrowerContactEmail: null,
                borrowerContactPhone: null,
                lenderContactEmail: null,
                lenderContactPhone: null,
            },
        });

        const returned = await getListingAvailability(
            listingId, today, today
        );

        expect(returned.currentlyOverdue).toBe(false);
        expect(returned.days[0]?.state)
            .toBe("PHYSICALLY_UNAVAILABLE");
    });

    it("allows only owners to view hidden calendars", async () => {
        await expect(
            getListingAvailability(pausedId, today, today)
        ).rejects.toMatchObject({
            statusCode: 404,
        });

        const result = await getListingAvailability(
            pausedId, today, today, ownerId
        );

        expect(result.days[0]?.state).toBe("UNAVAILABLE");
    });

    it("allows public calendar access", async () => {
        await request(app)
            .get(`/api/v1/listings/${listingId}/availability`)
            .query({
                startDate: today,
                endDate: dateString(2),
            })
            .expect(200);
    });

    it("rejects calendar ranges exceeding 90 days", async () => {
        await request(app)
            .get(`/api/v1/listings/${listingId}/availability`)
            .query({
                startDate: today,
                endDate: dateString(90),
            })
            .expect(400);
    });

    it("blocks dates and atomically rejects overlapping pending requests", async () => {
        const { now } = await readDatabaseClock(prisma);

        const pending = await prisma.booking.create({
            data: {
                listingId,
                borrowerId,
                startDate: dateAt(7),
                endDate: dateAt(8),
                status: "PENDING",
                dailyPriceSnapshot: "50.00",
                borrowerContactEmail: "borrower@example.com",
                pendingExpiresAt: new Date(
                    now.getTime() + 3_600_000
                ),
            },
        });

        const result = await changeListingBlocks(
            ownerId,
            listingId,
            dateString(5),
            dateString(7),
            "block"
        );

        expect(result).toMatchObject({
            addedDays: 3,
            rejectedPendingCount: 1,
        });

        expect(await prisma.booking.findUnique({
            where: { id: pending.id },
        })).toMatchObject({
            status: "REJECTED",
            closedReason: "LENDER_BLOCKED",
            borrowerContactEmail: null,
        });

        expect(await prisma.notificationOutbox.count({
            where: {
                bookingId: pending.id,
                recipientId: borrowerId,
                eventType: "BOOKING_REJECTED",
            },
        })).toBe(1);

        const repeated = await changeListingBlocks(
            ownerId,
            listingId,
            dateString(5),
            dateString(7),
            "block"
        );

        expect(repeated).toMatchObject({
            addedDays: 0,
            rejectedPendingCount: 0,
        });
    });

    it("rejects the entire range when a reservation conflicts", async () => {
        // The existing fixture reserves day 2.
        await expect(
            changeListingBlocks(
                ownerId,
                listingId,
                dateString(2),
                dateString(3),
                "block"
            )
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "BOOKING_CONFLICT",
        });

        expect(await prisma.calendarClaim.count({
            where: {
                listingId,
                claimType: "BLOCK",
                claimDate: dateAt(3),
            },
        })).toBe(0);
    });

    it("unblocks manual days without deleting reservations", async () => {
        await changeListingBlocks(
            ownerId,
            listingId,
            dateString(4),
            dateString(4),
            "block"
        );

        const result = await changeListingBlocks(
            ownerId,
            listingId,
            dateString(2),
            dateString(4),
            "unblock"
        );

        expect(result).toMatchObject({
            removedDays: 1,
        });

        expect(await prisma.calendarClaim.count({
            where: {
                listingId,
                claimType: "RESERVATION",
                claimDate: dateAt(2),
            },
        })).toBe(1);

        const repeated = await changeListingBlocks(
            ownerId,
            listingId,
            dateString(2),
            dateString(4),
            "unblock"
        );

        expect(repeated).toMatchObject({
            removedDays: 0,
        });
    });

    it("serializes concurrent overlapping block requests", async () => {
        const results = await Promise.all([
            changeListingBlocks(
                ownerId,
                listingId,
                dateString(10),
                dateString(12),
                "block"
            ),

            changeListingBlocks(
                ownerId,
                listingId,
                dateString(11),
                dateString(13),
                "block"
            ),
        ]);

        const totalAdded = results.reduce(
            (sum, result) =>
                sum + ("addedDays" in result ? result.addedDays : 0),
            0
        );

        expect(totalAdded).toBe(4);

        expect(await prisma.calendarClaim.count({
            where: {
                listingId,
                claimType: "BLOCK",
                claimDate: {
                    gte: dateAt(10),
                    lte: dateAt(13),
                },
            },
        })).toBe(4);
    });

    it("rejects today and dates beyond the allowed horizon", async () => {
        await expect(
            changeListingBlocks(
                ownerId, listingId, today, today, "block"
            )
        ).rejects.toMatchObject({
            statusCode: 400,
            code: "VALIDATION_ERROR",
        });

        await expect(
            changeListingBlocks(
                ownerId,
                listingId,
                dateString(366),
                dateString(366),
                "block"
            )
        ).rejects.toMatchObject({
            statusCode: 400,
            code: "VALIDATION_ERROR",
        });
    });

    it("prevents non-owners from blocking dates", async () => {
        await expect(
            changeListingBlocks(
                borrowerId,
                listingId,
                dateString(20),
                dateString(20),
                "block"
            )
        ).rejects.toMatchObject({
            statusCode: 403,
            code: "FORBIDDEN",
        });
    });

    it("keeps marketplace filtering consistent with calendar availability", async () => {
        for (const offset of [0, 1, 2, 3]) {
            const date = dateString(offset);

            const calendar = await getListingAvailability(
                listingId, date, date
            );

            const marketplace = await browseListings(
                browseListingsQuerySchema.parse({
                    collegeId,
                    startDate: date,
                    endDate: date,
                })
            );

            const available =
                calendar.days[0]?.state === "AVAILABLE";

            expect(
                marketplace.data.some(item => item.id === listingId)
            ).toBe(available);
        }
    });

    it("allows blocking paused listings but rejects archived listings", async () => {
        const date = dateString(20);

        const result = await changeListingBlocks(
            ownerId, pausedId, date, date, "block"
        );

        expect(result).toMatchObject({
            addedDays: 1,
        });

        await changeListingStatus(
            ownerId, pausedId, "ARCHIVED"
        );

        for (const action of ["block", "unblock"] as const) {
            await expect(
                changeListingBlocks(
                    ownerId, pausedId, date, date, action
                )
            ).rejects.toMatchObject({
                statusCode: 409,
                code: "INVALID_STATE",
            });
        }
    });
});