import {
    describe,
    expect,
    it,
    vi,
    beforeEach,
    afterEach,
} from "vitest";

import { randomUUID } from "node:crypto";

import prisma from "../../../src/db/prisma.js";

import {
    createBooking,
    getBookings,
    getBookingDetail
} from "../../../src/modules/bookings/booking.service.js";

import {
    createBookingSchema,
    bookingsQuerySchema
} from "../../../src/modules/bookings/booking.validators.js";

import * as bookingRepository
    from "../../../src/modules/bookings/booking.repository.js";

import {
    readDatabaseClock,
} from "../../../src/modules/listings/listing.transaction.js";

import {
    parseDateOnly,
    formatDateOnly,
} from "../../../src/utils/calendar-date.js";

let ownerId: string;
let borrowerId: string;
let otherBorrowerId: string;
let listingId: string;
let collegeId: string;
let today: string;

let userIds: string[];

// ====================
// Test helpers
// ====================

async function createUser() {
    const unique = randomUUID();

    const user = await prisma.user.create({
        data: {
            googleSub: unique,
            email: `${unique}@example.test`,
            name: "Booking Test User",
            collegeId,
        },
    });

    userIds.push(user.id);

    return user.id;
}

function day(offset: number): string {
    const date = parseDateOnly(today);

    date.setUTCDate(date.getUTCDate() + offset);

    return formatDateOnly(date);
}

function bookingInput(
    startOffset = 1,
    endOffset = 3,
) {
    return createBookingSchema.parse({
        listingId,
        startDate: day(startOffset),
        endDate: day(endOffset),
        contactMethods: ["EMAIL"],
    });
}

// ====================
// Setup
// ====================

beforeEach(async () => {
    userIds = [];
    listingId = "";

    const college = await prisma.college.findFirstOrThrow({
        select: {
            id: true,
        },
    });

    const category =
        await prisma.category.findUniqueOrThrow({
            where: {
                slug: "calculators-instruments",
            },
            select: {
                id: true,
            },
        });

    collegeId = college.id;

    ownerId = await createUser();
    borrowerId = await createUser();
    otherBorrowerId = await createUser();

    const listing = await prisma.listing.create({
        data: {
            ownerId,
            collegeId,
            categoryId: category.id,

            title: "Scientific Calculator",
            description: "Functional calculator",
            condition: "GOOD",
            dailyPrice: "35.50",

            preferredPickupLocation: "College library",
            maxRentalDays: 7,
            status: "PUBLISHED",
        },
    });

    listingId = listing.id;

    await prisma.listingImage.create({
        data: {
            listingId,
            cloudinaryPublicId: randomUUID(),
            imageUrl: "https://example.test/calculator.webp",
            position: 1,
        },
    });

    const clock = await readDatabaseClock(prisma);

    today = clock.today;
});

// ====================
// Cleanup
// ====================

afterEach(async () => {
    vi.restoreAllMocks();

    if (listingId) {
        await prisma.notificationOutbox.deleteMany({
            where: {
                booking: {
                    listingId,
                },
            },
        });

        await prisma.calendarClaim.deleteMany({
            where: {
                listingId,
            },
        });

        await prisma.booking.deleteMany({
            where: {
                listingId,
            },
        });

        await prisma.listing.delete({
            where: {
                id: listingId,
            },
        });
    }

    await prisma.user.deleteMany({
        where: {
            id: {
                in: userIds,
            },
        },
    });
});

// ====================
// Booking creation
// ====================

