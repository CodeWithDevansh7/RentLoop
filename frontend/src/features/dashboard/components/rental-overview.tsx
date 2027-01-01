import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
    buildDonutConicGradient,
    computeBookingStatusDistribution,
    computeListingStatusDistribution,
    formatDistributionPercent,
    getActivityIndicators,
    type BookingAnalyticsRole,
    type DashboardSummaryData,
} from "../analytics-utils";

export type { DashboardSummaryData } from "../analytics-utils";

const ANALYTICS_ROLE_OPTIONS: { value: BookingAnalyticsRole; label: string }[] = [
    { value: "all", label: "All" },
    { value: "borrower", label: "Borrowing" },
    { value: "lender", label: "Lending" },
];

interface RentalOverviewProps {
    summary: DashboardSummaryData | null;
    loading?: boolean;
    error?: string;
    onRetry?: () => void;
    defaultRole?: BookingAnalyticsRole;
}

/**
 * Dashboard analytics region featuring:
 * - Compact CSS conic-gradient donut chart for the 7 booking statuses
 *   with an All / Borrowing / Lending filter.
 * - Listing status distribution bars (Published, Paused, Archived) and
 *   concise current activity indicators.
 *
 * Shows localized loading/error states when authoritative summary data is
 * being fetched or failed to load.
 */
