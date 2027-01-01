import { randomUUID } from "node:crypto";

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
    claimNextNotification,
    finalizeNotification,
    markExpiredClaimsUncertain,
} from "../../../src/modules/notifications/outbox.repository.js";

import {
    processNextNotification,
} from "../../../src/modules/notifications/outbox.service.js";

import {
    readDatabaseClock,
} from "../../../src/modules/listings/listing.transaction.js";

import {
    parseDateOnly,
    formatDateOnly,
} from "../../../src/utils/calendar-date.js";

import type {
    EmailProvider,
    EmailDeliveryResult,
    EmailEventType,
} from "../../../src/modules/email/email.types.js";

let ownerId: string;
let borrowerId: string;
let listingId: string;
let userIds: string[];

let clock: Awaited<ReturnType<typeof readDatabaseClock>>;

// ====================
// Helpers
// ====================

function day(offset: number): string {
    const date = parseDateOnly(clock.today);

    date.setUTCDate(date.getUTCDate() + offset);

    return formatDateOnly(date);
}

async function createUser(collegeId: string) {
    const unique = randomUUID();

    const user = await prisma.user.create({
        data: {
            googleSub: unique,
            email: `${unique}@example.test`,
            name: "Outbox Test User",
            collegeId,
        },
    });

    userIds.push(user.id);

    return user.id;
}

