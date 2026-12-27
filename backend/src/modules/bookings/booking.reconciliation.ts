import { Prisma } from "../../generated/prisma/client.js";

import type {
    ListingActionClock,
} from "../listings/listing.transaction.js";

interface ReconciliationResult {
    expiredCount: number;
    releasedClaimCount: number;
    notificationCount: number;
}

type PendingRejection =
    | {
        reason: "LISTING_PAUSED" | "LISTING_ARCHIVED";
    }
    | {
        reason: "LENDER_BLOCKED" | "BOOKING_CONFLICT";
        startDate: string;
        endDate: string;
    };

/**
 * Caller must already hold the listing row lock.
 *
 * Reconciles expired PENDING requests and confirmed
 * rentals that have passed their no-show deadlines.
 */
export async function reconcileListingBookings(
    tx: Prisma.TransactionClient,
    listingId: string,
    ownerId: string,
    clock: ListingActionClock,
): Promise<ReconciliationResult> {
    const rows = await tx.$queryRaw<
        ReconciliationResult[]
    >`
        WITH expired AS (
            UPDATE bookings
            SET
                status = 'EXPIRED',

                closed_reason = CASE
                    WHEN status = 'PENDING'
                        THEN 'PENDING_EXPIRED'
                    ELSE 'NO_SHOW'
                END,

                closed_at = ${clock.now}::timestamptz,
                updated_at = ${clock.now}::timestamptz,

                borrower_contact_email = NULL,
                borrower_contact_phone = NULL,
                lender_contact_email = NULL,
                lender_contact_phone = NULL

            WHERE listing_id = ${listingId}::uuid

            AND (
                (
                    status = 'PENDING'
                    AND pending_expires_at
                        <= ${clock.now}::timestamptz
                )
                OR
                (
                    status = 'CONFIRMED'
                    AND end_date < ${clock.today}::date
                )
            )

            RETURNING
                id,
                borrower_id,
                closed_reason
        ),

        released AS (
            DELETE FROM calendar_claims AS claim
            USING expired

            WHERE claim.listing_id = ${listingId}::uuid
                AND claim.booking_id = expired.id
                AND claim.claim_type = 'RESERVATION'
                AND expired.closed_reason = 'NO_SHOW'

            RETURNING claim.booking_id
        ),

        notified AS (
            INSERT INTO notification_outbox (
                booking_id,
                recipient_id,
                event_type,
                available_at,
                created_at,
                updated_at
            )

            SELECT
                expired.id,
                expired.borrower_id,
                'BOOKING_EXPIRED',
                ${clock.now}::timestamptz,
                ${clock.now}::timestamptz,
                ${clock.now}::timestamptz
            FROM expired

            UNION ALL

            SELECT
                expired.id,
                ${ownerId}::uuid,
                'BOOKING_EXPIRED',
                ${clock.now}::timestamptz,
                ${clock.now}::timestamptz,
                ${clock.now}::timestamptz
            FROM expired
            WHERE expired.closed_reason = 'NO_SHOW'

            ON CONFLICT (
                booking_id,
                event_type,
                recipient_id
            )
            DO NOTHING

            RETURNING id
        )

        SELECT
            (
                SELECT COUNT(*)::int FROM expired
            ) AS "expiredCount",

            (
                SELECT COUNT(*)::int FROM released
            ) AS "releasedClaimCount",

            (
                SELECT COUNT(*)::int FROM notified
            ) AS "notificationCount"
    `;

    const result = rows[0];

    if (!result) {
        throw new Error("Booking reconciliation failed");
    }

    return result;
}


// Caller must hold the listing lock and reconcile expired bookings first.

export async function rejectListingPendingBookings(
    tx: Prisma.TransactionClient,
    listingId: string,
    now: Date,
    rejection: PendingRejection,
): Promise<number> {
    const overlap = "startDate" in rejection
        ? Prisma.sql`
            AND start_date <= ${rejection.endDate}::date
            AND end_date >= ${rejection.startDate}::date
        `
        : Prisma.empty;

    const rows = await tx.$queryRaw<{ count: number }[]>`
        WITH rejected AS (
            UPDATE bookings
            SET
                status = 'REJECTED',
                closed_reason = ${rejection.reason},
                closed_at = ${now}::timestamptz,
                updated_at = ${now}::timestamptz,

                borrower_contact_email = NULL,
                borrower_contact_phone = NULL,
                lender_contact_email = NULL,
                lender_contact_phone = NULL

            WHERE listing_id = ${listingId}::uuid
                AND status = 'PENDING'
                ${overlap}

            RETURNING id, borrower_id
        ),

        notified AS (
            INSERT INTO notification_outbox (
                booking_id,
                recipient_id,
                event_type,
                available_at,
                created_at,
                updated_at
            )
            SELECT
                id,
                borrower_id,
                'BOOKING_REJECTED',
                ${now}::timestamptz,
                ${now}::timestamptz,
                ${now}::timestamptz
            FROM rejected
            ON CONFLICT (booking_id, event_type, recipient_id)
            DO NOTHING
        )

        SELECT COUNT(*)::int AS count FROM rejected
    `;

    return rows[0]!.count;
}