import request from "supertest";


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

import app from "../../../src/app.js";

import { env } from "../../../src/config/env.js";

import {
    createLoginSession,
} from "../../../src/modules/auth/auth.service.js";

import {
    authCookieService,
} from "../../../src/modules/auth/auth.dependencies.js";

import {
    createBooking,
    getBookings,
    getBookingDetail,
    approveBooking,
    rejectBooking,
    cancelBooking,
    generateHandoverCode,
    verifyHandoverCode,
    generateReturnCode,
    verifyReturnCode,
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

import {
    isNamedUniqueConstraintError,
} from "../../../src/utils/database-error.js";

import {
    createVerificationHmac,
} from "../../../src/modules/verification/verification-code.js";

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

        await prisma.verificationCode.deleteMany({
            where: {
                booking: {
                    listingId,
                },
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

    await prisma.authSession.deleteMany({
        where: {
            userId: {
                in: userIds,
            },
        },
    });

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







import * as listingTransaction
    from "../../../src/modules/listings/listing.transaction.js";

import {
    changeListingBlocks,
} from "../../../src/modules/listings/listing.availability.service.js";

import {
    changeListingStatus,
} from "../../../src/modules/listings/listing.service.js";


function deferred<T>() {
    let resolve!: (value: T) => void;

    const promise = new Promise<T>(res => {
        resolve = res;
    });

    return { promise, resolve };
}

async function raceListingWriters(
    first: () => Promise<unknown>,
    second: () => Promise<unknown>,
) {
    const acquired = deferred<number>();
    const release = deferred<void>();

    const originalLock = listingTransaction.lockListing;

    const spy = vi.spyOn(
        listingTransaction,
        "lockListing"
    ).mockImplementationOnce(async (tx, id) => {
        const locked = await originalLock(tx, id);

        if (!locked) {
            throw new Error("Test listing lock unavailable");
        }

        const rows = await tx.$queryRaw<{ pid: number }[]>`
            SELECT pg_backend_pid() AS pid
        `;

        acquired.resolve(rows[0]!.pid);

        await release.promise;

        return true;
    });

    const firstResult = Promise.allSettled([first()]);

    let secondResult:
        Promise<PromiseSettledResult<unknown>[]> | undefined;

    try {
        const pid = await Promise.race([
            acquired.promise,

            firstResult.then(() => {
                throw new Error(
                    "First operation ended before acquiring lock"
                );
            }),
        ]);

        secondResult = Promise.allSettled([second()]);

        await vi.waitFor(
            async () => {
                const rows = await prisma.$queryRaw<
                    { blocked: boolean }[]
                >`
                    SELECT EXISTS (
                        SELECT 1
                        FROM pg_stat_activity
                        WHERE datname = current_database()
                            AND ${pid}::int = ANY(
                                pg_blocking_pids(pid)
                            )
                    ) AS blocked
                `;

                expect(rows[0]?.blocked).toBe(true);
            },
            {
                timeout: 1_000,
                interval: 20,
            }
        );
    } finally {
        release.resolve(undefined);

        await firstResult;

        if (secondResult) {
            await secondResult;
        }

        spy.mockRestore();
    }

    return [
        (await firstResult)[0]!,
        (await secondResult!)[0]!,
    ] as const;
}

describe("Deterministic listing contention", () => {
    const approvalInput = approveBookingSchema.parse({
        contactMethods: ["EMAIL"],
    });

    it("prevents a block when approval acquires the lock first", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const [approved, blocked] = await raceListingWriters(
            () => approveBooking(
                ownerId,
                booking.id,
                approvalInput
            ),

            () => changeListingBlocks(
                ownerId,
                listingId,
                day(2),
                day(2),
                "block"
            )
        );

        expect(approved.status).toBe("fulfilled");

        expect(blocked).toMatchObject({
            status: "rejected",
            reason: {
                statusCode: 409,
                code: "BOOKING_CONFLICT",
            },
        });

        expect(
            await prisma.calendarClaim.count({
                where: {
                    listingId,
                    claimType: "RESERVATION",
                },
            })
        ).toBe(3);
    });

    it("prevents approval when blocking acquires the lock first", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const [blocked, approved] = await raceListingWriters(
            () => changeListingBlocks(
                ownerId,
                listingId,
                day(2),
                day(2),
                "block"
            ),

            () => approveBooking(
                ownerId,
                booking.id,
                approvalInput
            )
        );

        expect(blocked.status).toBe("fulfilled");

        expect(approved).toMatchObject({
            status: "rejected",
            reason: {
                statusCode: 409,
                code: "INVALID_STATE",
            },
        });

        const persisted =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: booking.id,
                },
            });

        expect(persisted.status).toBe("REJECTED");
        expect(persisted.closedReason).toBe("LENDER_BLOCKED");

        expect(
            await prisma.calendarClaim.count({
                where: {
                    listingId,
                    claimType: "RESERVATION",
                },
            })
        ).toBe(0);
    });

    it.each([
        ["PAUSED", "LISTING_PAUSED"],
        ["ARCHIVED", "LISTING_ARCHIVED"],
    ] as const)(
        "prevents approval when listing becomes %s first",
        async (status, closedReason) => {
            const booking = await createBooking(
                borrowerId,
                bookingInput()
            );

            const [changed, approved] =
                await raceListingWriters(
                    () => changeListingStatus(
                        ownerId,
                        listingId,
                        status
                    ),

                    () => approveBooking(
                        ownerId,
                        booking.id,
                        approvalInput
                    )
                );

            expect(changed.status).toBe("fulfilled");

            expect(approved).toMatchObject({
                status: "rejected",
                reason: {
                    statusCode: 409,
                    code: "INVALID_STATE",
                },
            });

            const persisted =
                await prisma.booking.findUniqueOrThrow({
                    where: {
                        id: booking.id,
                    },
                });

            expect(persisted.status).toBe("REJECTED");
            expect(persisted.closedReason).toBe(closedReason);
        }
    );

    it("prevents archival when approval acquires the lock first", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const [approved, archived] =
            await raceListingWriters(
                () => approveBooking(
                    ownerId,
                    booking.id,
                    approvalInput
                ),

                () => changeListingStatus(
                    ownerId,
                    listingId,
                    "ARCHIVED"
                )
            );

        expect(approved.status).toBe("fulfilled");

        expect(archived).toMatchObject({
            status: "rejected",
            reason: {
                statusCode: 409,
                code: "COMMITMENT_EXISTS",
            },
        });
    });

    it("preserves confirmation when approval wins before pause", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const [approved, paused] =
            await raceListingWriters(
                () => approveBooking(
                    ownerId,
                    booking.id,
                    approvalInput
                ),

                () => changeListingStatus(
                    ownerId,
                    listingId,
                    "PAUSED"
                )
            );

        expect(approved.status).toBe("fulfilled");
        expect(paused.status).toBe("fulfilled");

        const persisted =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: booking.id,
                },
            });

        expect(persisted.status).toBe("CONFIRMED");
    });
});

