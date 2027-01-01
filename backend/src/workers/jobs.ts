import prisma from "../db/prisma.js";

import {
    findExpiryListingCandidates,
    findReturnReminderCandidates,
} from "../modules/bookings/booking.repository.js";

import {
    reconcileExpiredListing,
} from "../modules/bookings/booking.service.js";

import {
    runListingTransaction,
    lockListing,
    readDatabaseClock,
} from "../modules/listings/listing.transaction.js";

import {
    formatDateOnly,
} from "../utils/calendar-date.js";

import {
    TRANSACTION_OPTIONS,
    configureTransaction,
} from "../utils/transaction.js";

// ====================
// Booking expiry job
// ====================

export async function runBookingExpiryJob(
    signal?: AbortSignal,
): Promise<number> {
    const candidates = await findExpiryListingCandidates(
        prisma
    );

    let expiredCount = 0;

    for (const candidate of candidates) {
        if (signal?.aborted) {
            break;
        }

        try {
            expiredCount += await reconcileExpiredListing(
                candidate.listingId
            );
        } catch {
            console.error(
                "[Worker] Listing expiry reconciliation failed"
            );
        }
    }

    return expiredCount;
}

// ====================
// Return reminder creation
// ====================

function enqueueReturnReminder(
    bookingId: string,
    listingId: string,
): Promise<number> {
    return runListingTransaction(async tx => {
        if (!await lockListing(tx, listingId)) {
            return 0;
        }

        const clock = await readDatabaseClock(tx);

        const booking = await tx.booking.findFirst({
            where: {
                id: bookingId,
                listingId,
                status: "ACTIVE",
            },

            select: {
                id: true,
                borrowerId: true,
                endDate: true,
            },
        });

        if (!booking) {
            return 0;
        }

        const endDate = formatDateOnly(
            booking.endDate
        );

        if (endDate > clock.today) {
            return 0;
        }

        const eventType =
            endDate === clock.today
                ? "RETURN_DUE"
                : "RETURN_OVERDUE";

        const result =
            await tx.notificationOutbox.createMany({
                data: {
                    bookingId: booking.id,
                    recipientId: booking.borrowerId,
                    eventType,

                    availableAt: clock.now,
                    createdAt: clock.now,
                    updatedAt: clock.now,
                },

                skipDuplicates: true,
            });

        return result.count;
    });
}

// ====================
// Return reminder job
// ====================

export async function runReturnReminderJob(
    signal?: AbortSignal,
): Promise<number> {
    const candidates = await findReturnReminderCandidates(
        prisma
    );

    let reminderCount = 0;

    for (const candidate of candidates) {
        if (signal?.aborted) {
            break;
        }

        try {
            reminderCount += await enqueueReturnReminder(
                candidate.bookingId,
                candidate.listingId
            );
        } catch {
            console.error(
                "[Worker] Return reminder creation failed"
            );
        }
    }

    return reminderCount;
}

// ====================
// Expired session cleanup
// ====================

export function cleanupExpiredSessions(
    limit = 100,
): Promise<number> {
    return prisma.$transaction(async tx => {
        await configureTransaction(tx);

        return tx.$executeRaw`
            WITH expired AS (
                SELECT id
                FROM auth_sessions

                WHERE expires_at <= statement_timestamp()

                ORDER BY expires_at, id

                LIMIT ${limit}::integer

                FOR UPDATE SKIP LOCKED
            )

            DELETE FROM auth_sessions AS session

            USING expired

            WHERE session.id = expired.id
                AND session.expires_at <= statement_timestamp()
        `;
    }, TRANSACTION_OPTIONS);
}