describe("Booking request creation", () => {

    it("creates pending booking with exact quote and outbox", async () => {
        const result = await createBooking(
            borrowerId,
            bookingInput()
        );

        expect(result).toMatchObject({
            status: "PENDING",
            myRole: "BORROWER",

            durationDays: 3,

            dailyPrice: "35.50",
            totalPrice: "106.50",
            currency: "INR",

            otherPartyContact: null,
            allowedActions: ["CANCEL"],
            reviewed: false,
        });

        const booking =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: result.id,
                },
            });

        const borrower =
            await prisma.user.findUniqueOrThrow({
                where: {
                    id: borrowerId,
                },
            });

        expect(booking.totalPrice?.toFixed(2))
            .toBe("106.50");

        expect(booking.borrowerContactEmail)
            .toBe(borrower.email);

        expect(booking.borrowerContactPhone).toBeNull();
        expect(booking.lenderContactEmail).toBeNull();
        expect(booking.lenderContactPhone).toBeNull();

        expect(
            await prisma.calendarClaim.count({
                where: {
                    listingId,
                },
            })
        ).toBe(0);

        const notifications =
            await prisma.notificationOutbox.findMany({
                where: {
                    bookingId: booking.id,
                },
            });

        expect(notifications).toHaveLength(1);

        expect(notifications[0]).toMatchObject({
            eventType: "BOOKING_REQUESTED",
            recipientId: ownerId,
            status: "PENDING",
        });
    });

    it("preserves the quoted price after a listing price change", async () => {
        const result = await createBooking(
            borrowerId,
            bookingInput()
        );

        await prisma.listing.update({
            where: {
                id: listingId,
            },
            data: {
                dailyPrice: "90.00",
            },
        });

        const booking =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: result.id,
                },
            });

        expect(
            booking.dailyPriceSnapshot.toFixed(2)
        ).toBe("35.50");

        expect(
            booking.totalPrice?.toFixed(2)
        ).toBe("106.50");
    });

    it("rejects client-supplied authoritative pricing", () => {
        const result = createBookingSchema.safeParse({
            ...bookingInput(),
            dailyPrice: "0.01",
            totalPrice: "0.03",
        });

        expect(result.success).toBe(false);
    });

    it("rejects self-rental", async () => {
        await expect(
            createBooking(ownerId, bookingInput())
        ).rejects.toMatchObject({
            statusCode: 403,
            code: "FORBIDDEN",
        });
    });

    it("rejects booking a hidden listing", async () => {
        await prisma.listing.update({
            where: {
                id: listingId,
            },
            data: {
                status: "PAUSED",
            },
        });

        await expect(
            createBooking(borrowerId, bookingInput())
        ).rejects.toMatchObject({
            statusCode: 404,
            code: "NOT_FOUND",
        });
    });

    it("rejects past dates", async () => {
        await expect(
            createBooking(
                borrowerId,
                bookingInput(-1, 1)
            )
        ).rejects.toMatchObject({
            statusCode: 400,
            code: "VALIDATION_ERROR",
        });
    });

    it("rejects duration above listing maximum", async () => {
        await expect(
            createBooking(
                borrowerId,
                bookingInput(1, 8)
            )
        ).rejects.toMatchObject({
            statusCode: 400,
            code: "VALIDATION_ERROR",
        });
    });

    it("rejects consent for unavailable phone", async () => {
        await expect(
            createBooking(
                borrowerId,
                {
                    ...bookingInput(),
                    contactMethods: ["PHONE"],
                }
            )
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "CONTACT_UNAVAILABLE",
        });
    });

    it("rejects overlapping manual blocks", async () => {
        await prisma.calendarClaim.create({
            data: {
                listingId,
                claimDate: parseDateOnly(day(2)),
                claimType: "BLOCK",
            },
        });

        await expect(
            createBooking(borrowerId, bookingInput())
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "BOOKING_CONFLICT",
        });

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                },
            })
        ).toBe(0);
    });

    it("rejects overlapping confirmed reservations", async () => {
        const clock = await readDatabaseClock(prisma);

        const confirmed = await prisma.booking.create({
            data: {
                listingId,
                borrowerId: otherBorrowerId,

                startDate: parseDateOnly(day(2)),
                endDate: parseDateOnly(day(2)),

                dailyPriceSnapshot: "35.50",

                status: "CONFIRMED",

                createdAt: clock.now,
                approvedAt: clock.now,

                pendingExpiresAt: new Date(
                    clock.now.getTime() + 3_600_000
                ),

                borrowerContactEmail: "borrower@example.test",
                lenderContactEmail: "owner@example.test",
            },
        });

        await prisma.calendarClaim.create({
            data: {
                listingId,
                bookingId: confirmed.id,
                claimDate: parseDateOnly(day(2)),
                claimType: "RESERVATION",
            },
        });

        await expect(
            createBooking(borrowerId, bookingInput())
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "BOOKING_CONFLICT",
        });
    });
});

