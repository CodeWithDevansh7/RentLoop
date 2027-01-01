import type { BookingSummary } from "../bookings/booking.types";
import { isTerminalBookingStatus } from "../bookings/booking-utils";
import { isValidIsoDate } from "../listings/listing-utils";
import {
    computeBookingStatusDistribution,
    computeListingStatusDistribution,
    type DashboardSummaryData,
} from "./analytics-utils";

const SHORT_MONTHS = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
];

export function getFirstName(fullName: string): string {
    const trimmed = fullName.trim();
    if (!trimmed) {
        return "there";
    }

    return trimmed.split(/\s+/)[0];
}

export function formatMonthDayBlock(isoDate: string): {
    month: string;
    day: string;
} {
    if (!isValidIsoDate(isoDate)) {
        return { month: "—", day: "—" };
    }

    const [, monthStr, dayStr] = isoDate.split("-");
    const monthIndex = Number(monthStr) - 1;

    return {
        month: SHORT_MONTHS[monthIndex] ?? "—",
        day: dayStr,
    };
}

export interface UpcomingExchangeItem {
    booking: BookingSummary;
    date: string;
    actionLabel: string;
}

export function getUpcomingExchangeInfo(
    booking: BookingSummary
): { date: string; actionLabel: string } | null {
    if (booking.status === "CONFIRMED") {
        return {
            date: booking.startDate,
            actionLabel:
                booking.myRole === "BORROWER"
                    ? "Pick up item"
                    : "Hand over item",
        };
    }

    if (booking.status === "ACTIVE") {
        return {
            date: booking.endDate,
            actionLabel:
                booking.myRole === "BORROWER"
                    ? "Return item"
                    : "Receive return",
        };
    }

    return null;
}

export function buildUpcomingExchanges(
    bookings: BookingSummary[],
    limit = 4
): UpcomingExchangeItem[] {
    const seen = new Set<string>();
    const items: UpcomingExchangeItem[] = [];

    for (const booking of bookings) {
        if (seen.has(booking.id)) {
            continue;
        }

        const info = getUpcomingExchangeInfo(booking);
        if (!info) {
            continue;
        }

        seen.add(booking.id);
        items.push({
            booking,
            date: info.date,
            actionLabel: info.actionLabel,
        });
    }

    items.sort((a, b) => a.date.localeCompare(b.date));

    return items.slice(0, limit);
}

/**
 * Prioritizes non-terminal bookings for the My Rentals preview so completed,
 * cancelled, rejected, and expired items already shown in Recent history
 * are not repeated.
 */
export function filterNonTerminalRentals(
    bookings: BookingSummary[]
): BookingSummary[] {
    return bookings.filter(
        (booking) => !isTerminalBookingStatus(booking.status)
    );
}

/**
 * Determines whether the user is genuinely new using authoritative summary counts.
 * Returns false while summary data is loading or unavailable (null).
 */
export function isNewUserFromSummary(
    summary: DashboardSummaryData | null
): boolean {
    if (!summary) {
        return false;
    }

    const listings = computeListingStatusDistribution(summary.listingCounts);
    const bookings = computeBookingStatusDistribution(summary, "all");

    return (
        listings.total === 0 &&
        bookings.total === 0 &&
        summary.incoming.history === 0 &&
        summary.outgoing.history === 0
    );
}
