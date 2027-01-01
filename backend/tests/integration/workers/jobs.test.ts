import { randomUUID, randomBytes } from "node:crypto";

import {
    describe,
    expect,
    it,
    vi,
    beforeEach,
    afterEach,
} from "vitest";

import prisma from "../../../src/db/prisma.js";

import {
    runBookingExpiryJob,
    runReturnReminderJob,
    cleanupExpiredSessions,
} from "../../../src/workers/jobs.js";

import {
    runWorkerTick,
    runWorkerLoop,
} from "../../../src/workers/scheduler.js";

import {
    findExpiryListingCandidates,
    findReturnReminderCandidates,
} from "../../../src/modules/bookings/booking.repository.js";

import {
    readDatabaseClock,
} from "../../../src/modules/listings/listing.transaction.js";

import {
    parseDateOnly,
    formatDateOnly,
} from "../../../src/utils/calendar-date.js";

import type {
    EmailProvider,
} from "../../../src/modules/email/email.types.js";

let ownerId: string;
let borrowerId: string;

let collegeId: string;
let categoryId: number;

let userIds: string[];
let listingIds: string[];

let clock: Awaited<ReturnType<typeof readDatabaseClock>>;

// ====================
// Helpers
// ====================

function day(offset: number): string {
    const date = parseDateOnly(clock.today);

    date.setUTCDate(date.getUTCDate() + offset);

    return formatDateOnly(date);
}

async function createUser() {
    const unique = randomUUID();

    const user = await prisma.user.create({
        data: {
            googleSub: unique,
            email: `${unique}@example.test`,
            name: "Worker Test User",
            collegeId,
        },
    });

    userIds.push(user.id);

    return user.id;
}

async function createListing() {
    const listing = await prisma.listing.create({
        data: {
            ownerId,
            collegeId,
            categoryId,

            title: "Worker Test Calculator",
            description: "Functional calculator",
            condition: "GOOD",
            dailyPrice: "35.50",
            preferredPickupLocation: "College library",
            maxRentalDays: 7,
            status: "PUBLISHED",
        },
    });

    listingIds.push(listing.id);

    await prisma.listingImage.create({
        data: {
            listingId: listing.id,
            cloudinaryPublicId: randomUUID(),
            imageUrl: "https://example.test/calculator.webp",
            position: 1,
        },
    });

    return listing.id;
}

async function seedBooking(
    listingId: string,
    status: "PENDING" | "CONFIRMED" | "ACTIVE" | "COMPLETED",
    startOffset: number,
    endOffset = startOffset,
) {
    const startDate = day(startOffset);
    const endDate = day(endOffset);

    const scheduledStart = new Date(
        `${startDate}T00:00:00+05:30`
    );

    const createdAt = new Date(
        Math.min(
            clock.now.getTime() - 3_600_000,
            scheduledStart.getTime() - 3_600_000
        )
    );

    const pendingExpiresAt = new Date(
        Math.min(
            createdAt.getTime() + 48 * 3_600_000,
            scheduledStart.getTime() + 24 * 3_600_000
        )
    );

    const approved = status !== "PENDING";

    const handedOver =
        status === "ACTIVE" ||
        status === "COMPLETED";

    const completed = status === "COMPLETED";

    const booking = await prisma.booking.create({
        data: {
            listingId,
            borrowerId,

            status,

            startDate: parseDateOnly(startDate),
            endDate: parseDateOnly(endDate),

            dailyPriceSnapshot: "35.50",

            createdAt,
            pendingExpiresAt,

            approvedAt: approved
                ? new Date(createdAt.getTime() + 60_000)
                : null,

            actualHandoverAt: handedOver
                ? scheduledStart
                : null,

            actualReturnAt: completed
                ? clock.now
                : null,

            closedAt: completed
                ? clock.now
                : null,

            borrowerContactEmail: completed
                ? null
                : "borrower@example.test",

            lenderContactEmail: approved && !completed
                ? "owner@example.test"
                : null,
        },
    });

    if (approved) {
        for (
            let offset = startOffset;
            offset <= endOffset;
            offset++
        ) {
            await prisma.calendarClaim.create({
                data: {
                    listingId,
                    bookingId: booking.id,
                    claimDate: parseDateOnly(day(offset)),
                    claimType: "RESERVATION",
                },
            });
        }
    }

    return booking;
}

