import {
    runListingRead,
    readDatabaseClock,
} from "../listings/listing.transaction.js";

import {
    getListingCounts,
    getBookingCounts,
} from "./dashboard.repository.js";

import type {
    DashboardSummary,
} from "./dashboard.types.js";

export function getDashboard(
    userId: string,
): Promise<DashboardSummary> {
    return runListingRead(async (tx) => {
        const clock = await readDatabaseClock(tx);

        const listingCounts = await getListingCounts(
            tx,
            userId,
        );

        const { incoming, outgoing } =
            await getBookingCounts(tx, userId, clock);

        return {
            listingCounts,
            incoming,
            outgoing,
            asOf: clock.now.toISOString(),
        };
    });
}