// ====================
// Pending request concurrency
// ====================

describe("Pending request overlap", () => {

    it("rejects overlapping requests from the same borrower", async () => {
        await createBooking(
            borrowerId,
            bookingInput(1, 3)
        );

        await expect(
            createBooking(
                borrowerId,
                bookingInput(3, 5)
            )
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "DUPLICATE_PENDING_REQUEST",
        });

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                },
            })
        ).toBe(1);
    });

    it("allows non-overlapping requests from the same borrower", async () => {
        await createBooking(
            borrowerId,
            bookingInput(1, 3)
        );

        await createBooking(
            borrowerId,
            bookingInput(4, 6)
        );

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                    status: "PENDING",
                },
            })
        ).toBe(2);
    });

    it("allows different borrowers to request identical dates concurrently", async () => {
        const results = await Promise.all([
            createBooking(
                borrowerId,
                bookingInput()
            ),
            createBooking(
                otherBorrowerId,
                bookingInput()
            ),
        ]);

        expect(results).toHaveLength(2);

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                    status: "PENDING",
                },
            })
        ).toBe(2);

        expect(
            await prisma.calendarClaim.count({
                where: {
                    listingId,
                },
            })
        ).toBe(0);
    });

    it("allows only one concurrent duplicate pending request", async () => {
        const results = await Promise.allSettled([
            createBooking(
                borrowerId,
                bookingInput()
            ),
            createBooking(
                borrowerId,
                bookingInput()
            ),
        ]);

        const fulfilled = results.filter(
            result => result.status === "fulfilled"
        );

        const rejected = results.filter(
            result => result.status === "rejected"
        );

        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);

        expect(rejected[0]?.reason).toMatchObject({
            statusCode: 409,
            code: "DUPLICATE_PENDING_REQUEST",
        });

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                },
            })
        ).toBe(1);

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    booking: {
                        listingId,
                    },
                    eventType: "BOOKING_REQUESTED",
                },
            })
        ).toBe(1);
    });
});

// ====================
// Transaction integrity
// ====================

describe("Booking transaction integrity", () => {

    it("commits reconciliation despite expected business failure", async () => {
        const clock = await readDatabaseClock(prisma);

        const stale = await prisma.booking.create({
            data: {
                listingId,
                borrowerId,

                startDate: parseDateOnly(day(-1)),
                endDate: parseDateOnly(day(-1)),

                dailyPriceSnapshot: "35.50",

                status: "PENDING",

                createdAt: new Date(
                    clock.now.getTime() - 7_200_000
                ),

                pendingExpiresAt: new Date(
                    clock.now.getTime() - 3_600_000
                ),

                borrowerContactEmail: "old@example.test",
            },
        });

        await expect(
            createBooking(
                borrowerId,
                {
                    ...bookingInput(),
                    contactMethods: ["PHONE"],
                }
            )
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "CONTACT_UNAVAILABLE",
        });

        const reconciled =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: stale.id,
                },
            });

        expect(reconciled.status).toBe("EXPIRED");

        expect(reconciled.closedReason)
            .toBe("PENDING_EXPIRED");

        expect(
            reconciled.borrowerContactEmail
        ).toBeNull();

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    bookingId: stale.id,
                    eventType: "BOOKING_EXPIRED",
                    recipientId: borrowerId,
                },
            })
        ).toBe(1);

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                },
            })
        ).toBe(1);
    });

    it("rolls back booking if notification insertion fails", async () => {
        const originalInsert =
            bookingRepository.insertBookingNotification;

        const spy = vi.spyOn(
            bookingRepository,
            "insertBookingNotification"
        ).mockImplementationOnce(
            (tx, input) =>
                originalInsert(tx, {
                    ...input,
                    recipientId: randomUUID(),
                })
        );

        await expect(
            createBooking(borrowerId, bookingInput())
        ).rejects.toThrow();

        expect(spy).toHaveBeenCalledTimes(1);

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                },
            })
        ).toBe(0);

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    booking: {
                        listingId,
                    },
                },
            })
        ).toBe(0);
    });
});