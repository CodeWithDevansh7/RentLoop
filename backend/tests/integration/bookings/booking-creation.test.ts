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
    getBookingDetail,
    approveBooking,
    rejectBooking,
    cancelBooking,
} from "../../../src/modules/bookings/booking.service.js";

import {
    createBookingSchema,
    bookingsQuerySchema,
    approveBookingSchema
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


describe("Booking retrieval", () => {

    it("returns bookings according to participant role", async () => {
        await createBooking(
            borrowerId,
            bookingInput()
        );

        const incoming = await getBookings(
            ownerId,
            bookingsQuerySchema.parse({
                role: "lender",
            })
        );

        const outgoing = await getBookings(
            borrowerId,
            bookingsQuerySchema.parse({
                role: "borrower",
            })
        );

        expect(incoming.data).toHaveLength(1);
        expect(outgoing.data).toHaveLength(1);

        expect(incoming.data[0]?.myRole).toBe("LENDER");
        expect(outgoing.data[0]?.myRole).toBe("BORROWER");

        expect(incoming.data[0])
            .not.toHaveProperty("otherPartyContact");

        const unrelated = await getBookings(
            otherBorrowerId,
            bookingsQuerySchema.parse({})
        );

        expect(unrelated.data).toHaveLength(0);
    });

    it("rejects unrelated booking detail access", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        await expect(
            getBookingDetail(
                otherBorrowerId,
                booking.id
            )
        ).rejects.toMatchObject({
            statusCode: 404,
            code: "NOT_FOUND",
        });
    });

    it("hides pending contacts and returns role-specific actions", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const borrowerDetail = await getBookingDetail(
            borrowerId,
            booking.id
        );

        const lenderDetail = await getBookingDetail(
            ownerId,
            booking.id
        );

        expect(borrowerDetail.otherPartyContact).toBeNull();
        expect(lenderDetail.otherPartyContact).toBeNull();

        expect(borrowerDetail.allowedActions).toEqual([
            "CANCEL",
        ]);

        expect(lenderDetail.allowedActions).toEqual([
            "APPROVE",
            "REJECT",
        ]);
    });

    it("filters effective expiry without modifying the database", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const clock = await readDatabaseClock(prisma);

        await prisma.booking.update({
            where: {
                id: booking.id,
            },
            data: {
                createdAt: new Date(
                    clock.now.getTime() - 7_200_000
                ),

                pendingExpiresAt: new Date(
                    clock.now.getTime() - 3_600_000
                ),
            },
        });

        const pending = await getBookings(
            borrowerId,
            bookingsQuerySchema.parse({
                status: "PENDING",
            })
        );

        const expired = await getBookings(
            borrowerId,
            bookingsQuerySchema.parse({
                status: "EXPIRED",
            })
        );

        const history = await getBookings(
            borrowerId,
            bookingsQuerySchema.parse({
                history: "true",
            })
        );

        expect(pending.data).toHaveLength(0);
        expect(expired.data).toHaveLength(1);
        expect(history.data).toHaveLength(1);

        expect(expired.data[0]).toMatchObject({
            status: "EXPIRED",
            closedReason: "PENDING_EXPIRED",
        });

        const detail = await getBookingDetail(
            borrowerId,
            booking.id
        );

        expect(detail.allowedActions).toEqual([]);
        expect(detail.otherPartyContact).toBeNull();

        const persisted =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: booking.id,
                },
            });

        expect(persisted.status).toBe("PENDING");

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    bookingId: booking.id,
                    eventType: "BOOKING_EXPIRED",
                },
            })
        ).toBe(0);
    });

    it("returns correct pagination metadata", async () => {
        await createBooking(
            borrowerId,
            bookingInput(1, 2)
        );

        await createBooking(
            borrowerId,
            bookingInput(3, 4)
        );

        const first = await getBookings(
            borrowerId,
            bookingsQuerySchema.parse({
                page: "1",
                limit: "1",
            })
        );

        const second = await getBookings(
            borrowerId,
            bookingsQuerySchema.parse({
                page: "2",
                limit: "1",
            })
        );

        expect(first.data).toHaveLength(1);
        expect(second.data).toHaveLength(1);

        expect(first.meta.hasNext).toBe(true);
        expect(second.meta.hasNext).toBe(false);

        expect(first.data[0]?.id)
            .not.toBe(second.data[0]?.id);
    });

    it("rejects contradictory query parameters", () => {
        expect(
            bookingsQuerySchema.safeParse({
                status: "PENDING",
                overdue: "true",
            }).success
        ).toBe(false);

        expect(
            bookingsQuerySchema.safeParse({
                history: "true",
                status: "ACTIVE",
            }).success
        ).toBe(false);

        expect(
            bookingsQuerySchema.safeParse({
                limit: "51",
            }).success
        ).toBe(false);
    });
});


