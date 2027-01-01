import type { BookingStatus } from "../bookings/booking.types";
import { formatBookingStatus } from "../bookings/booking-utils";
import type { ListingStatus } from "../listings/listing.types";
import { formatStatus } from "../listings/listing-utils";

export type BookingAnalyticsRole = "all" | "borrower" | "lender";

/**
 * Authoritative booking counts for a single role direction.
 * Aligned with backend `BookingCounts` DTO.
 *
 * NOTE: `overdue` is a subset of `active` and `history` is an aggregate
 * terminal count — neither may be added to the booking status total or
 * rendered as an extra donut segment.
 */
export interface DashboardBookingStatusCounts {
    pending: number;
    confirmed: number;
    active: number;
    overdue: number;
    completed: number;
    cancelled: number;
    rejected: number;
    expired: number;
    history: number;
}

export interface DashboardListingCounts {
    published: number;
    paused: number;
    archived: number;
}

export interface DashboardSummaryData {
    incoming: DashboardBookingStatusCounts;
    outgoing: DashboardBookingStatusCounts;
    listingCounts: DashboardListingCounts;
    asOf: string;
}

export interface DistributionSegment<TStatus extends string> {
    status: TStatus;
    label: string;
    count: number;
    /** Percentage in [0, 100], rounded to 1 decimal place. */
    percentage: number;
    colorVar: string;
}

export interface BookingStatusDistribution {
    total: number;
    overdue: number;
    segments: DistributionSegment<BookingStatus>[];
}

export interface ListingStatusDistribution {
    total: number;
    segments: DistributionSegment<ListingStatus>[];
}

export interface ActivityIndicators {
    currentlyBorrowing: number;
    currentlyLending: number;
    pendingIncoming: number;
}

export const BOOKING_STATUS_ORDER: readonly BookingStatus[] = [
    "PENDING",
    "CONFIRMED",
    "ACTIVE",
    "COMPLETED",
    "CANCELLED",
    "REJECTED",
    "EXPIRED",
] as const;

export const BOOKING_STATUS_COLOR_VAR: Record<BookingStatus, string> = {
    PENDING: "var(--status-pending)",
    CONFIRMED: "var(--status-confirmed)",
    ACTIVE: "var(--status-active)",
    COMPLETED: "var(--status-completed)",
    CANCELLED: "var(--status-cancelled)",
    REJECTED: "var(--status-rejected)",
    EXPIRED: "var(--status-expired)",
};

export const LISTING_STATUS_ORDER: readonly ListingStatus[] = [
    "PUBLISHED",
    "PAUSED",
    "ARCHIVED",
] as const;

export const LISTING_STATUS_COLOR_VAR: Record<ListingStatus, string> = {
    PUBLISHED: "var(--status-published)",
    PAUSED: "var(--status-paused)",
    ARCHIVED: "var(--status-archived)",
};

const BOOKING_STATUS_FIELD: Record<
    BookingStatus,
    keyof Omit<DashboardBookingStatusCounts, "overdue" | "history">
> = {
    PENDING: "pending",
    CONFIRMED: "confirmed",
    ACTIVE: "active",
    COMPLETED: "completed",
    CANCELLED: "cancelled",
    REJECTED: "rejected",
    EXPIRED: "expired",
};

const LISTING_STATUS_FIELD: Record<ListingStatus, keyof DashboardListingCounts> =
    {
        PUBLISHED: "published",
        PAUSED: "paused",
        ARCHIVED: "archived",
    };