describe("Fresh reads after lock acquisition", () => {
    const approvalInput = approveBookingSchema.parse({
        contactMethods: ["EMAIL"],
    });

    it("cannot approve a request that expires while waiting", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const [expired, approved] =
            await raceListingWriters(
                () => listingTransaction.runListingTransaction(
                    async tx => {
                        await listingTransaction.lockListing(
                            tx,
                            listingId
                        );

                        const clock =
                            await readDatabaseClock(tx);

                        // Test fixture: force expiry while
                        // the approval transaction is waiting.

                        await tx.booking.update({
                            where: {
                                id: booking.id,
                            },
                            data: {
                                createdAt: new Date(
                                    clock.now.getTime() - 3_600_000
                                ),
                                pendingExpiresAt: clock.now,
                            },
                        });
                    }
                ),

                () => approveBooking(
                    ownerId,
                    booking.id,
                    approvalInput
                )
            );

        expect(expired.status).toBe("fulfilled");

        expect(approved).toMatchObject({
            status: "rejected",
            reason: {
                statusCode: 409,
                code: "BOOKING_EXPIRED",
            },
        });

        const persisted =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: booking.id,
                },
            });

        expect(persisted.status).toBe("EXPIRED");

        expect(
            await prisma.calendarClaim.count({
                where: {
                    bookingId: booking.id,
                },
            })
        ).toBe(0);
    });

    it("detects changed borrower contact after waiting for listing lock", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const [changed, approved] =
            await raceListingWriters(
                () => listingTransaction.runListingTransaction(
                    async tx => {
                        await listingTransaction.lockListing(
                            tx,
                            listingId
                        );

                        await tx.user.update({
                            where: {
                                id: borrowerId,
                            },
                            data: {
                                email: `${randomUUID()}@example.test`,
                            },
                        });
                    }
                ),

                () => approveBooking(
                    ownerId,
                    booking.id,
                    approvalInput
                )
            );

        expect(changed.status).toBe("fulfilled");

        expect(approved).toMatchObject({
            status: "rejected",
            reason: {
                statusCode: 409,
                code: "CONTACT_CHANGED",
            },
        });
    });
});


describe("Approval transaction integrity", () => {
    const approvalInput = approveBookingSchema.parse({
        contactMethods: ["EMAIL"],
    });

    it("rolls back approval, reservations and competing rejection if notification fails", async () => {
        const first = await createBooking(
            borrowerId,
            bookingInput()
        );

        const second = await createBooking(
            otherBorrowerId,
            bookingInput()
        );

        const originalInsert =
            bookingRepository.insertBookingNotification;

        vi.spyOn(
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
            approveBooking(
                ownerId,
                first.id,
                approvalInput
            )
        ).rejects.toThrow();

        const bookings = await prisma.booking.findMany({
            where: {
                id: {
                    in: [first.id, second.id],
                },
            },
        });

        expect(bookings).toHaveLength(2);

        expect(
            bookings.every(
                booking =>
                    booking.status === "PENDING" &&
                    booking.borrowerContactEmail !== null
            )
        ).toBe(true);

        expect(
            await prisma.calendarClaim.count({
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
                    eventType: {
                        in: [
                            "BOOKING_CONFIRMED",
                            "BOOKING_REJECTED",
                        ],
                    },
                },
            })
        ).toBe(0);
    });

    it("handles simultaneous approval retries without duplicate effects", async () => {
        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const [first, second] =
            await raceListingWriters(
                () => approveBooking(
                    ownerId,
                    booking.id,
                    approvalInput
                ),

                () => approveBooking(
                    ownerId,
                    booking.id,
                    approvalInput
                )
            );

        expect(first.status).toBe("fulfilled");
        expect(second.status).toBe("fulfilled");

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
});

describe("Native booking database constraints", () => {

    it("prevents duplicate calendar claims at database level", async () => {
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

        const clock = await readDatabaseClock(prisma);

        let databaseError: unknown;

        try {
            // Deliberately bypass business-level checks
            // to verify the PostgreSQL primary key.

            await bookingRepository.insertReservationClaims(
                prisma,
                listingId,
                booking.id,
                day(2),
                day(2),
                clock.now
            );
        } catch (error) {
            databaseError = error;
        }

        expect(databaseError).toBeDefined();

        expect(
            isNamedUniqueConstraintError(
                databaseError,
                "calendar_claims_pk"
            )
        ).toBe(true);

        expect(
            await prisma.calendarClaim.count({
                where: {
                    listingId,
                },
            })
        ).toBe(3);
    });

    it("prevents two ACTIVE bookings even for non-overlapping dates", async () => {
        const first = await createBooking(
            borrowerId,
            bookingInput(1, 3)
        );

        const second = await createBooking(
            otherBorrowerId,
            bookingInput(4, 6)
        );

        await approveBooking(
            ownerId,
            first.id,
            {
                contactMethods: ["EMAIL"],
            }
        );

        await approveBooking(
            ownerId,
            second.id,
            {
                contactMethods: ["EMAIL"],
            }
        );

        const clock = await readDatabaseClock(prisma);

        // Deliberate direct database mutation to test
        // the native partial unique index.

        await prisma.booking.update({
            where: {
                id: first.id,
            },
            data: {
                status: "ACTIVE",
                actualHandoverAt: clock.now,
            },
        });

        await expect(
            prisma.booking.update({
                where: {
                    id: second.id,
                },
                data: {
                    status: "ACTIVE",
                    actualHandoverAt: clock.now,
                },
            })
        ).rejects.toMatchObject({
            code: "P2002",
        });

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                    status: "ACTIVE",
                },
            })
        ).toBe(1);
    });

});