async function seedSession(
    expired: boolean,
    revoked = false,
) {
    const createdAt = new Date(
        clock.now.getTime() - 3 * 86_400_000
    );

    const expiresAt = new Date(
        clock.now.getTime() +
        (expired ? -3_600_000 : 86_400_000)
    );

    const consumedAt = new Date(
        createdAt.getTime() + 3_600_000
    );

    const session = await prisma.authSession.create({
        data: {
            userId: borrowerId,
            createdAt,
            expiresAt,

            revokedAt: revoked ? clock.now : null,
            revokeReason: revoked ? "LOGOUT" : null,
        },
    });

    await prisma.refreshToken.createMany({
        data: [
            {
                sessionId: session.id,
                tokenHash: Uint8Array.from(randomBytes(32)),
                generation: 1,
                createdAt,
                expiresAt,
                consumedAt,
            },
            {
                sessionId: session.id,
                tokenHash: Uint8Array.from(randomBytes(32)),
                generation: 2,
                createdAt: consumedAt,
                expiresAt,
                consumedAt: null,
            },
        ],
    });

    return session;
}

// ====================
// Setup and cleanup
// ====================

beforeEach(async () => {
    userIds = [];
    listingIds = [];

    clock = await readDatabaseClock(prisma);

    // Global worker jobs require an isolated test database.

    const expiryCandidates =
        await findExpiryListingCandidates(prisma);

    const reminderCandidates =
        await findReturnReminderCandidates(prisma);

    const expiredSessions = await prisma.authSession.count({
        where: {
            expiresAt: { lte: clock.now },
        },
    });

    const readyOutbox = await prisma.notificationOutbox.count({
        where: {
            OR: [
                {
                    status: "PENDING",
                    attempts: { lt: 5 },
                    availableAt: { lte: clock.now },
                },
                {
                    status: "CLAIMED",
                    leaseUntil: { lte: clock.now },
                },
            ],
        },
    });

    if (
        expiryCandidates.length ||
        reminderCandidates.length ||
        expiredSessions ||
        readyOutbox
    ) {
        throw new Error(
            "Worker tests require an isolated test database"
        );
    }

    const college = await prisma.college.findFirstOrThrow();

    const category = await prisma.category.findUniqueOrThrow({
        where: {
            slug: "calculators-instruments",
        },
    });

    collegeId = college.id;
    categoryId = category.id;

    ownerId = await createUser();
    borrowerId = await createUser();
});

afterEach(async () => {
    vi.restoreAllMocks();

    await prisma.notificationOutbox.deleteMany({
        where: {
            booking: {
                listingId: { in: listingIds },
            },
        },
    });

    await prisma.calendarClaim.deleteMany({
        where: {
            listingId: { in: listingIds },
        },
    });

    await prisma.booking.deleteMany({
        where: {
            listingId: { in: listingIds },
        },
    });

    await prisma.listing.deleteMany({
        where: {
            id: { in: listingIds },
        },
    });

    await prisma.authSession.deleteMany({
        where: {
            userId: { in: userIds },
        },
    });

    await prisma.user.deleteMany({
        where: {
            id: { in: userIds },
        },
    });
});

// ====================
// Booking expiry
// ====================