async function seedBooking(
    status: "PENDING" | "ACTIVE" | "COMPLETED" = "PENDING",
    offset = 1,
) {
    const date = day(offset);

    const scheduledStart = new Date(
        `${date}T00:00:00+05:30`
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

    const handedOver = status !== "PENDING";
    const completed = status === "COMPLETED";

    const booking = await prisma.booking.create({
        data: {
            listingId,
            borrowerId,

            status,

            startDate: parseDateOnly(date),
            endDate: parseDateOnly(date),

            dailyPriceSnapshot: "35.50",

            createdAt,
            pendingExpiresAt,

            approvedAt: handedOver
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

            lenderContactEmail: status === "ACTIVE"
                ? "lender@example.test"
                : null,
        },
    });

    if (handedOver) {
        await prisma.calendarClaim.create({
            data: {
                listingId,
                bookingId: booking.id,
                claimDate: parseDateOnly(date),
                claimType: "RESERVATION",
            },
        });
    }

    return booking;
}

function enqueue(
    bookingId: string,
    eventType: EmailEventType = "BOOKING_REQUESTED",
    recipientId = ownerId,
    delayMs = -60_000,
) {
    return prisma.notificationOutbox.create({
        data: {
            bookingId,
            eventType,
            recipientId,

            availableAt: new Date(
                clock.now.getTime() + delayMs
            ),
        },
    });
}

function getNotification(id: string) {
    return prisma.notificationOutbox.findUniqueOrThrow({
        where: { id },
    });
}

function fakeProvider(
    result: EmailDeliveryResult = { status: "accepted" },
) {
    return {
        send: vi.fn<EmailProvider["send"]>()
            .mockResolvedValue(result),
    };
}

// ====================
// Setup
// ====================

beforeEach(async () => {
    userIds = [];
    listingId = "";

    clock = await readDatabaseClock(prisma);

    // Outbox claims are global. Never consume unrelated fixtures.

    const existing = await prisma.notificationOutbox.count({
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

    if (existing !== 0) {
        throw new Error(
            "Outbox tests require an isolated test database"
        );
    }

    const college = await prisma.college.findFirstOrThrow();

    const category = await prisma.category.findUniqueOrThrow({
        where: {
            slug: "calculators-instruments",
        },
    });

    ownerId = await createUser(college.id);
    borrowerId = await createUser(college.id);

    const listing = await prisma.listing.create({
        data: {
            ownerId,
            collegeId: college.id,
            categoryId: category.id,

            title: "Outbox Test Calculator",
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
});

// ====================
// Cleanup
// ====================

afterEach(async () => {
    vi.restoreAllMocks();

    if (listingId) {
        await prisma.notificationOutbox.deleteMany({
            where: {
                booking: { listingId },
            },
        });

        await prisma.calendarClaim.deleteMany({
            where: { listingId },
        });

        await prisma.booking.deleteMany({
            where: { listingId },
        });

        await prisma.listing.delete({
            where: { id: listingId },
        });
    }

    await prisma.user.deleteMany({
        where: {
            id: { in: userIds },
        },
    });
});

// ====================
// Claim concurrency
// ====================

describe("Outbox claiming", () => {

    it("allows concurrent workers to claim distinct notifications", async () => {
        const first = await seedBooking();
        const second = await seedBooking("PENDING", 2);

        const a = await enqueue(first.id);
        const b = await enqueue(second.id);

        const claims = await Promise.all([
            claimNextNotification(),
            claimNextNotification(),
        ]);

        expect(claims.every(Boolean)).toBe(true);

        expect(new Set(claims.map(claim => claim?.id)))
            .toEqual(new Set([a.id, b.id]));

        expect(claims[0]?.claimId)
            .not.toBe(claims[1]?.claimId);

        for (const claim of claims) {
            const stored = await getNotification(claim!.id);

            expect(stored).toMatchObject({
                status: "CLAIMED",
                attempts: 1,
                claimId: claim!.claimId,
            });

            expect(stored.leaseUntil).not.toBeNull();
        }

        expect(await claimNextNotification()).toBeNull();
    });

    it("skips a locked notification instead of waiting for it", async () => {
        const first = await seedBooking();
        const second = await seedBooking("PENDING", 2);

        const a = await enqueue(
            first.id,
            "BOOKING_REQUESTED",
            ownerId,
            -120_000
        );

        const b = await enqueue(second.id);

        await prisma.$transaction(async tx => {
            // The oldest notification remains locked.

            await tx.$queryRaw`
                SELECT id
                FROM notification_outbox
                WHERE id = ${a.id}::uuid
                FOR UPDATE
            `;

            // Separate transaction must skip A.

            const claim = await claimNextNotification();

            expect(claim?.id).toBe(b.id);
        });

        const next = await claimNextNotification();

        expect(next?.id).toBe(a.id);
    });

    it("prevents stale claims from finalizing another claim", async () => {
        const booking = await seedBooking();
        const notification = await enqueue(booking.id);

        const claim = (await claimNextNotification())!;

        const stale = await finalizeNotification(
            {
                ...claim,
                claimId: randomUUID(),
            },
            {
                status: "SENT",
                reason: null,
            }
        );

        expect(stale).toBe(false);

        expect(await getNotification(notification.id))
            .toMatchObject({
                status: "CLAIMED",
                claimId: claim.claimId,
            });

        const finalized = await finalizeNotification(
            claim,
            {
                status: "SENT",
                reason: null,
            }
        );

        expect(finalized).toBe(true);

        expect(await getNotification(notification.id))
            .toMatchObject({
                status: "SENT",
                claimId: null,
                leaseUntil: null,
            });

        expect(await finalizeNotification(claim, {
            status: "FAILED",
            reason: "STALE_WORKER",
        })).toBe(false);
    });

    it("marks expired leases uncertain without resending", async () => {
        const booking = await seedBooking();
        const notification = await enqueue(booking.id);

        const claim = (await claimNextNotification())!;

        await prisma.notificationOutbox.update({
            where: { id: notification.id },
            data: {
                leaseUntil: new Date(
                    clock.now.getTime() - 60_000
                ),
            },
        });

        expect(await markExpiredClaimsUncertain()).toBe(1);

        expect(await getNotification(notification.id))
            .toMatchObject({
                status: "UNCERTAIN",
                attempts: 1,
                claimId: null,
                leaseUntil: null,
                sentAt: null,
                lastError: "CLAIM_LEASE_EXPIRED",
            });

        expect(await claimNextNotification()).toBeNull();

        expect(await finalizeNotification(claim, {
            status: "SENT",
            reason: null,
        })).toBe(false);
    });
});

// ====================
// Delivery processing
// ====================

describe("Outbox delivery", () => {

    it("sends outside the claim transaction and uses the current recipient email", async () => {
        const booking = await seedBooking();
        const notification = await enqueue(booking.id);

        const currentEmail =
            `${randomUUID()}@example.test`;

        await prisma.user.update({
            where: { id: ownerId },
            data: {
                email: currentEmail,
            },
        });

        const provider: EmailProvider = {
            send: vi.fn<EmailProvider["send"]>(async message => {
                // The claimed row should already be committed
                // and its lock released.

                const rows = await prisma.$queryRaw<
                    { status: string }[]
                >`
                    SELECT status
                    FROM notification_outbox

                    WHERE id = ${notification.id}::uuid

                    FOR UPDATE NOWAIT
                `;

                expect(rows[0]?.status).toBe("CLAIMED");

                expect(message.to).toBe(currentEmail);
                expect(message.idempotencyKey)
                    .toBe(notification.id);

                return { status: "accepted" };
            }),
        };

        expect(await processNextNotification(provider))
            .toBe(true);

        const stored = await getNotification(notification.id);

        expect(stored).toMatchObject({
            status: "SENT",
            attempts: 1,
            claimId: null,
            leaseUntil: null,
            lastError: null,
        });

        expect(stored.sentAt).not.toBeNull();
        expect(provider.send).toHaveBeenCalledTimes(1);
    });

    it("does not process notifications scheduled for the future", async () => {
        const booking = await seedBooking();

        const notification = await enqueue(
            booking.id,
            "BOOKING_REQUESTED",
            ownerId,
            60_000
        );

        const provider = fakeProvider();

        expect(await processNextNotification(provider))
            .toBe(false);

        expect(provider.send).not.toHaveBeenCalled();

        expect(await getNotification(notification.id))
            .toMatchObject({
                status: "PENDING",
                attempts: 0,
            });
    });

    it("applies exponential backoff and stops after five attempts", async () => {
        const booking = await seedBooking();
        const notification = await enqueue(booking.id);

        const provider = fakeProvider({
            status: "retryable",
            reason: "PROVIDER_RATE_LIMITED",
        });

        for (let attempt = 1; attempt <= 5; attempt++) {
            expect(await processNextNotification(provider))
                .toBe(true);

            const stored = await getNotification(
                notification.id
            );

            expect(stored.attempts).toBe(attempt);
            expect(stored.claimId).toBeNull();
            expect(stored.leaseUntil).toBeNull();

            if (attempt < 5) {
                expect(stored.status).toBe("PENDING");

                expect(
                    stored.availableAt.getTime() -
                    stored.updatedAt.getTime()
                ).toBe(
                    60_000 * (2 ** (attempt - 1))
                );

                // Make the retry immediately eligible.
                // No arbitrary sleeps needed in tests.

                await prisma.notificationOutbox.update({
                    where: { id: notification.id },
                    data: {
                        availableAt: new Date(
                            clock.now.getTime() - 60_000
                        ),
                    },
                });

            } else {
                expect(stored.status).toBe("FAILED");
            }
        }

        expect(provider.send).toHaveBeenCalledTimes(5);

        expect(await processNextNotification(provider))
            .toBe(false);
    });

    it.each([
        ["permanent", "FAILED"],
        ["uncertain", "UNCERTAIN"],
    ] as const)(
        "handles %s provider results without resending",
        async (deliveryStatus, expectedStatus) => {
            const booking = await seedBooking();
            const notification = await enqueue(booking.id);

            const provider = fakeProvider({
                status: deliveryStatus,
                reason: "PROVIDER_TEST_FAILURE",
            });

            expect(await processNextNotification(provider))
                .toBe(true);

            expect(await getNotification(notification.id))
                .toMatchObject({
                    status: expectedStatus,
                    attempts: 1,
                    claimId: null,
                    leaseUntil: null,
                    sentAt: null,
                    lastError: "PROVIDER_TEST_FAILURE",
                });

            expect(await processNextNotification(provider))
                .toBe(false);

            expect(provider.send).toHaveBeenCalledTimes(1);

            // Email failure must not modify booking state.

            const storedBooking =
                await prisma.booking.findUniqueOrThrow({
                    where: { id: booking.id },
                });

            expect(storedBooking.status).toBe("PENDING");
        }
    );

    it("treats an unexpected provider exception as uncertain", async () => {
        const booking = await seedBooking();
        const notification = await enqueue(booking.id);

        const provider = {
            send: vi.fn<EmailProvider["send"]>()
                .mockRejectedValue(
                    new Error("Connection interrupted")
                ),
        };

        expect(await processNextNotification(provider))
            .toBe(true);

        expect(await getNotification(notification.id))
            .toMatchObject({
                status: "UNCERTAIN",
                attempts: 1,
                lastError: "PROVIDER_UNEXPECTED_FAILURE",
            });
    });

    it("prevents sending an event to the wrong participant", async () => {
        const booking = await seedBooking();

        const notification = await enqueue(
            booking.id,
            "BOOKING_REQUESTED",
            borrowerId
        );

        const provider = fakeProvider();

        expect(await processNextNotification(provider))
            .toBe(true);

        expect(provider.send).not.toHaveBeenCalled();

        expect(await getNotification(notification.id))
            .toMatchObject({
                status: "FAILED",
                lastError: "INVALID_EVENT_RECIPIENT",
            });
    });
});

// ====================
// Reminder eligibility
// ====================

describe("Outbox reminder eligibility", () => {

    it("skips reminders if the rental was completed before dispatch", async () => {
        const booking = await seedBooking("ACTIVE", 0);

        const notification = await enqueue(
            booking.id,
            "RETURN_DUE",
            borrowerId
        );

        await prisma.booking.update({
            where: { id: booking.id },
            data: {
                status: "COMPLETED",
                actualReturnAt: clock.now,
                closedAt: clock.now,

                borrowerContactEmail: null,
                borrowerContactPhone: null,
                lenderContactEmail: null,
                lenderContactPhone: null,
            },
        });

        const provider = fakeProvider();

        expect(await processNextNotification(provider))
            .toBe(true);

        expect(provider.send).not.toHaveBeenCalled();

        expect(await getNotification(notification.id))
            .toMatchObject({
                status: "SKIPPED",
                lastError: "REMINDER_NOT_ELIGIBLE",
            });
    });

    it.each([
        ["RETURN_DUE", 0, "SENT"],
        ["RETURN_DUE", -1, "SKIPPED"],
        ["RETURN_OVERDUE", 0, "SKIPPED"],
        ["RETURN_OVERDUE", -1, "SENT"],
    ] as const)(
        "%s with end-date offset %i becomes %s",
        async (eventType, offset, expectedStatus) => {
            const booking = await seedBooking(
                "ACTIVE",
                offset
            );

            const notification = await enqueue(
                booking.id,
                eventType,
                borrowerId
            );

            const provider = fakeProvider();

            expect(await processNextNotification(provider))
                .toBe(true);

            expect(await getNotification(notification.id))
                .toMatchObject({
                    status: expectedStatus,
                });

            expect(provider.send).toHaveBeenCalledTimes(
                expectedStatus === "SENT" ? 1 : 0
            );
        }
    );
});