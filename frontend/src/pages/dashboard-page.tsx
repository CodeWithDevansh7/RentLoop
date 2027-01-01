import { useEffect, useRef, useState } from "react";
import { GraduationCap } from "lucide-react";

import { AppHeader } from "@/components/app-header";
import { useAuth } from "@/features/auth/use-auth";
import { getBookings } from "@/features/bookings/bookings-api";
import type {
    BookingRoleFilter,
    BookingSummary,
} from "@/features/bookings/booking.types";
import { formatBookingApiError } from "@/features/bookings/booking-utils";
import { AttentionPanel } from "@/features/dashboard/components/attention-panel";
import { ListingPreview } from "@/features/dashboard/components/listing-preview";
import { NewUserDashboard } from "@/features/dashboard/components/new-user-dashboard";
import { RentalActivity } from "@/features/dashboard/components/rental-activity";
import { RentalHistoryPreview } from "@/features/dashboard/components/rental-history-preview";
import { RentalOverview } from "@/features/dashboard/components/rental-overview";
import { UpcomingExchanges } from "@/features/dashboard/components/upcoming-exchanges";
import { getDashboardSummary } from "@/features/dashboard/dashboard-api";
import type { DashboardSummaryData } from "@/features/dashboard/analytics-utils";
import {
    buildUpcomingExchanges,
    filterNonTerminalRentals,
    getFirstName,
    isNewUserFromSummary,
    type UpcomingExchangeItem,
} from "@/features/dashboard/dashboard-utils";
import { formatListingApiError } from "@/features/listings/listing-form-utils";
import { getMyListings } from "@/features/listings/listings-api";
import type { ListingSummary } from "@/features/listings/listing.types";