describe("No-show reconciliation", () => {

    it("hides expired confirmed contacts and releases claims on mutation", async () => {
        const clock = await readDatabaseClock(prisma);

        const confirmed = await prisma.booking.create({
            data: {
                listingId,
                borrowerId,

                startDate: parseDateOnly(day(-1)),
                endDate: parseDateOnly(day(-1)),

                dailyPriceSnapshot: "35.50",
                status: "CONFIRMED",

                createdAt: new Date(
                    clock.now.getTime() - 172_800_000
                ),

                approvedAt: new Date(
                    clock.now.getTime() - 170_000_000
                ),

                pendingExpiresAt: new Date(
                    clock.now.getTime() - 86_400_000
                ),

                borrowerContactEmail: "borrower@example.test",
                lenderContactEmail: "owner@example.test",
            },
        });

        await prisma.calendarClaim.create({
            data: {
                listingId,
                bookingId: confirmed.id,
                claimDate: parseDateOnly(day(-1)),
                claimType: "RESERVATION",
            },
        });

        const detail = await getBookingDetail(
            borrowerId,
            confirmed.id
        );

        expect(detail).toMatchObject({
            status: "EXPIRED",
            closedReason: "NO_SHOW",
            otherPartyContact: null,
            allowedActions: [],
        });

        // GET must not reconcile database state.

        const before =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: confirmed.id,
                },
            });

        expect(before.status).toBe("CONFIRMED");

        await expect(
            cancelBooking(
                borrowerId,
                confirmed.id,
                {
                    reason: "No longer needed",
                }
            )
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "BOOKING_EXPIRED",
        });

        const after =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: confirmed.id,
                },
            });

        expect(after.status).toBe("EXPIRED");
        expect(after.closedReason).toBe("NO_SHOW");

        expect(after.borrowerContactEmail).toBeNull();
        expect(after.lenderContactEmail).toBeNull();

        expect(
            await prisma.calendarClaim.count({
                where: {
                    bookingId: confirmed.id,
                },
            })
        ).toBe(0);
    });
});


async function loginFor(userId: string) {
    const user = await prisma.user.findUniqueOrThrow({
        where: {
            id: userId,
        },

        select: {
            googleSub: true,
            email: true,
            name: true,
            avatarUrl: true,
        },
    });

    return createLoginSession(user);
}

type BookingTestLogin = Awaited<
    ReturnType<typeof loginFor>
>;

function bookingCookie(login: BookingTestLogin): string {
    const names = authCookieService.names;

    return [
        `${names.access}=${login.accessToken}`,
        `${names.csrf}=${login.csrfToken}`,
    ].join("; ");
}

function bookingPost(
    path: string,
    login: BookingTestLogin,
    body: object,
) {
    return request(app)
        .post(path)
        .set("Origin", env.APP_ORIGIN)
        .set("X-CSRF-Token", login.csrfToken)
        .set("Cookie", bookingCookie(login))
        .send(body);
}