describe("Booking approval", () => {
    const approvalInput = approveBookingSchema.parse({
        contactMethods: ["EMAIL"],
    });

    it("confirms booking and reserves every inclusive date", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput(1, 3)
        );

        const approved = await approveBooking(
            ownerId,
            booking.id,
            approvalInput
        );

        expect(approved).toMatchObject({
            status: "CONFIRMED",
            dailyPrice: "35.50",
            totalPrice: "106.50",
            allowedActions: ["CANCEL"],
        });

        expect(approved.otherPartyContact?.email)
            .toBeTruthy();

        expect(approved.approvedAt).not.toBeNull();

        const claims = await prisma.calendarClaim.findMany({
            where: {
                bookingId: booking.id,
            },
            orderBy: {
                claimDate: "asc",
            },
        });

        expect(
            claims.map(claim =>
                formatDateOnly(claim.claimDate)
            )
        ).toEqual([day(1), day(2), day(3)]);

        expect(
            claims.every(
                claim => claim.claimType === "RESERVATION"
            )
        ).toBe(true);

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    bookingId: booking.id,
                    recipientId: borrowerId,
                    eventType: "BOOKING_CONFIRMED",
                },
            })
        ).toBe(1);
    });

    it("atomically rejects overlapping pending bookings", async () => {
        const first = await createBooking(
            borrowerId,
            bookingInput(1, 3)
        );

        const second = await createBooking(
            otherBorrowerId,
            bookingInput(3, 5)
        );

        await approveBooking(
            ownerId,
            first.id,
            approvalInput
        );

        const rejected =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: second.id,
                },
            });

        expect(rejected.status).toBe("REJECTED");

        expect(rejected.closedReason)
            .toBe("BOOKING_CONFLICT");

        expect(rejected.borrowerContactEmail).toBeNull();
        expect(rejected.borrowerContactPhone).toBeNull();

        expect(
            await prisma.calendarClaim.count({
                where: {
                    bookingId: second.id,
                },
            })
        ).toBe(0);

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    bookingId: second.id,
                    recipientId: otherBorrowerId,
                    eventType: "BOOKING_REJECTED",
                },
            })
        ).toBe(1);
    });

    it("allows only one concurrent overlapping approval", async () => {
        const first = await createBooking(
            borrowerId,
            bookingInput(1, 3)
        );

        const second = await createBooking(
            otherBorrowerId,
            bookingInput(2, 4)
        );

        const results = await Promise.allSettled([
            approveBooking(
                ownerId,
                first.id,
                approvalInput
            ),

            approveBooking(
                ownerId,
                second.id,
                approvalInput
            ),
        ]);

        const successful = results.filter(
            result => result.status === "fulfilled"
        );

        const failed = results.filter(
            result => result.status === "rejected"
        );

        expect(successful).toHaveLength(1);
        expect(failed).toHaveLength(1);

        expect(failed[0]?.reason).toMatchObject({
            statusCode: 409,
            code: "BOOKING_CONFLICT",
        });

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                    status: "CONFIRMED",
                },
            })
        ).toBe(1);

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                    status: "REJECTED",
                },
            })
        ).toBe(1);

        expect(
            await prisma.calendarClaim.count({
                where: {
                    listingId,
                },
            })
        ).toBe(3);
    });

    it("allows concurrent non-overlapping approvals", async () => {
        const first = await createBooking(
            borrowerId,
            bookingInput(1, 3)
        );

        const second = await createBooking(
            otherBorrowerId,
            bookingInput(4, 6)
        );

        const results = await Promise.all([
            approveBooking(
                ownerId,
                first.id,
                approvalInput
            ),

            approveBooking(
                ownerId,
                second.id,
                approvalInput
            ),
        ]);

        expect(
            results.every(
                booking => booking.status === "CONFIRMED"
            )
        ).toBe(true);

        expect(
            await prisma.calendarClaim.count({
                where: {
                    listingId,
                },
            })
        ).toBe(6);
    });

    it("makes repeated approval idempotent", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const first = await approveBooking(
            ownerId,
            booking.id,
            approvalInput
        );

        const second = await approveBooking(
            ownerId,
            booking.id,
            {
                contactMethods: ["PHONE"],
            }
        );

        expect(second).toEqual(first);

        expect(
            await prisma.calendarClaim.count({
                where: {
                    bookingId: booking.id,
                },
            })
        ).toBe(3);

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    bookingId: booking.id,
                    eventType: "BOOKING_CONFIRMED",
                },
            })
        ).toBe(1);
    });

    it("rejects approval after borrower contact changes", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        await prisma.user.update({
            where: {
                id: borrowerId,
            },
            data: {
                email: `${randomUUID()}@example.test`,
            },
        });

        await expect(
            approveBooking(
                ownerId,
                booking.id,
                approvalInput
            )
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "CONTACT_CHANGED",
        });

        const persisted =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: booking.id,
                },
            });

        expect(persisted.status).toBe("PENDING");

        expect(
            await prisma.calendarClaim.count({
                where: {
                    bookingId: booking.id,
                },
            })
        ).toBe(0);
    });

    it("honors the original price and rental duration", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput(1, 3)
        );

        await prisma.listing.update({
            where: {
                id: listingId,
            },
            data: {
                dailyPrice: "90.00",
                maxRentalDays: 1,
            },
        });

        const approved = await approveBooking(
            ownerId,
            booking.id,
            approvalInput
        );

        expect(approved).toMatchObject({
            status: "CONFIRMED",
            dailyPrice: "35.50",
            totalPrice: "106.50",
            durationDays: 3,
        });
    });

    it("rejects unauthorized approval", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        await expect(
            approveBooking(
                borrowerId,
                booking.id,
                approvalInput
            )
        ).rejects.toMatchObject({
            statusCode: 403,
            code: "FORBIDDEN",
        });

        await expect(
            approveBooking(
                otherBorrowerId,
                booking.id,
                approvalInput
            )
        ).rejects.toMatchObject({
            statusCode: 404,
            code: "NOT_FOUND",
        });
    });

    it("rejects expired booking but commits reconciliation", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const clock = await readDatabaseClock(prisma);

        await prisma.booking.update({
            where: {
                id: booking.id,
            },
            data: {
                createdAt: new Date(
                    clock.now.getTime() - 7_200_000
                ),

                pendingExpiresAt: new Date(
                    clock.now.getTime() - 3_600_000
                ),
            },
        });

        await expect(
            approveBooking(
                ownerId,
                booking.id,
                approvalInput
            )
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "BOOKING_EXPIRED",
        });

        const expired =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: booking.id,
                },
            });

        expect(expired.status).toBe("EXPIRED");
        expect(expired.closedReason).toBe("PENDING_EXPIRED");
        expect(expired.borrowerContactEmail).toBeNull();
    });
});

