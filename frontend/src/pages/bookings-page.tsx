import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { BookingCard } from "@/features/bookings/components/booking-card";
import { getBookings } from "@/features/bookings/bookings-api";
import {
    BOOKING_STATUSES,
    type BookingRoleFilter,
    type BookingStatus,
    type BookingSummary,
} from "@/features/bookings/booking.types";
import {
    BOOKINGS_DEFAULT_LIMIT,
    BOOKINGS_MAX_PAGE,
    formatBookingApiError,
    formatBookingStatus,
    isTerminalBookingStatus,
    parseBookingsQueryFromSearchParams,
} from "@/features/bookings/booking-utils";

const ROLE_TABS: { value: BookingRoleFilter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "lender", label: "Incoming" },
    { value: "borrower", label: "Outgoing" },
];

export default function BookingsPage() {
    const [searchParams, setSearchParams] = useSearchParams();

    const query = useMemo(
        () => parseBookingsQueryFromSearchParams(searchParams),
        [searchParams]
    );

    const [bookings, setBookings] = useState<BookingSummary[]>([]);
    const [meta, setMeta] = useState({
        page: 1,
        limit: BOOKINGS_DEFAULT_LIMIT,
        hasNext: false,
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reloadToken, setReloadToken] = useState(0);
    const requestSeq = useRef(0);

    useEffect(() => {
        const controller = new AbortController();
        const currentSeq = ++requestSeq.current;

        setLoading(true);
        setError("");

        getBookings(
            {
                role: query.role,
                status: query.status,
                overdue: query.overdue ? true : undefined,
                history: query.history ? true : undefined,
                page: query.page,
                limit: query.limit,
            },
            controller.signal
        )
            .then((result) => {
                if (controller.signal.aborted || requestSeq.current !== currentSeq) {
                    return;
                }

                setBookings(result.data);
                setMeta(
                    result.meta ?? {
                        page: query.page,
                        limit: query.limit,
                        hasNext: false,
                    }
                );
            })
            .catch((err) => {
                if (controller.signal.aborted || requestSeq.current !== currentSeq) {
                    return;
                }

                setBookings([]);
                setMeta({
                    page: query.page,
                    limit: query.limit,
                    hasNext: false,
                });
                setError(
                    formatBookingApiError(err, "Unable to load bookings.")
                );
            })
            .finally(() => {
                if (!controller.signal.aborted && requestSeq.current === currentSeq) {
                    setLoading(false);
                }
            });

        return () => controller.abort();
    }, [
        query.role,
        query.status,
        query.overdue,
        query.history,
        query.page,
        query.limit,
        reloadToken,
    ]);

    function updateSearch(
        next: Partial<{
            role: BookingRoleFilter;
            status: BookingStatus | undefined;
            overdue: boolean;
            history: boolean;
            page: number;
        }>,
        resetPage = true
    ) {
        const merged = {
            role: next.role ?? query.role,
            status: "status" in next ? next.status : query.status,
            overdue: next.overdue ?? query.overdue,
            history: next.history ?? query.history,
            page: resetPage ? 1 : (next.page ?? query.page),
            limit: query.limit,
        };

        // Keep filter combinations compatible with backend validator rules.
        if (merged.overdue && merged.history) {
            if (next.overdue) {
                merged.history = false;
            } else {
                merged.overdue = false;
            }
        }

        if (merged.overdue && merged.status && merged.status !== "ACTIVE") {
            merged.status = "ACTIVE";
        }

        if (
            merged.history &&
            merged.status &&
            !isTerminalBookingStatus(merged.status)
        ) {
            merged.status = undefined;
        }

        const params = new URLSearchParams();
        if (merged.role !== "all") params.set("role", merged.role);
        if (merged.status) params.set("status", merged.status);
        if (merged.overdue) params.set("overdue", "true");
        if (merged.history) params.set("history", "true");
        if (merged.limit !== BOOKINGS_DEFAULT_LIMIT) {
            params.set("limit", String(merged.limit));
        }
        params.set("page", String(merged.page));

        setSearchParams(params);
    }

    function handleClearFilters() {
        const params = new URLSearchParams();
        if (query.role !== "all") {
            params.set("role", query.role);
        }
        params.set("page", "1");
        setSearchParams(params);
    }

    const availableStatuses = BOOKING_STATUSES.filter((status) => {
        if (query.overdue) {
            return status === "ACTIVE";
        }
        if (query.history) {
            return isTerminalBookingStatus(status);
        }
        return true;
    });

    const hasActiveFilters =
        Boolean(query.status) || query.overdue || query.history;

    return (
        <div className="min-h-screen bg-background">
            <AppHeader />

            <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
                <div className="space-y-1">
                    <h1 className="text-2xl font-semibold tracking-tight">
                        Bookings
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Track incoming lending requests, outgoing rentals, overdue items, and history.
                    </p>
                </div>

                {/* Role tabs */}
                <div
                    role="tablist"
                    aria-label="Booking role filter"
                    className="flex flex-wrap items-center gap-2"
                >
                    {ROLE_TABS.map((tab) => {
                        const active = query.role === tab.value;
                        return (
                            <Button
                                key={tab.value}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                variant={active ? "default" : "outline"}
                                size="sm"
                                onClick={() => updateSearch({ role: tab.value })}
                            >
                                {tab.label}
                            </Button>
                        );
                    })}
                </div>

                {/* Server-side filters */}
                <section
                    aria-label="Booking filters"
                    className="flex flex-wrap items-end gap-4 rounded-lg border bg-card p-4"
                >
                    <div className="space-y-1.5">
                        <label
                            htmlFor="booking-status-filter"
                            className="block text-sm font-medium"
                        >
                            Status
                        </label>
                        <select
                            id="booking-status-filter"
                            value={query.status ?? ""}
                            onChange={(event) => {
                                const value = event.target.value;
                                updateSearch({
                                    status: value
                                        ? (value as BookingStatus)
                                        : undefined,
                                });
                            }}
                            className="h-9 min-w-40 rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
                        >
                            <option value="">All statuses</option>
                            {availableStatuses.map((status) => (
                                <option key={status} value={status}>
                                    {formatBookingStatus(status)}
                                </option>
                            ))}
                        </select>
                    </div>

                    <label className="flex h-9 items-center gap-2 text-sm">
                        <input
                            type="checkbox"
                            checked={query.overdue}
                            onChange={(event) => {
                                const checked = event.target.checked;
                                updateSearch({
                                    overdue: checked,
                                    history: checked ? false : query.history,
                                    status:
                                        checked &&
                                        query.status &&
                                        query.status !== "ACTIVE"
                                            ? "ACTIVE"
                                            : query.status,
                                });
                            }}
                        />
                        <span>Overdue only</span>
                    </label>

                    <label className="flex h-9 items-center gap-2 text-sm">
                        <input
                            type="checkbox"
                            checked={query.history}
                            onChange={(event) => {
                                const checked = event.target.checked;
                                updateSearch({
                                    history: checked,
                                    overdue: checked ? false : query.overdue,
                                    status:
                                        checked &&
                                        query.status &&
                                        !isTerminalBookingStatus(query.status)
                                            ? undefined
                                            : query.status,
                                });
                            }}
                        />
                        <span>History (terminal only)</span>
                    </label>

                    {hasActiveFilters && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleClearFilters}
                        >
                            Clear filters
                        </Button>
                    )}
                </section>

                {loading && (
                    <div
                        role="status"
                        className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground"
                    >
                        Loading bookings...
                    </div>
                )}

                {!loading && error && (
                    <div
                        role="alert"
                        className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-6 text-center text-sm text-destructive"
                    >
                        <p>{error}</p>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setReloadToken((token) => token + 1)}
                        >
                            Retry
                        </Button>
                    </div>
                )}

                {!loading && !error && bookings.length === 0 && (
                    <div className="space-y-3 rounded-lg border bg-card p-8 text-center">
                        <p className="text-sm text-muted-foreground">
                            No bookings matched your current filters.
                        </p>
                        {hasActiveFilters && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={handleClearFilters}
                            >
                                Clear filters
                            </Button>
                        )}
                    </div>
                )}

                {!loading && !error && bookings.length > 0 && (
                    <section aria-label="Booking results" className="space-y-6">
                        <div className="space-y-3">
                            {bookings.map((booking) => (
                                <BookingCard key={booking.id} booking={booking} />
                            ))}
                        </div>

                        <nav
                            aria-label="Pagination"
                            className="flex flex-wrap items-center justify-between gap-4 border-t pt-4 text-sm"
                        >
                            <span className="text-muted-foreground">
                                Page {meta.page} · Showing up to {meta.limit} per page
                            </span>

                            <div className="flex items-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={meta.page <= 1 || loading}
                                    onClick={() =>
                                        updateSearch(
                                            { page: meta.page - 1 },
                                            false
                                        )
                                    }
                                >
                                    Previous
                                </Button>

                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={
                                        !meta.hasNext ||
                                        loading ||
                                        meta.page >= BOOKINGS_MAX_PAGE
                                    }
                                    onClick={() =>
                                        updateSearch(
                                            { page: meta.page + 1 },
                                            false
                                        )
                                    }
                                >
                                    Next
                                </Button>
                            </div>
                        </nav>
                    </section>
                )}
            </main>
        </div>
    );
}