function safeNonNegativeCount(value: number): number {
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function toPercentage(count: number, total: number): number {
    if (total <= 0 || count <= 0) {
        return 0;
    }

    return Math.round((count / total) * 1000) / 10;
}

export function formatDistributionPercent(percentage: number): string {
    return Number.isInteger(percentage)
        ? `${percentage}%`
        : `${percentage.toFixed(1)}%`;
}

export function resolveBookingCountsForRole(
    summary: DashboardSummaryData,
    role: BookingAnalyticsRole
): DashboardBookingStatusCounts {
    if (role === "borrower") {
        return summary.outgoing;
    }

    if (role === "lender") {
        return summary.incoming;
    }

    return {
        pending:
            safeNonNegativeCount(summary.outgoing.pending) +
            safeNonNegativeCount(summary.incoming.pending),
        confirmed:
            safeNonNegativeCount(summary.outgoing.confirmed) +
            safeNonNegativeCount(summary.incoming.confirmed),
        active:
            safeNonNegativeCount(summary.outgoing.active) +
            safeNonNegativeCount(summary.incoming.active),
        overdue:
            safeNonNegativeCount(summary.outgoing.overdue) +
            safeNonNegativeCount(summary.incoming.overdue),
        completed:
            safeNonNegativeCount(summary.outgoing.completed) +
            safeNonNegativeCount(summary.incoming.completed),
        cancelled:
            safeNonNegativeCount(summary.outgoing.cancelled) +
            safeNonNegativeCount(summary.incoming.cancelled),
        rejected:
            safeNonNegativeCount(summary.outgoing.rejected) +
            safeNonNegativeCount(summary.incoming.rejected),
        expired:
            safeNonNegativeCount(summary.outgoing.expired) +
            safeNonNegativeCount(summary.incoming.expired),
        history:
            safeNonNegativeCount(summary.outgoing.history) +
            safeNonNegativeCount(summary.incoming.history),
    };
}

/**
 * Computes booking status counts, total, and percentages.
 * Overdue is reported separately as a subset of Active and is NOT added to total.
 */
export function computeBookingStatusDistribution(
    summary: DashboardSummaryData,
    role: BookingAnalyticsRole
): BookingStatusDistribution {
    const counts = resolveBookingCountsForRole(summary, role);
    const total = BOOKING_STATUS_ORDER.reduce(
        (sum, status) => sum + safeNonNegativeCount(counts[BOOKING_STATUS_FIELD[status]]),
        0
    );

    const segments: DistributionSegment<BookingStatus>[] =
        BOOKING_STATUS_ORDER.map((status) => {
            const count = safeNonNegativeCount(
                counts[BOOKING_STATUS_FIELD[status]]
            );
            return {
                status,
                label: formatBookingStatus(status),
                count,
                percentage: toPercentage(count, total),
                colorVar: BOOKING_STATUS_COLOR_VAR[status],
            };
        });

    return {
        total,
        overdue: safeNonNegativeCount(counts.overdue),
        segments,
    };
}

export function computeListingStatusDistribution(
    listingCounts: DashboardListingCounts
): ListingStatusDistribution {
    const total = LISTING_STATUS_ORDER.reduce(
        (sum, status) =>
            sum + safeNonNegativeCount(listingCounts[LISTING_STATUS_FIELD[status]]),
        0
    );

    const segments: DistributionSegment<ListingStatus>[] =
        LISTING_STATUS_ORDER.map((status) => {
            const count = safeNonNegativeCount(
                listingCounts[LISTING_STATUS_FIELD[status]]
            );
            return {
                status,
                label: formatStatus(status),
                count,
                percentage: toPercentage(count, total),
                colorVar: LISTING_STATUS_COLOR_VAR[status],
            };
        });

    return { total, segments };
}

export function getActivityIndicators(
    summary: DashboardSummaryData
): ActivityIndicators {
    return {
        currentlyBorrowing: safeNonNegativeCount(summary.outgoing.active),
        currentlyLending: safeNonNegativeCount(summary.incoming.active),
        pendingIncoming: safeNonNegativeCount(summary.incoming.pending),
    };
}

/**
 * Builds a CSS `conic-gradient(...)` value for a lightweight donut chart.
 * Returns a neutral muted ring when total is 0.
 */
export function buildDonutConicGradient<TStatus extends string>(
    segments: DistributionSegment<TStatus>[],
    total: number
): string {
    if (total <= 0) {
        return "conic-gradient(var(--muted) 0deg 360deg)";
    }

    const stops: string[] = [];
    let currentDeg = 0;

    for (const segment of segments) {
        if (segment.count <= 0) {
            continue;
        }
        const sliceDeg = (segment.count / total) * 360;
        const nextDeg = Math.min(360, currentDeg + sliceDeg);
        stops.push(
            `${segment.colorVar} ${currentDeg.toFixed(2)}deg ${nextDeg.toFixed(2)}deg`
        );
        currentDeg = nextDeg;
    }

    if (stops.length === 0) {
        return "conic-gradient(var(--muted) 0deg 360deg)";
    }

    return `conic-gradient(${stops.join(", ")})`;
}