describe("Booking HTTP security and lifecycle", () => {

    it("requires authentication for every booking endpoint", async () => {
        const base = "/api/v1/bookings";
        const id = randomUUID();

        const responses = await Promise.all([
            request(app).get(base),

            request(app).get(`${base}/${id}`),

            request(app).post(base).send({}),

            request(app).post(`${base}/${id}/approve`).send({}),

            request(app).post(`${base}/${id}/reject`).send({}),

            request(app).post(`${base}/${id}/cancel`).send({}),

            request(app).post(`${base}/${id}/handover/code`).send({}),

            request(app).post(`${base}/${id}/handover/verify`).send({
                code: "123456",
            }),

            request(app).post(`${base}/${id}/return/code`).send({}),

            request(app).post(`${base}/${id}/return/verify`).send({
                code: "123456",
            }),
        ]);

        for (const response of responses) {
            expect(response.status).toBe(401);
            expect(response.body.error.code)
                .toBe("AUTH_REQUIRED");
        }
    });

    it("requires completed onboarding", async () => {
        await prisma.user.update({
            where: {
                id: borrowerId,
            },
            data: {
                collegeId: null,
            },
        });

        const login = await loginFor(borrowerId);

        const response = await bookingPost(
            "/api/v1/bookings",
            login,
            bookingInput()
        );

        expect(response.status).toBe(403);
        expect(response.body.error.code)
            .toBe("ONBOARDING_REQUIRED");
    });

    it("rejects invalid CSRF and untrusted Origin on booking writes", async () => {
        const login = await loginFor(borrowerId);

        const base = "/api/v1/bookings";
        const id = randomUUID();

        const commands = [
            {
                path: base,
                body: bookingInput(),
            },
            {
                path: `${base}/${id}/approve`,
                body: { contactMethods: ["EMAIL"] },
            },
            {
                path: `${base}/${id}/reject`,
                body: {},
            },
            {
                path: `${base}/${id}/cancel`,
                body: {},
            },
        ];

        for (const command of commands) {
            const csrf = await bookingPost(
                command.path,
                login,
                command.body
            ).set("X-CSRF-Token", "invalid");

            expect(csrf.status).toBe(403);
            expect(csrf.body.error.code).toBe("CSRF_INVALID");

            const origin = await bookingPost(
                command.path,
                login,
                command.body
            ).set("Origin", "https://untrusted.example");

            expect(origin.status).toBe(403);

            expect(origin.body.error.code)
                .toBe("ORIGIN_FORBIDDEN");
        }

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                },
            })
        ).toBe(0);
    });

    it("supports creation, retrieval, approval and cancellation over HTTP", async () => {
        const borrower = await loginFor(borrowerId);
        const lender = await loginFor(ownerId);

        const created = await bookingPost(
            "/api/v1/bookings",
            borrower,
            bookingInput()
        );

        expect(created.status).toBe(201);

        expect(created.body.data).toMatchObject({
            status: "PENDING",
            totalPrice: "106.50",
            otherPartyContact: null,
        });

        const bookingId = created.body.data.id;
        const path = `/api/v1/bookings/${bookingId}`;

        expect(created.headers.location).toBe(path);
        expect(created.headers["cache-control"]).toBe("no-store");

        const incoming = await request(app)
            .get("/api/v1/bookings?role=lender")
            .set("Cookie", bookingCookie(lender));

        expect(incoming.status).toBe(200);
        expect(incoming.body.data).toHaveLength(1);

        expect(incoming.body.data[0])
            .not.toHaveProperty("otherPartyContact");

        const detail = await request(app)
            .get(path)
            .set("Cookie", bookingCookie(lender));

        expect(detail.status).toBe(200);
        expect(detail.body.data.otherPartyContact).toBeNull();

        const approved = await bookingPost(
            `${path}/approve`,
            lender,
            {
                contactMethods: ["EMAIL"],
            }
        );

        expect(approved.status).toBe(200);
        expect(approved.body.data.status).toBe("CONFIRMED");

        expect(approved.body.data.otherPartyContact.email)
            .toBeTruthy();

        const cancelled = await bookingPost(
            `${path}/cancel`,
            borrower,
            {
                reason: "Obtained elsewhere",
            }
        );

        expect(cancelled.status).toBe(200);

        expect(cancelled.body.data).toMatchObject({
            status: "CANCELLED",
            otherPartyContact: null,
        });
    });

    it("protects participant authorization and supports lender rejection", async () => {
        const borrower = await loginFor(borrowerId);
        const lender = await loginFor(ownerId);
        const unrelated = await loginFor(otherBorrowerId);

        const booking = await createBooking(
            borrowerId,
            bookingInput()
        );

        const path = `/api/v1/bookings/${booking.id}`;

        const hidden = await request(app)
            .get(path)
            .set("Cookie", bookingCookie(unrelated));

        expect(hidden.status).toBe(404);

        const forbidden = await bookingPost(
            `${path}/approve`,
            borrower,
            {
                contactMethods: ["EMAIL"],
            }
        );

        expect(forbidden.status).toBe(403);
        expect(forbidden.body.error.code).toBe("FORBIDDEN");

        const rejected = await bookingPost(
            `${path}/reject`,
            lender,
            {
                reason: "Item unavailable",
            }
        );

        expect(rejected.status).toBe(200);

        expect(rejected.body.data).toMatchObject({
            status: "REJECTED",
            closedReason: "MANUAL_REJECTION",
            otherPartyContact: null,
        });
    });
});

it("returns overdue ACTIVE rentals without expiring them", async () => {
    const clock = await readDatabaseClock(prisma);

    const booking = await prisma.booking.create({
        data: {
            listingId,
            borrowerId,

            startDate: parseDateOnly(day(-1)),
            endDate: parseDateOnly(day(-1)),

            dailyPriceSnapshot: "35.50",
            status: "ACTIVE",

            createdAt: new Date(
                clock.now.getTime() - 172_800_000
            ),

            pendingExpiresAt: new Date(
                clock.now.getTime() - 86_400_000
            ),

            approvedAt: new Date(
                clock.now.getTime() - 170_000_000
            ),

            actualHandoverAt: new Date(
                clock.now.getTime() - 86_400_000
            ),

            borrowerContactEmail: "borrower@example.test",
            lenderContactEmail: "owner@example.test",
        },
    });

    await prisma.calendarClaim.create({
        data: {
            listingId,
            bookingId: booking.id,
            claimDate: parseDateOnly(day(-1)),
            claimType: "RESERVATION",
        },
    });

    const result = await getBookings(
        borrowerId,
        bookingsQuerySchema.parse({
            overdue: "true",
        })
    );

    expect(result.data).toHaveLength(1);

    expect(result.data[0]).toMatchObject({
        id: booking.id,
        status: "ACTIVE",
        overdue: true,
    });

    const detail = await getBookingDetail(
        borrowerId,
        booking.id
    );

    expect(detail.otherPartyContact).toEqual({
        email: "owner@example.test",
        phone: null,
    });

    expect(detail.allowedActions).toEqual(["VERIFY_RETURN"]);
});