export default function DashboardPage() {
    const { state } = useAuth();
    const userId = state.status === "authenticated" ? state.user.id : null;

    // Authoritative dashboard summary (fetched independently of previews)
    const [summary, setSummary] = useState<DashboardSummaryData | null>(null);
    const [summaryLoading, setSummaryLoading] = useState(true);
    const [summaryError, setSummaryError] = useState("");
    const [summaryReload, setSummaryReload] = useState(0);

    // My Rentals (role-filtered preview)
    const [rentalRole, setRentalRole] = useState<BookingRoleFilter>("all");
    const [rentals, setRentals] = useState<BookingSummary[]>([]);
    const [rentalsLoading, setRentalsLoading] = useState(true);
    const [rentalsError, setRentalsError] = useState("");
    const [rentalsReload, setRentalsReload] = useState(0);
    const rentalsSeqRef = useRef(0);

    // My Listings (compact 3-card preview)
    const [listings, setListings] = useState<ListingSummary[]>([]);
    const [listingsLoading, setListingsLoading] = useState(true);
    const [listingsError, setListingsError] = useState("");
    const [listingsReload, setListingsReload] = useState(0);

    // Attention panel (bounded overdue + pending incoming previews)
    const [overdueBookings, setOverdueBookings] = useState<BookingSummary[]>([]);
    const [pendingIncoming, setPendingIncoming] = useState<BookingSummary[]>([]);

    // Upcoming exchanges (bounded confirmed + active previews)
    const [upcoming, setUpcoming] = useState<UpcomingExchangeItem[]>([]);
    const [upcomingLoading, setUpcomingLoading] = useState(true);
    const [upcomingError, setUpcomingError] = useState("");
    const [upcomingReload, setUpcomingReload] = useState(0);

    // Recent history (bounded terminal previews)
    const [history, setHistory] = useState<BookingSummary[]>([]);
    const [historyLoading, setHistoryLoading] = useState(true);
    const [historyError, setHistoryError] = useState("");
    const [historyReload, setHistoryReload] = useState(0);

    // Fetch authoritative dashboard summary independently of preview panels.
    useEffect(() => {
        if (!userId) {
            return;
        }

        const controller = new AbortController();
        setSummaryLoading(true);
        setSummaryError("");

        getDashboardSummary(controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) {
                    setSummary(result.data);
                }
            })
            .catch((error) => {
                if (!controller.signal.aborted) {
                    setSummary(null);
                    setSummaryError(
                        formatBookingApiError(
                            error,
                            "Unable to load rental overview."
                        )
                    );
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setSummaryLoading(false);
                }
            });

        return () => controller.abort();
    }, [userId, summaryReload]);

    // Fetch My Rentals preview when role tab changes.
    useEffect(() => {
        if (!userId) {
            return;
        }

        const controller = new AbortController();
        const currentSeq = ++rentalsSeqRef.current;

        setRentalsLoading(true);
        setRentalsError("");

        getBookings(
            { role: rentalRole, page: 1, limit: 4 },
            controller.signal
        )
            .then((result) => {
                if (
                    controller.signal.aborted ||
                    rentalsSeqRef.current !== currentSeq
                ) {
                    return;
                }
                setRentals(filterNonTerminalRentals(result.data));
            })
            .catch((error) => {
                if (
                    controller.signal.aborted ||
                    rentalsSeqRef.current !== currentSeq
                ) {
                    return;
                }
                setRentals([]);
                setRentalsError(
                    formatBookingApiError(error, "Unable to load rentals.")
                );
            })
            .finally(() => {
                if (
                    !controller.signal.aborted &&
                    rentalsSeqRef.current === currentSeq
                ) {
                    setRentalsLoading(false);
                }
            });

        return () => controller.abort();
    }, [userId, rentalRole, rentalsReload]);

    // Fetch My Listings preview (3 compact cards).
    useEffect(() => {
        if (!userId) {
            return;
        }

        const controller = new AbortController();
        setListingsLoading(true);
        setListingsError("");

        getMyListings({ page: 1, limit: 3 }, controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) {
                    setListings(result.data);
                }
            })
            .catch((error) => {
                if (!controller.signal.aborted) {
                    setListings([]);
                    setListingsError(
                        formatListingApiError(error, "Unable to load listings.")
                    );
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setListingsLoading(false);
                }
            });

        return () => controller.abort();
    }, [userId, listingsReload]);

    // Fetch Attention panel previews (overdue rentals + pending incoming).
    useEffect(() => {
        if (!userId) {
            return;
        }

        const controller = new AbortController();

        Promise.allSettled([
            getBookings({ overdue: true, page: 1, limit: 3 }, controller.signal),
            getBookings(
                { role: "lender", status: "PENDING", page: 1, limit: 3 },
                controller.signal
            ),
        ]).then(([overdueRes, incomingRes]) => {
            if (controller.signal.aborted) {
                return;
            }

            setOverdueBookings(
                overdueRes.status === "fulfilled" ? overdueRes.value.data : []
            );
            setPendingIncoming(
                incomingRes.status === "fulfilled" ? incomingRes.value.data : []
            );
        });

        return () => controller.abort();
    }, [userId]);

    // Fetch Upcoming Exchanges (bounded confirmed + active previews).
    useEffect(() => {
        if (!userId) {
            return;
        }

        const controller = new AbortController();
        setUpcomingLoading(true);
        setUpcomingError("");

        Promise.all([
            getBookings({ status: "CONFIRMED", page: 1, limit: 4 }, controller.signal),
            getBookings({ status: "ACTIVE", page: 1, limit: 4 }, controller.signal),
        ])
            .then(([confirmedRes, activeRes]) => {
                if (controller.signal.aborted) {
                    return;
                }

                setUpcoming(
                    buildUpcomingExchanges(
                        [...confirmedRes.data, ...activeRes.data],
                        4
                    )
                );
            })
            .catch((error) => {
                if (!controller.signal.aborted) {
                    setUpcoming([]);
                    setUpcomingError(
                        formatBookingApiError(
                            error,
                            "Unable to load upcoming exchanges."
                        )
                    );
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setUpcomingLoading(false);
                }
            });

        return () => controller.abort();
    }, [userId, upcomingReload]);

    // Fetch Recent History (3 recent terminal bookings).
    useEffect(() => {
        if (!userId) {
            return;
        }

        const controller = new AbortController();
        setHistoryLoading(true);
        setHistoryError("");

        getBookings({ history: true, page: 1, limit: 3 }, controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) {
                    setHistory(result.data);
                }
            })
            .catch((error) => {
                if (!controller.signal.aborted) {
                    setHistory([]);
                    setHistoryError(
                        formatBookingApiError(error, "Unable to load history.")
                    );
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setHistoryLoading(false);
                }
            });

        return () => controller.abort();
    }, [userId, historyReload]);

    if (state.status !== "authenticated") {
        return null;
    }

    const { user } = state;

    const showNewUserDashboard = isNewUserFromSummary(summary);

    return (
        <div className="min-h-screen bg-background">
            <AppHeader />

            <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
                {/* A. Compact welcome section */}
                <section className="space-y-1">
                    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                        Welcome back, {getFirstName(user.name)}.
                    </h1>
                    {user.college && (
                        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <GraduationCap
                                className="size-4 shrink-0"
                                aria-hidden="true"
                            />
                            <span className="break-words">{user.college.name}</span>
                        </p>
                    )}
                </section>

                {showNewUserDashboard ? (
                    <NewUserDashboard />
                ) : (
                    <>
                        {/* B. Authoritative summary analytics overview */}
                        <RentalOverview
                            summary={summary}
                            loading={summaryLoading}
                            error={summaryError}
                            onRetry={() => setSummaryReload((n) => n + 1)}
                        />

                        {/* C. Main two-column asymmetric layout (~62/38) on desktop, priority stack on mobile */}
                        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)] lg:items-start">
                            {/* Left column (desktop): 1. My Rentals, 2. My Listings */}
                            <div className="contents lg:flex lg:flex-col lg:gap-6">
                                <div className="order-2 lg:order-none">
                                    <RentalActivity
                                        role={rentalRole}
                                        onRoleChange={setRentalRole}
                                        bookings={rentals}
                                        loading={rentalsLoading}
                                        error={rentalsError}
                                        onRetry={() => setRentalsReload((n) => n + 1)}
                                    />
                                </div>

                                <div className="order-4 lg:order-none">
                                    <ListingPreview
                                        listings={listings}
                                        loading={listingsLoading}
                                        error={listingsError}
                                        onRetry={() => setListingsReload((n) => n + 1)}
                                    />
                                </div>
                            </div>

                            {/* Right column (desktop): 1. Attention, 2. Upcoming exchanges, 3. Recent history */}
                            <div className="contents lg:flex lg:flex-col lg:gap-6">
                                <div className="order-1 lg:order-none empty:hidden">
                                    <AttentionPanel
                                        overdueBookings={overdueBookings}
                                        pendingIncoming={pendingIncoming}
                                    />
                                </div>

                                <div className="order-3 lg:order-none">
                                    <UpcomingExchanges
                                        items={upcoming}
                                        loading={upcomingLoading}
                                        error={upcomingError}
                                        onRetry={() => setUpcomingReload((n) => n + 1)}
                                    />
                                </div>

                                <div className="order-5 lg:order-none">
                                    <RentalHistoryPreview
                                        bookings={history}
                                        loading={historyLoading}
                                        error={historyError}
                                        onRetry={() => setHistoryReload((n) => n + 1)}
                                    />
                                </div>
                            </div>
                        </div>
                    </>
                )}
            </main>
        </div>
    );
}