describe("Booking expiry job", () => {

    it("reconciles expired requests and no-shows without duplicate intents", async () => {
        const listingId = await createListing();

        const pending = await seedBooking(
            listingId, "PENDING", -3
        );

        const noShow = await seedBooking(
            listingId, "CONFIRMED", -1
        );

        const livePending = await seedBooking(
            listingId, "PENDING", 2
        );

        const liveConfirmed = await seedBooking(
            listingId, "CONFIRMED", 0
        );

        expect(await runBookingExpiryJob()).toBe(2);

        const expiredPending =
            await prisma.booking.findUniqueOrThrow({
                where: { id: pending.id },
            });

        expect(expiredPending).toMatchObject({
            status: "EXPIRED",
            closedReason: "PENDING_EXPIRED",
            borrowerContactEmail: null,
        });

        const expiredConfirmed =
            await prisma.booking.findUniqueOrThrow({
                where: { id: noShow.id },
            });

        expect(expiredConfirmed).toMatchObject({
            status: "EXPIRED",
            closedReason: "NO_SHOW",
            borrowerContactEmail: null,
            lenderContactEmail: null,
        });

        const untouchedPending =
            await prisma.booking.findUniqueOrThrow({
                where: { id: livePending.id },
            });

        expect(untouchedPending.status).toBe("PENDING");

        const untouchedConfirmed =
            await prisma.booking.findUniqueOrThrow({
                where: { id: liveConfirmed.id },
            });

        expect(untouchedConfirmed.status).toBe("CONFIRMED");

        expect(await prisma.calendarClaim.count({
            where: { bookingId: noShow.id },
        })).toBe(0);

        expect(await prisma.calendarClaim.count({
            where: { bookingId: liveConfirmed.id },
        })).toBe(1);

        const notifications =
            await prisma.notificationOutbox.findMany({
                where: {
                    booking: { listingId },
                },
            });

        expect(notifications).toHaveLength(3);

        expect(notifications).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    bookingId: pending.id,
                    recipientId: borrowerId,
                    eventType: "BOOKING_EXPIRED",
                }),
                expect.objectContaining({
                    bookingId: noShow.id,
                    recipientId: borrowerId,
                    eventType: "BOOKING_EXPIRED",
                }),
                expect.objectContaining({
                    bookingId: noShow.id,
                    recipientId: ownerId,
                    eventType: "BOOKING_EXPIRED",
                }),
            ])
        );

        // Repeated scheduler tick must be idempotent.

        expect(await runBookingExpiryJob()).toBe(0);

        expect(await prisma.notificationOutbox.count({
            where: {
                booking: { listingId },
            },
        })).toBe(3);
    });
});

// ====================
// Return reminders
// ====================

describe("Return reminder job", () => {

    it("creates due and overdue reminders only for eligible active rentals", async () => {
        const due = await seedBooking(
            await createListing(),
            "ACTIVE",
            0
        );

        const overdue = await seedBooking(
            await createListing(),
            "ACTIVE",
            -1
        );

        await seedBooking(
            await createListing(),
            "ACTIVE",
            0,
            1
        );

        await seedBooking(
            await createListing(),
            "COMPLETED",
            -1
        );

        expect(await runReturnReminderJob()).toBe(2);

        const notifications =
            await prisma.notificationOutbox.findMany({
                where: {
                    booking: {
                        listingId: { in: listingIds },
                    },
                },
            });

        expect(notifications).toHaveLength(2);

        expect(notifications).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    bookingId: due.id,
                    recipientId: borrowerId,
                    eventType: "RETURN_DUE",
                }),
                expect.objectContaining({
                    bookingId: overdue.id,
                    recipientId: borrowerId,
                    eventType: "RETURN_OVERDUE",
                }),
            ])
        );

        expect(await runReturnReminderJob()).toBe(0);
    });

    it("deduplicates concurrent reminder jobs", async () => {
        const booking = await seedBooking(
            await createListing(),
            "ACTIVE",
            0
        );

        const results = await Promise.all([
            runReturnReminderJob(),
            runReturnReminderJob(),
        ]);

        expect(
            results.reduce((sum, count) => sum + count, 0)
        ).toBe(1);

        expect(await prisma.notificationOutbox.count({
            where: {
                bookingId: booking.id,
                eventType: "RETURN_DUE",
                recipientId: borrowerId,
            },
        })).toBe(1);
    });
});