describe("Booking rejection and cancellation", () => {

    it("rejects pending booking idempotently and clears contacts", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const rejected = await rejectBooking(
            ownerId,
            booking.id,
            {
                reason: "Item is unavailable",
            }
        );

        expect(rejected).toMatchObject({
            status: "REJECTED",
            closedReason: "MANUAL_REJECTION",
            reasonDetail: "Item is unavailable",
            otherPartyContact: null,
            allowedActions: [],
        });

        const repeated = await rejectBooking(
            ownerId,
            booking.id,
            {
                reason: "Different reason",
            }
        );

        expect(repeated).toEqual(rejected);

        const persisted =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: booking.id,
                },
            });

        expect(persisted.borrowerContactEmail).toBeNull();
        expect(persisted.borrowerContactPhone).toBeNull();

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    bookingId: booking.id,
                    eventType: "BOOKING_REJECTED",
                },
            })
        ).toBe(1);
    });

    it("prevents borrower from rejecting bookings", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        await expect(
            rejectBooking(
                borrowerId,
                booking.id,
                {}
            )
        ).rejects.toMatchObject({
            statusCode: 403,
            code: "FORBIDDEN",
        });
    });

    it("allows borrower to cancel pending booking without reason", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const cancelled = await cancelBooking(
            borrowerId,
            booking.id,
            {}
        );

        expect(cancelled).toMatchObject({
            status: "CANCELLED",
            closedReason: "CANCELLED",
            cancelledBy: borrowerId,
            reasonDetail: null,
            otherPartyContact: null,
        });

        expect(
            await prisma.calendarClaim.count({
                where: {
                    bookingId: booking.id,
                },
            })
        ).toBe(0);

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    bookingId: booking.id,
                    eventType: "BOOKING_CANCELLED",
                },
            })
        ).toBe(0);
    });

    it("prevents lender from cancelling pending bookings", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        await expect(
            cancelBooking(
                ownerId,
                booking.id,
                {}
            )
        ).rejects.toMatchObject({
            statusCode: 403,
            code: "FORBIDDEN",
        });
    });

    it("requires reason for confirmed cancellation", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        await approveBooking(
            ownerId,
            booking.id,
            {
                contactMethods: ["EMAIL"],
            }
        );

        await expect(
            cancelBooking(
                borrowerId,
                booking.id,
                {}
            )
        ).rejects.toMatchObject({
            statusCode: 400,
            code: "VALIDATION_ERROR",
        });

        expect(
            await prisma.calendarClaim.count({
                where: {
                    bookingId: booking.id,
                },
            })
        ).toBe(3);
    });

    it("releases reservations without resurrecting rejected requests", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const competing = await createBooking(
            otherBorrowerId,
            bookingInput()
        );

        await approveBooking(
            ownerId,
            booking.id,
            {
                contactMethods: ["EMAIL"],
            }
        );

        const cancelled = await cancelBooking(
            borrowerId,
            booking.id,
            {
                reason: "Obtained elsewhere",
            }
        );

        expect(cancelled).toMatchObject({
            status: "CANCELLED",
            cancelledBy: borrowerId,
            otherPartyContact: null,
            allowedActions: [],
        });

        expect(
            await prisma.calendarClaim.count({
                where: {
                    listingId,
                },
            })
        ).toBe(0);

        const persisted =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: booking.id,
                },
            });

        expect(persisted.borrowerContactEmail).toBeNull();
        expect(persisted.borrowerContactPhone).toBeNull();
        expect(persisted.lenderContactEmail).toBeNull();
        expect(persisted.lenderContactPhone).toBeNull();

        const previouslyRejected =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: competing.id,
                },
            });

        expect(previouslyRejected.status).toBe("REJECTED");

        const repeated = await cancelBooking(
            borrowerId,
            booking.id,
            {}
        );

        expect(repeated).toEqual(cancelled);

        await expect(
            cancelBooking(
                ownerId,
                booking.id,
                {
                    reason: "Another reason",
                }
            )
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "INVALID_STATE",
        });

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    bookingId: booking.id,
                    eventType: "BOOKING_CANCELLED",
                    recipientId: ownerId,
                },
            })
        ).toBe(1);

        // Released dates can be requested again.

        const newRequest = await createBooking(
            otherBorrowerId,
            bookingInput()
        );

        expect(newRequest.status).toBe("PENDING");
    });

    it("allows lender to cancel confirmed booking", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        await approveBooking(
            ownerId,
            booking.id,
            {
                contactMethods: ["EMAIL"],
            }
        );

        const cancelled = await cancelBooking(
            ownerId,
            booking.id,
            {
                reason: "Item damaged",
            }
        );

        expect(cancelled.status).toBe("CANCELLED");
        expect(cancelled.cancelledBy).toBe(ownerId);

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    bookingId: booking.id,
                    recipientId: borrowerId,
                    eventType: "BOOKING_CANCELLED",
                },
            })
        ).toBe(1);
    });

    it("prevents cancellation of active rentals", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput(0, 0)
        );

        await approveBooking(
            ownerId,
            booking.id,
            {
                contactMethods: ["EMAIL"],
            }
        );

        const clock = await readDatabaseClock(prisma);

        // Fixture simulating completed handover.
        // Actual handover implementation belongs to Phase 9.

        await prisma.booking.update({
            where: {
                id: booking.id,
            },
            data: {
                status: "ACTIVE",
                actualHandoverAt: clock.now,
            },
        });

        await expect(
            cancelBooking(
                borrowerId,
                booking.id,
                {
                    reason: "Emergency",
                }
            )
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "INVALID_STATE",
        });

        expect(
            await prisma.calendarClaim.count({
                where: {
                    bookingId: booking.id,
                },
            })
        ).toBe(1);
    });
});