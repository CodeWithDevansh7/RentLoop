import { AppError } from "../../utils/app-error.js";

import {
    formatDateOnly,
    istMidnightAfter,
} from "../../utils/calendar-date.js";

import type {
    BookingStatus,
    BookingClosedReason,
    BookingRole,
    BookingAction,
    SharedContact,
} from "./booking.types.js";

import type {
    ListingActionClock,
} from "../listings/listing.transaction.js";

// ====================
// Pending deadline
// ====================

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

export function calculatePendingExpiry(
    now: Date,
    startDate: string,
): Date {
    return new Date(
        Math.min(
            now.getTime() + FORTY_EIGHT_HOURS_MS,
            istMidnightAfter(startDate).getTime()
        )
    );
}

// ====================
// Effective booking state
// ====================

interface BookingStateInput {
    status: BookingStatus;
    endDate: Date;
    pendingExpiresAt: Date;
    closedAt: Date | null;
    closedReason: BookingClosedReason | null;
}

export function getEffectiveBookingState(
    booking: BookingStateInput,
    clock: ListingActionClock,
) {
    const endDate = formatDateOnly(booking.endDate);
    const noShowExpiresAt = istMidnightAfter(endDate);

    let status = booking.status;
    let closedAt = booking.closedAt;
    let closedReason = booking.closedReason;

    if (
        status === "PENDING" &&
        clock.now >= booking.pendingExpiresAt
    ) {
        status = "EXPIRED";
        closedAt = booking.pendingExpiresAt;
        closedReason = "PENDING_EXPIRED";
    } else if (
        status === "CONFIRMED" &&
        clock.now >= noShowExpiresAt
    ) {
        status = "EXPIRED";
        closedAt = noShowExpiresAt;
        closedReason = "NO_SHOW";
    }

    return {
        status,
        closedAt,
        closedReason,
        noShowExpiresAt,

        overdue:
            status === "ACTIVE" &&
            endDate < clock.today,
    };
}

// ====================
// Participant authorization
// ====================

export function getBookingRole(
    userId: string,
    lenderId: string,
    borrowerId: string,
): BookingRole {
    if (userId === lenderId) {
        return "LENDER";
    }

    if (userId === borrowerId) {
        return "BORROWER";
    }

    throw new AppError(
        404,
        "NOT_FOUND",
        "Booking not found"
    );
}

// ====================
// Contact visibility
// ====================

interface BookingContactSnapshots {
    borrowerContactEmail: string | null;
    borrowerContactPhone: string | null;
    lenderContactEmail: string | null;
    lenderContactPhone: string | null;
}

export function getOtherPartyContact(
    booking: BookingContactSnapshots,
    role: BookingRole,
    status: BookingStatus,
): SharedContact | null {
    if (status !== "CONFIRMED" && status !== "ACTIVE") {
        return null;
    }

    if (role === "LENDER") {
        return {
            email: booking.borrowerContactEmail,
            phone: booking.borrowerContactPhone,
        };
    }

    return {
        email: booking.lenderContactEmail,
        phone: booking.lenderContactPhone,
    };
}

// ====================
// Phase 8 allowed actions
// ====================

export function getAllowedBookingActions(
    status: BookingStatus,
    role: BookingRole,
    approvalAvailable: boolean,
    handoverAvailable = false,
    reviewed = true,
): BookingAction[] {

    if (status === "PENDING") {
        if (role === "BORROWER") {
            return ["CANCEL"];
        }

        return approvalAvailable
            ? ["APPROVE", "REJECT"]
            : ["REJECT"];
    }

    if (status === "CONFIRMED") {
        if (!handoverAvailable) {
            return ["CANCEL"];
        }

        return role === "BORROWER"
            ? ["CANCEL", "GENERATE_HANDOVER"]
            : ["CANCEL", "VERIFY_HANDOVER"];
    }

    if (status === "ACTIVE") {
        return role === "LENDER"
            ? ["GENERATE_RETURN"]
            : ["VERIFY_RETURN"];
    }

    if (
        status === "COMPLETED" &&
        role === "BORROWER" &&
        !reviewed
    ) {
        return ["REVIEW"];
    }

    return [];
}