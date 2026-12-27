import { ApiError, SessionEndedError } from "../auth/auth-client";
import type { AvailabilityCalendarDay } from "../listings/listing.types";
import {
    inclusiveDays,
    isValidIsoDate,
} from "../listings/listing-utils";
import type {
    ContactMethod,
    CreateBookingInput,
} from "./booking.types";

export const GLOBAL_MAX_RENTAL_DAYS = 30;

const MONEY_PATTERN = /^\d{1,8}\.\d{2}$/;

/**
 * Parses a strict Money decimal string (e.g. "50.50") into integer paise using BigInt.
 */
export function toPaise(amount: string): bigint | null {
    if (!MONEY_PATTERN.test(amount)) {
        return null;
    }

    return BigInt(amount.replace(".", ""));
}

/**
 * Formats integer paise (BigInt) back into a two-decimal Money string (e.g. "151.50").
 */
export function formatPaise(paise: bigint): string {
    const whole = paise / 100n;
    const fraction = (paise % 100n).toString().padStart(2, "0");

    return `${whole.toString()}.${fraction}`;
}

/**
 * Exact rental total preview computed using integer paise to avoid floating-point errors.
 */
export function estimateBookingTotal(
    dailyPrice: string,
    durationDays: number
): string | null {
    const unitPaise = toPaise(dailyPrice);

    if (
        unitPaise === null ||
        !Number.isInteger(durationDays) ||
        durationDays < 1 ||
        durationDays > GLOBAL_MAX_RENTAL_DAYS
    ) {
        return null;
    }

    return formatPaise(unitPaise * BigInt(durationDays));
}

export function getEffectiveMaxRentalDays(listingMaxRentalDays: number): number {
    return Math.min(listingMaxRentalDays, GLOBAL_MAX_RENTAL_DAYS);
}

/**
 * Validates booking dates against IST calendar rules without local-timezone conversion.
 */
export function validateBookingDateRange(
    startDate: string,
    endDate: string,
    today: string,
    listingMaxRentalDays: number
): string | null {
    if (!startDate || !endDate) {
        return "Both start date and end date are required.";
    }

    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
        return "Please enter valid YYYY-MM-DD calendar dates.";
    }

    if (!isValidIsoDate(today)) {
        return "Unable to determine the current IST date.";
    }

    if (startDate < today) {
        return `Start date cannot be earlier than today (${today}).`;
    }

    if (endDate < startDate) {
        return "End date cannot precede start date.";
    }

    const duration = inclusiveDays(startDate, endDate);
    const maxAllowed = getEffectiveMaxRentalDays(listingMaxRentalDays);

    if (duration < 1 || duration > maxAllowed) {
        return `Rental duration must be between 1 and ${maxAllowed} inclusive ${maxAllowed === 1 ? "day" : "days"}.`;
    }

    return null;
}

export function validateContactMethods(
    contactMethods: ContactMethod[],
    hasPhone: boolean
): string | null {
    if (contactMethods.length === 0) {
        return "Select at least one contact method to share upon approval.";
    }

    if (new Set(contactMethods).size !== contactMethods.length) {
        return "Contact methods must be unique.";
    }

    if (contactMethods.includes("PHONE") && !hasPhone) {
        return "Phone number is not available on your profile.";
    }

    return null;
}

/**
 * Builds the strict POST /api/v1/bookings payload without client prices or raw contact values.
 */
export function buildCreateBookingPayload(
    listingId: string,
    startDate: string,
    endDate: string,
    contactMethods: ContactMethod[]
): CreateBookingInput {
    return {
        listingId,
        startDate,
        endDate,
        contactMethods: [...contactMethods],
    };
}

/**
 * Returns any dates within [startDate, endDate] that are missing or not AVAILABLE.
 */
export function getUnavailableDates(
    days: AvailabilityCalendarDay[],
    startDate: string,
    endDate: string
): string[] {
    const stateByDate = new Map(days.map((day) => [day.date, day.state]));
    const unavailable: string[] = [];

    const current = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T00:00:00.000Z`);

    while (current <= end) {
        const date = current.toISOString().slice(0, 10);
        if (stateByDate.get(date) !== "AVAILABLE") {
            unavailable.push(date);
        }
        current.setUTCDate(current.getUTCDate() + 1);
    }

    return unavailable;
}

export function isAmbiguousBookingError(error: unknown): boolean {
    if (error instanceof SessionEndedError) {
        return false;
    }

    if (!(error instanceof ApiError)) {
        return true;
    }

    return error.status >= 500;
}

export function formatBookingApiError(
    error: unknown,
    fallback: string
): string {
    if (error instanceof SessionEndedError) {
        return "Your session has ended. Please sign in again.";
    }

    if (!(error instanceof ApiError)) {
        return "The booking request result could not be confirmed. Check your outgoing bookings before retrying.";
    }

    switch (error.code) {
        case "VALIDATION_ERROR":
            return error.message || "Please check your booking details and try again.";
        case "FORBIDDEN":
            return error.message || "You cannot request a booking for this listing.";
        case "ONBOARDING_REQUIRED":
            return "Please complete onboarding before requesting a booking.";
        case "BOOKING_CONFLICT":
            return error.message || "Some requested dates are no longer available. Availability has been refreshed.";
        case "DUPLICATE_PENDING_REQUEST":
            return error.message || "You already have a pending request overlapping these dates.";
        case "LISTING_UNAVAILABLE":
            return error.message || "This listing is no longer available for booking.";
        case "CONTACT_UNAVAILABLE":
            return error.message || "A selected contact method is no longer available on your profile.";
        case "RATE_LIMITED":
            return error.message || "Too many booking requests. Please wait and try again.";
        case "TEMPORARILY_UNAVAILABLE":
            return error.message || "Service is temporarily unavailable. Check your outgoing bookings before retrying.";
        default:
            return error.message || fallback;
    }
}