it("waits for concurrent profile update before validating consent", async () => {
    const booking = await createBooking(
        borrowerId,
        bookingInput()
    );

    const acquired = deferred<number>();
    const release = deferred<void>();

    const profileUpdate = Promise.allSettled([
        listingTransaction.runListingTransaction(
            async tx => {
                await tx.user.update({
                    where: {
                        id: borrowerId,
                    },
                    data: {
                        email: `${randomUUID()}@example.test`,
                    },
                });

                const rows = await tx.$queryRaw<
                    { pid: number }[]
                >`
                    SELECT pg_backend_pid() AS pid
                `;

                acquired.resolve(rows[0]!.pid);

                await release.promise;
            }
        ),
    ]);

    let approval:
        Promise<PromiseSettledResult<unknown>[]> | undefined;

    try {
        const pid = await Promise.race([
            acquired.promise,

            profileUpdate.then(() => {
                throw new Error(
                    "Profile update ended before lock acquisition"
                );
            }),
        ]);

        approval = Promise.allSettled([
            approveBooking(
                ownerId,
                booking.id,
                {
                    contactMethods: ["EMAIL"],
                }
            ),
        ]);

        await vi.waitFor(
            async () => {
                const rows = await prisma.$queryRaw<
                    { blocked: boolean }[]
                >`
                    SELECT EXISTS (
                        SELECT 1
                        FROM pg_stat_activity
                        WHERE datname = current_database()
                            AND ${pid}::int = ANY(
                                pg_blocking_pids(pid)
                            )
                    ) AS blocked
                `;

                expect(rows[0]?.blocked).toBe(true);
            },
            {
                timeout: 1_000,
                interval: 20,
            }
        );
    } finally {
        release.resolve(undefined);

        await profileUpdate;

        if (approval) {
            await approval;
        }
    }

    expect((await profileUpdate)[0]?.status)
        .toBe("fulfilled");

    expect((await approval!)[0]).toMatchObject({
        status: "rejected",
        reason: {
            statusCode: 409,
            code: "CONTACT_CHANGED",
        },
    });
});


// ====================
// Phase 9 — Rental lifecycle
// ====================

async function confirmRental(
    startOffset = 0,
    endOffset = 2,
    renterId = borrowerId,
) {
    const booking = await createBooking(
        renterId,
        bookingInput(startOffset, endOffset)
    );

    return approveBooking(
        ownerId,
        booking.id,
        { contactMethods: ["EMAIL"] }
    );
}

async function activateRental(
    startOffset = 0,
    endOffset = 2,
) {
    const booking = await confirmRental(
        startOffset,
        endOffset
    );

    const challenge = await generateHandoverCode(
        borrowerId,
        booking.id
    );

    return verifyHandoverCode(
        ownerId,
        booking.id,
        { code: challenge.code }
    );
}

function getChallenge(
    bookingId: string,
    operation: "HANDOVER" | "RETURN" = "HANDOVER",
) {
    return prisma.verificationCode.findUniqueOrThrow({
        where: {
            bookingId_operation: {
                bookingId,
                operation,
            },
        },
    });
}

function wrongCode(code: string): string {
    return code === "000000"
        ? "111111"
        : "000000";
}

// Control logical action time while retaining real
// PostgreSQL transactions and constraints.

function lifecycleClock(now: Date) {
    return {
        now,
        today: new Date(
            now.getTime() + 330 * 60_000
        ).toISOString().slice(0, 10),
    };
}


