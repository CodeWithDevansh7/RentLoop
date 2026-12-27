import { AppError } from "../../utils/app-error.js";

import {
    runListingRead,
    readDatabaseClock,
} from "./listing.transaction.js";

import {
    findListingOwnership,
    findEffectiveCalendarClaims,
    getListingPhysicalAvailability,
} from "./listing.repository.js";

import {
    listingStatusSchema,
} from "./listing.validators.js";

type CalendarDayState =
    | "PAST"
    | "RESERVED"
    | "BLOCKED"
    | "PHYSICALLY_UNAVAILABLE"
    | "UNAVAILABLE"
    | "AVAILABLE";

export function getListingAvailability(
    listingId: string,
    startDate: string,
    endDate: string,
    viewerId?: string,
) {
    return runListingRead(async tx => {
        const listing = await findListingOwnership(tx, listingId);

        if (
            !listing ||
            (
                listing.status !== "PUBLISHED" &&
                listing.ownerId !== viewerId
            )
        ) {
            throw new AppError(
                404,
                "NOT_FOUND",
                "Listing not found"
            );
        }

        const { today } = await readDatabaseClock(tx);

        const claims = await findEffectiveCalendarClaims(
            tx, listingId, startDate, endDate, today
        );

        const physical = await getListingPhysicalAvailability(
            tx, listingId, today
        );

        const claimMap = new Map(
            claims.map(claim => [claim.date, claim.claimType])
        );

        const days: {
            date: string;
            state: CalendarDayState;
        }[] = [];

        const current = new Date(`${startDate}T00:00:00.000Z`);
        const end = new Date(`${endDate}T00:00:00.000Z`);

        while (current <= end) {
            const date = current.toISOString().slice(0, 10);
            const claim = claimMap.get(date);

            let state: CalendarDayState;

            if (date < today) {
                state = "PAST";
            } else if (claim === "RESERVATION") {
                state = "RESERVED";
            } else if (claim === "BLOCK") {
                state = "BLOCKED";
            } else if (
                date === today &&
                physical.physicallyUnavailableToday
            ) {
                state = "PHYSICALLY_UNAVAILABLE";
            } else {
                state = listing.status === "PUBLISHED"
                    ? "AVAILABLE"
                    : "UNAVAILABLE";
            }

            days.push({ date, state });

            current.setUTCDate(current.getUTCDate() + 1);
        }

        return {
            listingId: listing.id,
            startDate,
            endDate,
            today,
            timeZone: "Asia/Kolkata",
            listingStatus: listingStatusSchema.parse(listing.status),
            days,
            currentlyOverdue: physical.currentlyOverdue,
        };
    });
}