// ====================
// Session cleanup
// ====================

describe("Expired session cleanup", () => {

    it("deletes expired families in bounded batches while preserving live token history", async () => {
        const first = await seedSession(true);
        const second = await seedSession(true);

        const live = await seedSession(false);
        const revoked = await seedSession(false, true);

        expect(await cleanupExpiredSessions(1)).toBe(1);

        expect(await prisma.authSession.count({
            where: {
                id: { in: [first.id, second.id] },
            },
        })).toBe(1);

        expect(await cleanupExpiredSessions(1)).toBe(1);

        expect(await prisma.authSession.count({
            where: {
                id: { in: [first.id, second.id] },
            },
        })).toBe(0);

        // Refresh tokens cascade with expired sessions.

        expect(await prisma.refreshToken.count({
            where: {
                sessionId: { in: [first.id, second.id] },
            },
        })).toBe(0);

        // Active and revoked-but-unexpired families remain.

        expect(await prisma.authSession.count({
            where: {
                id: { in: [live.id, revoked.id] },
            },
        })).toBe(2);

        expect(await prisma.refreshToken.count({
            where: {
                sessionId: { in: [live.id, revoked.id] },
            },
        })).toBe(4);

        expect(await cleanupExpiredSessions()).toBe(0);
    });

    it("skips sessions currently locked by another transaction", async () => {
        const first = await seedSession(true);
        const second = await seedSession(true);

        await prisma.$transaction(async tx => {
            await tx.$queryRaw`
                SELECT id
                FROM auth_sessions
                WHERE id = ${first.id}::uuid
                FOR UPDATE
            `;

            expect(await cleanupExpiredSessions()).toBe(1);

            expect(await tx.authSession.findUnique({
                where: { id: first.id },
            })).not.toBeNull();
        });

        expect(await prisma.authSession.findUnique({
            where: { id: second.id },
        })).toBeNull();

        expect(await cleanupExpiredSessions()).toBe(1);
    });
});

// ====================
// Worker integration
// ====================

describe("Worker scheduler", () => {

    it("continues processing after an individual email delivery failure", async () => {
        const listingId = await createListing();

        await seedBooking(listingId, "PENDING", -2);
        await seedBooking(listingId, "PENDING", -3);

        const provider = {
            send: vi.fn<EmailProvider["send"]>()
                .mockRejectedValueOnce(
                    new Error("Provider failure")
                )
                .mockResolvedValue({
                    status: "accepted",
                }),
        };

        const controller = new AbortController();

        await runWorkerTick(
            provider,
            controller.signal
        );

        const notifications =
            await prisma.notificationOutbox.findMany({
                where: {
                    booking: { listingId },
                },
            });

        expect(notifications).toHaveLength(2);

        expect(
            notifications.map(n => n.status).sort()
        ).toEqual(["SENT", "UNCERTAIN"]);

        expect(provider.send).toHaveBeenCalledTimes(2);

        expect(await prisma.booking.count({
            where: {
                listingId,
                status: "EXPIRED",
            },
        })).toBe(2);
    });

    it("finishes the current notification and stops on shutdown", async () => {
        const listingId = await createListing();

        await seedBooking(listingId, "PENDING", -2);
        await seedBooking(listingId, "PENDING", -3);

        const controller = new AbortController();

        const provider = {
            send: vi.fn<EmailProvider["send"]>(
                async () => {
                    controller.abort();

                    return { status: "accepted" };
                }
            ),
        };

        await runWorkerLoop(
            provider,
            controller.signal
        );

        expect(provider.send).toHaveBeenCalledTimes(1);

        const notifications =
            await prisma.notificationOutbox.findMany({
                where: {
                    booking: { listingId },
                },
            });

        expect(notifications).toHaveLength(2);

        expect(
            notifications.map(n => n.status).sort()
        ).toEqual(["PENDING", "SENT"]);
    });
});