describe("Verification security", () => {

    it("enforces participant roles and hides private bookings", async () => {
        const booking = await confirmRental();

        await expect(
            generateHandoverCode(ownerId, booking.id)
        ).rejects.toMatchObject({
            statusCode: 403,
            code: "FORBIDDEN",
        });

        await expect(
            generateHandoverCode(
                otherBorrowerId,
                booking.id
            )
        ).rejects.toMatchObject({
            statusCode: 404,
            code: "NOT_FOUND",
        });

        const generated = await generateHandoverCode(
            borrowerId,
            booking.id
        );

        await expect(
            verifyHandoverCode(
                borrowerId,
                booking.id,
                { code: generated.code }
            )
        ).rejects.toMatchObject({
            statusCode: 403,
        });

        await expect(
            verifyHandoverCode(
                otherBorrowerId,
                booking.id,
                { code: generated.code }
            )
        ).rejects.toMatchObject({
            statusCode: 404,
        });

        expect(
            await getChallenge(booking.id)
        ).toMatchObject({
            failedAttempts: 0,
            budgetFailedAttempts: 0,
            consumedAt: null,
        });
    });


    it("persists eligible failed guesses across HTTP errors", async () => {
        const booking = await confirmRental();

        const borrowerLogin = await loginFor(borrowerId);
        const lenderLogin = await loginFor(ownerId);

        const base = `/api/v1/bookings/${booking.id}`;

        // Generation must accept an omitted body.
        const generated = await request(app)
            .post(`${base}/handover/code`)
            .set("Origin", env.APP_ORIGIN)
            .set("X-CSRF-Token", borrowerLogin.csrfToken)
            .set("Cookie", bookingCookie(borrowerLogin));

        expect(generated.status).toBe(200);

        expect(generated.headers["cache-control"])
            .toContain("no-store");

        const code: string = generated.body.data.code;

        expect(code).toMatch(/^[0-9]{6}$/);

        const malformed = await bookingPost(
            `${base}/handover/verify`,
            lenderLogin,
            { code: "123" }
        );

        expect(malformed.status).toBe(400);

        expect(
            await getChallenge(booking.id)
        ).toMatchObject({
            failedAttempts: 0,
            budgetFailedAttempts: 0,
        });

        const incorrect = await bookingPost(
            `${base}/handover/verify`,
            lenderLogin,
            { code: wrongCode(code) }
        );

        expect(incorrect.status).toBe(400);
        expect(incorrect.body.error.code)
            .toBe("INVALID_CODE");

        expect(
            await getChallenge(booking.id)
        ).toMatchObject({
            failedAttempts: 1,
            budgetFailedAttempts: 1,
            consumedAt: null,
        });

        const detail = await request(app)
            .get(base)
            .set("Cookie", bookingCookie(borrowerLogin));

        expect(detail.status).toBe(200);

        for (const field of [
            "code",
            "verifierHmac",
            "failedAttempts",
            "budgetFailedAttempts",
            "generation",
            "verificationCodes",
        ]) {
            expect(detail.body.data)
                .not.toHaveProperty(field);
        }
    });


    it("enforces cooldown and invalidates the previous generation", async () => {
        const booking = await confirmRental();

        const first = await generateHandoverCode(
            borrowerId,
            booking.id
        );

        const current = await getChallenge(booking.id);

        const clockSpy = vi.spyOn(
            listingTransaction,
            "readDatabaseClock"
        );

        clockSpy.mockResolvedValue(
            lifecycleClock(
                new Date(
                    current.generatedAt.getTime() + 59_999
                )
            )
        );

        await expect(
            generateHandoverCode(
                borrowerId,
                booking.id
            )
        ).rejects.toMatchObject({
            statusCode: 429,
            code: "CODE_COOLDOWN",
            details: {
                retryAfterSeconds: 1,
            },
        });

        const login = await loginFor(borrowerId);

        const cooldown = await bookingPost(
            `/api/v1/bookings/${booking.id}/handover/code`,
            login,
            {}
        );

        expect(cooldown.status).toBe(429);
        expect(cooldown.headers["retry-after"]).toBe("1");

        // Regeneration is permitted at exactly 60 seconds.
        clockSpy.mockResolvedValue(
            lifecycleClock(
                new Date(
                    current.generatedAt.getTime() + 60_000
                )
            )
        );

        const second = await generateHandoverCode(
            borrowerId,
            booking.id
        );

        expect(second.code).not.toBe(first.code);

        expect(
            await getChallenge(booking.id)
        ).toMatchObject({
            generation: 2,
            failedAttempts: 0,
            budgetFailedAttempts: 0,
        });

        await expect(
            verifyHandoverCode(
                ownerId,
                booking.id,
                { code: first.code }
            )
        ).rejects.toMatchObject({
            code: "INVALID_CODE",
        });

        expect(
            await getChallenge(booking.id)
        ).toMatchObject({
            failedAttempts: 1,
            budgetFailedAttempts: 1,
        });
    });


    it("rejects the code exactly at its expiry deadline", async () => {
        const booking = await confirmRental();

        const generated = await generateHandoverCode(
            borrowerId,
            booking.id
        );

        vi.spyOn(
            listingTransaction,
            "readDatabaseClock"
        ).mockResolvedValue(
            lifecycleClock(
                new Date(generated.expiresAt)
            )
        );

        await expect(
            verifyHandoverCode(
                ownerId,
                booking.id,
                { code: generated.code }
            )
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "CODE_EXPIRED",
        });

        expect(
            await getChallenge(booking.id)
        ).toMatchObject({
            failedAttempts: 0,
            budgetFailedAttempts: 0,
            consumedAt: null,
        });
    });


    it("enforces five attempts per generation and fifteen per fixed window", async () => {
        const booking = await activateRental();

        let generated = await generateReturnCode(
            ownerId,
            booking.id
        );

        const initial = await getChallenge(
            booking.id,
            "RETURN"
        );

        const windowStart =
            initial.budgetWindowStartedAt.getTime();

        const clockSpy = vi.spyOn(
            listingTransaction,
            "readDatabaseClock"
        );

        for (let generation = 1; generation <= 3; generation++) {

            const current = await getChallenge(
                booking.id,
                "RETURN"
            );

            clockSpy.mockResolvedValue(
                lifecycleClock(current.generatedAt)
            );

            expect(current.generation)
                .toBe(generation);

            for (let attempt = 1; attempt <= 5; attempt++) {

                await expect(
                    verifyReturnCode(
                        borrowerId,
                        booking.id,
                        {
                            code: wrongCode(generated.code),
                        }
                    )
                ).rejects.toMatchObject({
                    statusCode: attempt === 5 ? 429 : 400,

                    code: attempt === 5
                        ? "CODE_ATTEMPTS_EXHAUSTED"
                        : "INVALID_CODE",
                });
            }

            // Even the correct code is blocked after
            // this generation's attempt budget is exhausted.

            await expect(
                verifyReturnCode(
                    borrowerId,
                    booking.id,
                    { code: generated.code }
                )
            ).rejects.toMatchObject({
                code: "CODE_ATTEMPTS_EXHAUSTED",
            });

            expect(
                await getChallenge(booking.id, "RETURN")
            ).toMatchObject({
                failedAttempts: 5,
                budgetFailedAttempts: generation * 5,
                consumedAt: null,
            });

            if (generation < 3) {
                clockSpy.mockResolvedValue(
                    lifecycleClock(
                        new Date(
                            current.generatedAt.getTime() +
                            60_000
                        )
                    )
                );

                generated = await generateReturnCode(
                    ownerId,
                    booking.id
                );
            }
        }

        // The budget cannot reset one millisecond early.

        clockSpy.mockResolvedValue(
            lifecycleClock(
                new Date(windowStart + 86_400_000 - 1)
            )
        );

        await expect(
            generateReturnCode(
                ownerId,
                booking.id
            )
        ).rejects.toMatchObject({
            code: "CODE_ATTEMPTS_EXHAUSTED",
        });

        // Exactly 24 hours: regeneration becomes possible.

        clockSpy.mockResolvedValue(
            lifecycleClock(
                new Date(windowStart + 86_400_000)
            )
        );

        await generateReturnCode(
            ownerId,
            booking.id
        );

        expect(
            await getChallenge(booking.id, "RETURN")
        ).toMatchObject({
            generation: 4,
            failedAttempts: 0,
            budgetFailedAttempts: 0,
        });
    });
});


