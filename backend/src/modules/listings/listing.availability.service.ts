import { AppError } from "../../utils/app-error.js";

import {
    assertListingEditable,
    prepareLockedListing,
} from "./listing.service.js";

import {
    runListingRead,
    readDatabaseClock,
    runListingTransaction,
    success,
    failure,
    unwrap,
    type MutationOutcome,
} from "./listing.transaction.js";

import {
    findListingOwnership,
    findEffectiveCalendarClaims,
    getListingPhysicalAvailability,
    insertCalendarBlocks,
    deleteCalendarBlocks,
} from "./listing.repository.js";

import {
    listingStatusSchema,
} from "./listing.validators.js";

import {
    rejectListingPendingBookings,
} from "../bookings/booking.reconciliation.js";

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


type BlockMutationResult = {
    listingId: string;
    startDate: string;
    endDate: string;
} & (
    | {
        addedDays: number;
        rejectedPendingCount: number;
    }
    | {
        removedDays: number;
    }
);

export async function changeListingBlocks(
    userId: string,
    listingId: string,
    startDate: string,
    endDate: string,
    action: "block" | "unblock",
): Promise<BlockMutationResult> {
    await assertListingEditable(userId, listingId);

    const outcome = await runListingTransaction<
        MutationOutcome<BlockMutationResult>
    >(async tx => {
        const prepared = await prepareLockedListing(
            tx, userId, listingId
        );

        if (!prepared.ok) {
            return prepared;
        }

        const { clock, listing } = prepared.value;

        const horizon = new Date(
            `${clock.today}T00:00:00.000Z`
        );

        horizon.setUTCDate(horizon.getUTCDate() + 365);

        if (
            startDate <= clock.today ||
            endDate > horizon.toISOString().slice(0, 10)
        ) {
            return failure(
                new AppError(
                    400,
                    "VALIDATION_ERROR",
                    "Block dates must be between tomorrow and 365 days from today"
                )
            );
        }

        const range = {
            listingId: listing.id,
            startDate,
            endDate,
        };

        if (action === "unblock") {
            const removedDays = await deleteCalendarBlocks(
                tx, listingId, startDate, endDate
            );

            return success({ ...range, removedDays });
        }

        const claims = await findEffectiveCalendarClaims(
            tx, listingId, startDate, endDate, clock.today
        );

        if (claims.some(claim => claim.claimType === "RESERVATION")) {
            return failure(
                new AppError(
                    409,
                    "BOOKING_CONFLICT",
                    "Requested dates contain an existing reservation"
                )
            );
        }

        const addedDays = await insertCalendarBlocks(
            tx, listingId, startDate, endDate
        );

        const rejectedPendingCount =
            await rejectListingPendingBookings(
                tx,
                listingId,
                clock.now,
                {
                    reason: "LENDER_BLOCKED",
                    startDate,
                    endDate,
                }
            );

        return success({
            ...range,
            addedDays,
            rejectedPendingCount,
        });
    });

    return unwrap(outcome);
}