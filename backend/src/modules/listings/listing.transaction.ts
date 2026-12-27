import type { Prisma } from "../../generated/prisma/client.js";

import prisma from "../../db/prisma.js";

import {
    TRANSACTION_OPTIONS,
    configureTransaction,
} from "../../utils/transaction.js";

export interface ListingActionClock {
    now: Date;
    today: string;
}

export function runListingTransaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
    return prisma.$transaction(
        async (tx) => {
            await configureTransaction(tx);

            return operation(tx);
        },
        TRANSACTION_OPTIONS,
    );
}

export async function lockListing(
    tx: Prisma.TransactionClient,
    listingId: string,
): Promise<boolean> {
    const rows = await tx.$queryRaw<
        { id: string }[]
    >`
        SELECT id
        FROM listings
        WHERE id = ${listingId}::uuid
        FOR UPDATE
    `;

    return rows.length === 1;
}

export async function readDatabaseClock(
    tx: Prisma.TransactionClient,
): Promise<ListingActionClock> {
    const rows = await tx.$queryRaw<
        ListingActionClock[]
    >`
        SELECT
            action_time AS "now",
            (
                action_time AT TIME ZONE 'Asia/Kolkata'
            )::date::text AS "today"
        FROM (
            SELECT clock_timestamp() AS action_time
        ) AS current_clock
    `;

    const clock = rows[0];

    if (!clock) {
        throw new Error("Database clock unavailable");
    }

    return clock;
}

export function runListingRead<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
    return prisma.$transaction(
        async tx => {
            await configureTransaction(tx);

            return operation(tx);
        },
        {
            ...TRANSACTION_OPTIONS,
            isolationLevel: "RepeatableRead",
        }
    );
}