describe("Handover lifecycle integrity", () => {

    it("rejects handover before start and reconciles no-show expiry", async () => {
        const booking = await confirmRental(1, 3);

        await expect(
            generateHandoverCode(
                borrowerId,
                booking.id
            )
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "INVALID_STATE",
        });

        vi.spyOn(
            listingTransaction,
            "readDatabaseClock"
        ).mockResolvedValue(
            lifecycleClock(
                new Date(`${day(4)}T12:00:00+05:30`)
            )
        );

        await expect(
            generateHandoverCode(
                borrowerId,
                booking.id
            )
        ).rejects.toMatchObject({
            code: "BOOKING_EXPIRED",
        });

        expect(
            await prisma.booking.findUniqueOrThrow({
                where: { id: booking.id },
            })
        ).toMatchObject({
            status: "EXPIRED",
            closedReason: "NO_SHOW",
            borrowerContactEmail: null,
            lenderContactEmail: null,
        });

        expect(
            await prisma.calendarClaim.count({
                where: { bookingId: booking.id },
            })
        ).toBe(0);
    });


    it("allows concurrent verification to succeed only once", async () => {
        const booking = await confirmRental();

        const generated = await generateHandoverCode(
            borrowerId,
            booking.id
        );

        const input = { code: generated.code };

        const [first, second] =
            await raceListingWriters(
                () => verifyHandoverCode(
                    ownerId,
                    booking.id,
                    input
                ),

                () => verifyHandoverCode(
                    ownerId,
                    booking.id,
                    input
                )
            );

        expect(first.status).toBe("fulfilled");

        expect(second).toMatchObject({
            status: "rejected",
            reason: {
                statusCode: 409,
                code: "INVALID_STATE",
            },
        });

        expect(
            await getChallenge(booking.id)
        ).toMatchObject({
            consumedAt: expect.any(Date),
            failedAttempts: 0,
        });

        expect(
            await prisma.booking.count({
                where: {
                    listingId,
                    status: "ACTIVE",
                },
            })
        ).toBe(1);

        expect(
            await prisma.calendarClaim.count({
                where: { bookingId: booking.id },
            })
        ).toBe(3);
    });


    it("rolls back code consumption if activation fails", async () => {
        const booking = await confirmRental();

        const generated = await generateHandoverCode(
            borrowerId,
            booking.id
        );

        vi.spyOn(
            bookingRepository,
            "activateConfirmedBooking"
        ).mockRejectedValueOnce(
            new Error("Injected activation failure")
        );

        await expect(
            verifyHandoverCode(
                ownerId,
                booking.id,
                { code: generated.code }
            )
        ).rejects.toThrow("Injected activation failure");

        expect(
            await getChallenge(booking.id)
        ).toMatchObject({
            consumedAt: null,
        });

        expect(
            await prisma.booking.findUniqueOrThrow({
                where: { id: booking.id },
            })
        ).toMatchObject({
            status: "CONFIRMED",
            actualHandoverAt: null,
        });

        const result = await verifyHandoverCode(
            ownerId,
            booking.id,
            { code: generated.code }
        );

        expect(result.status).toBe("ACTIVE");
    });


    it("prevents competing handovers across adjacent rental days", async () => {
        const first = await confirmRental(0, 0);

        const second = await confirmRental(
            1,
            2,
            otherBorrowerId
        );

        const firstCode = await generateHandoverCode(
            borrowerId,
            first.id
        );

        const firstChallenge = await getChallenge(first.id);

        const nextDay = new Date(
            `${day(1)}T00:00:00+05:30`
        );

        // Seed a valid next-day challenge to isolate
        // the verification race across an IST boundary.

        const secondCode = "123456";

        const secret = Buffer.from(
            env.VERIFICATION_SECRET,
            "hex"
        );

        await prisma.verificationCode.create({
            data: {
                bookingId: second.id,
                operation: "HANDOVER",
                generation: 1,

                verifierHmac: new Uint8Array(
                    createVerificationHmac(
                        secret,
                        {
                            bookingId: second.id,
                            operation: "HANDOVER",
                            generation: 1,
                        },
                        secondCode
                    )
                ),

                generatedAt: nextDay,

                expiresAt: new Date(
                    nextDay.getTime() + 600_000
                ),

                budgetWindowStartedAt: nextDay,
            },
        });

        const clockSpy = vi.spyOn(
            listingTransaction,
            "readDatabaseClock"
        );

        clockSpy
            .mockResolvedValueOnce(
                lifecycleClock(firstChallenge.generatedAt)
            )
            .mockResolvedValueOnce(
                lifecycleClock(nextDay)
            );

        const [a, b] = await raceListingWriters(
            () => verifyHandoverCode(
                ownerId,
                first.id,
                { code: firstCode.code }
            ),

            () => verifyHandoverCode(
                ownerId,
                second.id,
                { code: secondCode }
            )
        );

        expect(a.status).toBe("fulfilled");

        expect(b).toMatchObject({
            status: "rejected",
            reason: {
                code: "ACTIVE_RENTAL_EXISTS",
            },
        });

        clockSpy.mockResolvedValue(
            lifecycleClock(nextDay)
        );

        const blocked = await getBookingDetail(
            otherBorrowerId,
            second.id
        );

        expect(blocked.status).toBe("CONFIRMED");
        expect(blocked.allowedActions).toEqual(["CANCEL"]);

        expect(
            await getChallenge(second.id)
        ).toMatchObject({
            failedAttempts: 0,
            consumedAt: null,
        });

        const returnCode = await generateReturnCode(
            ownerId,
            first.id
        );

        await verifyReturnCode(
            borrowerId,
            first.id,
            { code: returnCode.code }
        );

        // Returning the previous rental must not permit
        // another handover on the same IST day.

        await expect(
            verifyHandoverCode(
                ownerId,
                second.id,
                { code: secondCode }
            )
        ).rejects.toMatchObject({
            code: "TURNOVER_UNAVAILABLE",
        });

        expect(
            await getChallenge(second.id)
        ).toMatchObject({
            failedAttempts: 0,
            consumedAt: null,
        });

        expect(
            await prisma.calendarClaim.count({
                where: { bookingId: second.id },
            })
        ).toBe(2);

        // The subsequent booking remains intact and can
        // proceed on the following scheduled day.

        clockSpy.mockResolvedValue(
            lifecycleClock(
                new Date(`${day(2)}T12:00:00+05:30`)
            )
        );

        const regenerated = await generateHandoverCode(
            otherBorrowerId,
            second.id
        );

        const activated = await verifyHandoverCode(
            ownerId,
            second.id,
            { code: regenerated.code }
        );

        expect(activated.status).toBe("ACTIVE");
    });
});