export function RentalOverview({
    summary,
    loading = false,
    error = "",
    onRetry,
    defaultRole = "all",
}: RentalOverviewProps) {
    const [role, setRole] = useState<BookingAnalyticsRole>(defaultRole);

    if (loading && !summary) {
        return (
            <section
                aria-label="Rental analytics overview"
                role="status"
                className="rounded-xl border bg-card px-4 py-6 text-center text-sm text-muted-foreground sm:px-5"
            >
                Loading overview...
            </section>
        );
    }

    if (error && !summary) {
        return (
            <section
                aria-label="Rental analytics overview"
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-5 text-sm text-destructive sm:px-5"
            >
                <span>{error}</span>
                {onRetry && (
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onRetry}
                    >
                        Retry
                    </Button>
                )}
            </section>
        );
    }

    if (!summary) {
        return null;
    }

    const allBookingsDist = computeBookingStatusDistribution(summary, "all");
    const bookingDist =
        role === "all"
            ? allBookingsDist
            : computeBookingStatusDistribution(summary, role);
    const listingDist = computeListingStatusDistribution(summary.listingCounts);

    // Avoid rendering meaningless zero-value charts if the user has no data at all.
    if (allBookingsDist.total === 0 && listingDist.total === 0) {
        return null;
    }

    const activity = getActivityIndicators(summary);
    const donutBackground = buildDonutConicGradient(
        bookingDist.segments,
        bookingDist.total
    );

    const activityItems = [
        { label: "Currently borrowing", value: activity.currentlyBorrowing },
        { label: "Currently lending", value: activity.currentlyLending },
        { label: "Incoming pending", value: activity.pendingIncoming },
    ];

    return (
        <section
            aria-label="Rental analytics overview"
            className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
        >
            {/* Booking overview: donut chart + accessible legend */}
            <div className="flex flex-col gap-5 rounded-xl border bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                        <h2 className="text-sm font-semibold tracking-tight text-foreground">
                            Booking overview
                        </h2>
                        <p className="text-xs text-muted-foreground">
                            Distribution across booking statuses
                            {bookingDist.overdue > 0
                                ? ` · ${bookingDist.overdue} active overdue`
                                : ""}
                        </p>
                    </div>

                    <div
                        role="group"
                        aria-label="Filter booking overview by role"
                        className="inline-flex rounded-lg border bg-muted/40 p-0.5"
                    >
                        {ANALYTICS_ROLE_OPTIONS.map((option) => {
                            const active = role === option.value;
                            return (
                                <button
                                    key={option.value}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setRole(option.value)}
                                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                                        active
                                            ? "bg-card text-foreground shadow-xs"
                                            : "text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    {option.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {bookingDist.total === 0 ? (
                    <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
                        {role === "borrower"
                            ? "No borrowing activity yet."
                            : role === "lender"
                                ? "No lending activity yet."
                                : "No booking activity yet."}
                    </div>
                ) : (
                    <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
                        {/* Lightweight CSS donut chart */}
                        <div
                            role="img"
                            aria-label={`Total bookings: ${bookingDist.total}`}
                            className="relative grid size-36 shrink-0 place-items-center rounded-full"
                            style={{ background: donutBackground }}
                        >
                            <div className="flex size-24 flex-col items-center justify-center rounded-full bg-card text-center shadow-inner">
                                <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                                    {bookingDist.total}
                                </span>
                                <span className="text-[11px] font-medium text-muted-foreground">
                                    {bookingDist.total === 1
                                        ? "Booking"
                                        : "Bookings"}
                                </span>
                            </div>
                        </div>

                        {/* Accessible legend */}
                        <ul className="grid w-full grid-cols-1 gap-x-5 gap-y-2 sm:grid-cols-2">
                            {bookingDist.segments.map((segment) => (
                                <li
                                    key={segment.status}
                                    className="flex items-center justify-between gap-2 text-xs"
                                >
                                    <span className="flex min-w-0 items-center gap-2 text-foreground">
                                        <span
                                            aria-hidden="true"
                                            className="size-2.5 shrink-0 rounded-full"
                                            style={{
                                                backgroundColor: segment.colorVar,
                                            }}
                                        />
                                        <span className="truncate">
                                            {segment.label}
                                        </span>
                                    </span>
                                    <span className="shrink-0 tabular-nums text-muted-foreground">
                                        <strong className="font-semibold text-foreground">
                                            {segment.count}
                                        </strong>{" "}
                                        ({formatDistributionPercent(segment.percentage)})
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>

            {/* Listing overview: horizontal distribution bars + current activity */}
            <div className="flex flex-col justify-between gap-5 rounded-xl border bg-card p-4 sm:p-5">
                <div className="space-y-4">
                    <div className="flex items-baseline justify-between gap-2">
                        <h2 className="text-sm font-semibold tracking-tight text-foreground">
                            Listing overview
                        </h2>
                        <span className="text-xs text-muted-foreground tabular-nums">
                            <strong className="font-semibold text-foreground">
                                {listingDist.total}
                            </strong>{" "}
                            {listingDist.total === 1 ? "listing" : "listings"}
                        </span>
                    </div>

                    {listingDist.total === 0 ? (
                        <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
                            No listings published yet.
                        </div>
                    ) : (
                        <ul className="space-y-3">
                            {listingDist.segments.map((segment) => (
                                <li key={segment.status} className="space-y-1.5">
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                        <span className="flex items-center gap-2 font-medium text-foreground">
                                            <span
                                                aria-hidden="true"
                                                className="size-2 rounded-full"
                                                style={{
                                                    backgroundColor:
                                                        segment.colorVar,
                                                }}
                                            />
                                            {segment.label}
                                        </span>
                                        <span className="tabular-nums text-muted-foreground">
                                            <strong className="font-semibold text-foreground">
                                                {segment.count}
                                            </strong>{" "}
                                            ({formatDistributionPercent(segment.percentage)})
                                        </span>
                                    </div>
                                    <div
                                        aria-hidden="true"
                                        className="h-2 w-full overflow-hidden rounded-full bg-muted"
                                    >
                                        <div
                                            className="h-full rounded-full transition-all duration-300"
                                            style={{
                                                width: `${segment.percentage}%`,
                                                backgroundColor: segment.colorVar,
                                            }}
                                        />
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                {/* Concise current activity indicators */}
                <dl className="grid grid-cols-3 gap-3 border-t pt-4">
                    {activityItems.map((item) => (
                        <div key={item.label} className="min-w-0 space-y-0.5">
                            <dt className="text-[11px] leading-tight text-muted-foreground">
                                {item.label}
                            </dt>
                            <dd className="text-lg font-semibold tracking-tight tabular-nums text-foreground">
                                {item.value}
                            </dd>
                        </div>
                    ))}
                </dl>
            </div>
        </section>
    );
}
