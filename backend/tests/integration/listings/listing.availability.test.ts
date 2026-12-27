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
    getListingAvailability,
} from "../../../src/modules/listings/listing.availability.service.js";

import {
    readDatabaseClock,
} from "../../../src/modules/listings/listing.transaction.js";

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
});