describe("Return lifecycle integrity", () => {

    it.each([0, 2, 3])(
        "completes return on offset %i without changing the quote",
        async returnOffset => {

            const booking = await activateRental();

            const actualHandover = new Date(
                booking.actualHandoverAt!
            );

            const now = returnOffset === 0
                ? actualHandover
                : new Date(
                    `${day(returnOffset)}T12:00:00+05:30`
                );

            vi.spyOn(
                listingTransaction,
                "readDatabaseClock"
            ).mockResolvedValue(lifecycleClock(now));

            const generated = await generateReturnCode(
                ownerId,
                booking.id
            );

            const completed = await verifyReturnCode(
                borrowerId,
                booking.id,
                { code: generated.code }
            );

            expect(completed).toMatchObject({
                status: "COMPLETED",

                actualReturnAt: now.toISOString(),
                closedAt: now.toISOString(),

                startDate: booking.startDate,
                endDate: booking.endDate,
                dailyPrice: booking.dailyPrice,
                totalPrice: booking.totalPrice,

                otherPartyContact: null,
                overdue: false,
                allowedActions: ["REVIEW"],
                reviewed: false,
            });

            const stored =
                await prisma.booking.findUniqueOrThrow({
                    where: { id: booking.id },
                });

            expect(stored).toMatchObject({
                borrowerContactEmail: null,
                borrowerContactPhone: null,
                lenderContactEmail: null,
                lenderContactPhone: null,
            });

            const claims = await prisma.calendarClaim.findMany({
                where: {
                    bookingId: booking.id,
                },

                orderBy: {
                    claimDate: "asc",
                },
            });

            const expectedDates = Array.from(
                {
                    length: Math.min(returnOffset + 1, 3),
                },
                (_, index) => day(index)
            );

            expect(
                claims.map(
                    claim => formatDateOnly(claim.claimDate)
                )
            ).toEqual(expectedDates);

            expect(
                await getChallenge(booking.id, "RETURN")
            ).toMatchObject({
                consumedAt: now,
            });
        }
    );


    it("allows return while listing is paused", async () => {
        const booking = await activateRental();

        await prisma.listing.update({
            where: { id: listingId },
            data: { status: "PAUSED" },
        });

        const generated = await generateReturnCode(
            ownerId,
            booking.id
        );

        const completed = await verifyReturnCode(
            borrowerId,
            booking.id,
            { code: generated.code }
        );

        expect(completed.status).toBe("COMPLETED");
        expect(completed.listing.status).toBe("PAUSED");
    });


    it("enforces return-specific roles and operation isolation", async () => {
        const booking = await confirmRental();

        const handover = await generateHandoverCode(
            borrowerId,
            booking.id
        );

        await verifyHandoverCode(
            ownerId,
            booking.id,
            { code: handover.code }
        );

        await expect(
            generateReturnCode(
                borrowerId,
                booking.id
            )
        ).rejects.toMatchObject({
            statusCode: 403,
        });

        await expect(
            generateReturnCode(
                otherBorrowerId,
                booking.id
            )
        ).rejects.toMatchObject({
            statusCode: 404,
        });

        const generated = await generateReturnCode(
            ownerId,
            booking.id
        );

        await expect(
            verifyReturnCode(
                ownerId,
                booking.id,
                { code: generated.code }
            )
        ).rejects.toMatchObject({
            statusCode: 403,
        });

        expect(generated.code).not.toBe(handover.code);

        await expect(
            verifyReturnCode(
                borrowerId,
                booking.id,
                { code: handover.code }
            )
        ).rejects.toMatchObject({
            code: "INVALID_CODE",
        });

        expect(
            await getChallenge(booking.id, "RETURN")
        ).toMatchObject({
            failedAttempts: 1,
            budgetFailedAttempts: 1,
            consumedAt: null,
        });
    });


    it("prevents concurrent return verification and replay", async () => {
        const booking = await activateRental();

        const generated = await generateReturnCode(
            ownerId,
            booking.id
        );

        const input = { code: generated.code };

        const [first, second] =
            await raceListingWriters(
                () => verifyReturnCode(
                    borrowerId,
                    booking.id,
                    input
                ),

                () => verifyReturnCode(
                    borrowerId,
                    booking.id,
                    input
                )
            );

        expect(first.status).toBe("fulfilled");

        expect(second).toMatchObject({
            status: "rejected",
            reason: {
                code: "INVALID_STATE",
            },
        });

        expect(
            await prisma.booking.findUniqueOrThrow({
                where: { id: booking.id },
            })
        ).toMatchObject({
            status: "COMPLETED",
        });

        expect(
            await getChallenge(booking.id, "RETURN")
        ).toMatchObject({
            consumedAt: expect.any(Date),
            failedAttempts: 0,
        });
    });


    it("rolls back completion and consumption when claim release fails", async () => {
        const booking = await activateRental();

        const generated = await generateReturnCode(
            ownerId,
            booking.id
        );

        vi.spyOn(
            bookingRepository,
            "releaseReservationsAfterReturn"
        ).mockRejectedValueOnce(
            new Error("Injected reservation release failure")
        );

        await expect(
            verifyReturnCode(
                borrowerId,
                booking.id,
                { code: generated.code }
            )
        ).rejects.toThrow(
            "Injected reservation release failure"
        );

        const stored =
            await prisma.booking.findUniqueOrThrow({
                where: { id: booking.id },
            });

        expect(stored).toMatchObject({
            status: "ACTIVE",
            actualReturnAt: null,
            closedAt: null,
            borrowerContactEmail: expect.any(String),
            lenderContactEmail: expect.any(String),
        });

        expect(
            await getChallenge(booking.id, "RETURN")
        ).toMatchObject({
            consumedAt: null,
        });

        expect(
            await prisma.calendarClaim.count({
                where: { bookingId: booking.id },
            })
        ).toBe(3);

        const completed = await verifyReturnCode(
            borrowerId,
            booking.id,
            { code: generated.code }
        );

        expect(completed.status).toBe("COMPLETED");
    });
});