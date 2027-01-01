import type { Prisma } from "../../generated/prisma/client.js";

import type {
    ListingActionClock,
} from "../listings/listing.transaction.js";

import type {
    ListingCounts,
    BookingCounts,
} from "./dashboard.types.js";

type BookingCountStatus = Exclude<
    keyof BookingCounts,
    "overdue" | "history"
>;

interface BookingCountRow {
    role: "incoming" | "outgoing";
    status: BookingCountStatus;
    count: bigint;
    overdue: bigint;
}

function emptyBookingCounts(): BookingCounts {
    return {
        pending: 0,
        confirmed: 0,
        active: 0,
        overdue: 0,
        completed: 0,
        cancelled: 0,
        rejected: 0,
        expired: 0,
        history: 0,
    };
}

export async function getListingCounts(
    tx: Prisma.TransactionClient,
    userId: string,
): Promise<ListingCounts> {
    const rows = await tx.listing.groupBy({
        by: ["status"],
        where: {
            ownerId: userId,
        },
        _count: {
            _all: true,
        },
    });

    const counts: ListingCounts = {
        published: 0,
        paused: 0,
        archived: 0,
    };

    for (const row of rows) {
        switch (row.status) {
            case "PUBLISHED":
                counts.published = row._count._all;
                break;

            case "PAUSED":
                counts.paused = row._count._all;
                break;

            case "ARCHIVED":
                counts.archived = row._count._all;
                break;
        }
    }

    return counts;
}

export async function getBookingCounts(
    tx: Prisma.TransactionClient,
    userId: string,
    clock: ListingActionClock,
): Promise<{
    incoming: BookingCounts;
    outgoing: BookingCounts;
}> {
    const rows = await tx.$queryRaw<BookingCountRow[]>`
        WITH user_bookings AS (
            SELECT
                'incoming' AS role,
                b.status,
                b.pending_expires_at,
                b.end_date
            FROM bookings b
            JOIN listings l ON l.id = b.listing_id
            WHERE l.owner_id = ${userId}::uuid

            UNION ALL

            SELECT
                'outgoing' AS role,
                b.status,
                b.pending_expires_at,
                b.end_date
            FROM bookings b
            WHERE b.borrower_id = ${userId}::uuid
        ),
        effective_bookings AS (
            SELECT
                role,
                CASE
                    WHEN status = 'PENDING'
                        AND pending_expires_at <=
                            ${clock.now}::timestamptz
                        THEN 'EXPIRED'

                    WHEN status = 'CONFIRMED'
                        AND end_date < ${clock.today}::date
                        THEN 'EXPIRED'

                    ELSE status
                END AS status,
                end_date
            FROM user_bookings
        )
        SELECT
            role,
            LOWER(status) AS status,
            COUNT(*) AS count,
            COUNT(*) FILTER (
                WHERE status = 'ACTIVE'
                    AND end_date < ${clock.today}::date
            ) AS overdue
        FROM effective_bookings
        GROUP BY role, status
    `;

    const counts = {
        incoming: emptyBookingCounts(),
        outgoing: emptyBookingCounts(),
    };

    for (const row of rows) {
        counts[row.role][row.status] = Number(row.count);
        counts[row.role].overdue += Number(row.overdue);
    }

    for (const bookingCounts of Object.values(counts)) {
        bookingCounts.history =
            bookingCounts.completed +
            bookingCounts.cancelled +
            bookingCounts.rejected +
            bookingCounts.expired;
    }

    return counts;
}