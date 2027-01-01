import {
    runListingTransaction,
    runListingRead,
    readDatabaseClock,
} from "../listings/listing.transaction.js";

export interface NotificationClaim {
    id: string;
    claimId: string;
    attempts: number;
}

export interface NotificationUpdate {
    status:
        | "PENDING"
        | "SENT"
        | "FAILED"
        | "UNCERTAIN"
        | "SKIPPED";

    reason: string | null;
    retryDelaySeconds?: number;
}

// ====================
// Claim next notification
// ====================

export function claimNextNotification() {
    return runListingTransaction(async tx => {
        const rows = await tx.$queryRaw<
            NotificationClaim[]
        >`
            WITH candidate AS (
                SELECT id
                FROM notification_outbox

                WHERE status = 'PENDING'
                    AND attempts < 5
                    AND available_at <= statement_timestamp()

                ORDER BY available_at, id

                LIMIT 1
                FOR UPDATE SKIP LOCKED
            )
            UPDATE notification_outbox AS n

            SET
                status = 'CLAIMED',
                claim_id = gen_random_uuid(),
                lease_until =
                    statement_timestamp() + INTERVAL '2 minutes',
                attempts = n.attempts + 1,
                updated_at = statement_timestamp()

            FROM candidate

            WHERE n.id = candidate.id

            RETURNING
                n.id,
                n.claim_id AS "claimId",
                n.attempts
        `;

        return rows[0] ?? null;
    });
}

// ====================
// Read notification payload
// ====================

export function readClaimedNotification(
    claim: NotificationClaim,
) {
    return runListingRead(async tx => {
        const notification =
            await tx.notificationOutbox.findFirst({
                where: {
                    id: claim.id,
                    claimId: claim.claimId,
                    status: "CLAIMED",
                },

                select: {
                    id: true,
                    eventType: true,
                    recipientId: true,
                    leaseUntil: true,

                    recipient: {
                        select: {
                            email: true,
                        },
                    },

                    booking: {
                        select: {
                            id: true,
                            status: true,
                            endDate: true,
                            borrowerId: true,
                            approvedAt: true,
                            cancelledById: true,
                            closedReason: true,

                            listing: {
                                select: {
                                    ownerId: true,
                                },
                            },
                        },
                    },
                },
            });

        if (!notification) {
            return null;
        }

        const clock = await readDatabaseClock(tx);

        if (
            !notification.leaseUntil ||
            notification.leaseUntil <= clock.now
        ) {
            return null;
        }

        return {
            ...notification,
            clock,
        };
    });
}

// ====================
// Conditional finalization
// ====================

export function finalizeNotification(
    claim: NotificationClaim,
    update: NotificationUpdate,
) {
    return runListingTransaction(async tx => {
        const affected = await tx.$executeRaw`
            UPDATE notification_outbox

            SET
                status = ${update.status}::text,

                available_at = CASE
                    WHEN ${update.status}::text = 'PENDING'
                    THEN statement_timestamp() +
                        ${update.retryDelaySeconds ?? 0}::integer
                            * INTERVAL '1 second'

                    ELSE available_at
                END,

                sent_at = CASE
                    WHEN ${update.status}::text = 'SENT'
                    THEN statement_timestamp()
                    ELSE NULL
                END,

                claim_id = NULL,
                lease_until = NULL,

                last_error = ${update.reason}::text,

                updated_at = statement_timestamp()

            WHERE id = ${claim.id}::uuid
                AND status = 'CLAIMED'
                AND claim_id = ${claim.claimId}::uuid
                AND lease_until > clock_timestamp()
        `;

        return affected === 1;
    });
}

// ====================
// Expired claim reconciliation
// ====================

export function markExpiredClaimsUncertain(
    limit = 50,
) {
    return runListingTransaction(async tx => {
        return tx.$executeRaw`
            WITH expired AS (
                SELECT id
                FROM notification_outbox

                WHERE status = 'CLAIMED'
                    AND lease_until <= statement_timestamp()

                ORDER BY lease_until, id

                LIMIT ${limit}::integer

                FOR UPDATE SKIP LOCKED
            )
            UPDATE notification_outbox AS n

            SET
                status = 'UNCERTAIN',
                claim_id = NULL,
                lease_until = NULL,
                last_error = 'CLAIM_LEASE_EXPIRED',
                updated_at = statement_timestamp()

            FROM expired

            WHERE n.id = expired.id
        `;
    });
}