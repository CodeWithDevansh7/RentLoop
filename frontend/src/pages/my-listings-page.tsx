import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { formatListingApiError } from "@/features/listings/listing-form-utils";
import {
    getMyListings,
    updateListingStatus,
} from "@/features/listings/listings-api";
import type {
    ListingStatus,
    ListingSummary,
} from "@/features/listings/listing.types";
import { formatInr, formatStatus } from "@/features/listings/listing-utils";

const PAGE_LIMIT = 20;

type StatusFilter = "ALL" | ListingStatus;

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
    { value: "ALL", label: "All" },
    { value: "PUBLISHED", label: "Published" },
    { value: "PAUSED", label: "Paused" },
    { value: "ARCHIVED", label: "Archived" },
];

const STATUS_BADGE_CLASS: Record<ListingStatus, string> = {
    PUBLISHED:
        "border-green-300 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-950/60 dark:text-green-200",
    PAUSED:
        "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
    ARCHIVED:
        "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300",
};

function parseStatusFilter(value: string | null): StatusFilter {
    if (value === "PUBLISHED" || value === "PAUSED" || value === "ARCHIVED") {
        return value;
    }

    return "ALL";
}

function parsePage(value: string | null): number {
    if (!value || !/^\d+$/.test(value)) {
        return 1;
    }

    const parsed = Number(value);
    return parsed >= 1 && parsed <= 1000 ? parsed : 1;
}

interface PendingTransition {
    listingId: string;
    title: string;
    targetStatus: "PAUSED" | "ARCHIVED";
}

export default function MyListingsPage() {
    const [searchParams, setSearchParams] = useSearchParams();

    const statusFilter = useMemo(
        () => parseStatusFilter(searchParams.get("status")),
        [searchParams]
    );

    const page = useMemo(
        () => parsePage(searchParams.get("page")),
        [searchParams]
    );

    const [listings, setListings] = useState<ListingSummary[]>([]);
    const [meta, setMeta] = useState({
        page: 1,
        limit: PAGE_LIMIT,
        hasNext: false,
    });
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [reloadToken, setReloadToken] = useState(0);
    const requestSeq = useRef(0);

    const [pendingTransition, setPendingTransition] =
        useState<PendingTransition | null>(null);
    const [mutatingId, setMutatingId] = useState<string | null>(null);
    const [actionError, setActionError] = useState("");
    const [actionSuccess, setActionSuccess] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        const currentSeq = ++requestSeq.current;

        setLoading(true);
        setLoadError("");

        getMyListings(
            {
                status: statusFilter === "ALL" ? undefined : statusFilter,
                page,
                limit: PAGE_LIMIT,
            },
            controller.signal
        )
            .then((result) => {
                if (controller.signal.aborted || requestSeq.current !== currentSeq) {
                    return;
                }

                setListings(result.data);
                setMeta(
                    result.meta ?? {
                        page,
                        limit: PAGE_LIMIT,
                        hasNext: false,
                    }
                );
            })
            .catch((error) => {
                if (controller.signal.aborted || requestSeq.current !== currentSeq) {
                    return;
                }

                setListings([]);
                setMeta({
                    page,
                    limit: PAGE_LIMIT,
                    hasNext: false,
                });
                setLoadError(
                    formatListingApiError(error, "Unable to load your listings.")
                );
            })
            .finally(() => {
                if (!controller.signal.aborted && requestSeq.current === currentSeq) {
                    setLoading(false);
                }
            });

        return () => controller.abort();
    }, [statusFilter, page, reloadToken]);

    function handleStatusFilterChange(next: StatusFilter) {
        setPendingTransition(null);
        setActionError("");
        setActionSuccess("");

        const params = new URLSearchParams();
        if (next !== "ALL") {
            params.set("status", next);
        }
        params.set("page", "1");
        setSearchParams(params);
    }

    function handlePageChange(nextPage: number) {
        setPendingTransition(null);

        const params = new URLSearchParams(searchParams);
        params.set("page", String(nextPage));
        setSearchParams(params);
    }

    async function executeTransition(
        listing: ListingSummary,
        targetStatus: ListingStatus
    ) {
        if (mutatingId !== null) {
            return;
        }

        setActionError("");
        setActionSuccess("");
        setMutatingId(listing.id);

        try {
            const result = await updateListingStatus(listing.id, targetStatus);
            const { rejectedPendingCount } = result.data;

            const parts = [
                `"${listing.title}" is now ${formatStatus(result.data.listing.status).toLowerCase()}.`,
            ];

            if (rejectedPendingCount > 0) {
                parts.push(
                    `Rejected ${rejectedPendingCount} pending booking ${rejectedPendingCount === 1 ? "request" : "requests"}.`
                );
            }

            setActionSuccess(parts.join(" "));
            setPendingTransition(null);
            setReloadToken((token) => token + 1);
        } catch (error) {
            setPendingTransition(null);
            setActionError(
                formatListingApiError(
                    error,
                    "Unable to update listing status."
                )
            );
        } finally {
            setMutatingId(null);
        }
    }

    return (
        <div className="min-h-screen bg-background">
            <AppHeader />

            <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                        <h1 className="text-2xl font-semibold tracking-tight">
                            My Listings
                        </h1>
                        <p className="text-sm text-muted-foreground">
                            Manage your published, paused, and archived listings.
                        </p>
                    </div>

                    <Link
                        to="/listings/new"
                        className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                    >
                        Create Listing
                    </Link>
                </div>

                {/* Status filter tabs */}
                <div
                    role="group"
                    aria-label="Filter listings by status"
                    className="flex flex-wrap items-center gap-2"
                >
                    {STATUS_FILTERS.map((filter) => {
                        const active = statusFilter === filter.value;
                        return (
                            <Button
                                key={filter.value}
                                type="button"
                                variant={active ? "default" : "outline"}
                                size="sm"
                                aria-pressed={active}
                                disabled={mutatingId !== null}
                                onClick={() => handleStatusFilterChange(filter.value)}
                            >
                                {filter.label}
                            </Button>
                        );
                    })}
                </div>

                {actionError && (
                    <div
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                    >
                        <span>{actionError}</span>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                setActionError("");
                                setReloadToken((token) => token + 1);
                            }}
                        >
                            Refresh
                        </Button>
                    </div>
                )}

                {actionSuccess && (
                    <p
                        role="status"
                        className="rounded-md border border-green-300 bg-green-50 px-4 py-2.5 text-sm text-green-900 dark:border-green-800 dark:bg-green-950/50 dark:text-green-200"
                    >
                        {actionSuccess}
                    </p>
                )}

                {loading && (
                    <div
                        role="status"
                        className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground"
                    >
                        Loading your listings...
                    </div>
                )}

                {!loading && loadError && (
                    <div
                        role="alert"
                        className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-6 text-center text-sm text-destructive"
                    >
                        <p>{loadError}</p>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setReloadToken((token) => token + 1)}
                        >
                            Retry
                        </Button>
                    </div>
                )}

                {!loading && !loadError && listings.length === 0 && (
                    <div className="space-y-3 rounded-lg border bg-card p-8 text-center">
                        <p className="text-sm text-muted-foreground">
                            {statusFilter === "ALL"
                                ? "You have not created any listings yet."
                                : `No ${formatStatus(statusFilter).toLowerCase()} listings found.`}
                        </p>
                        {statusFilter === "ALL" ? (
                            <Link
                                to="/listings/new"
                                className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                            >
                                Create your first listing
                            </Link>
                        ) : (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleStatusFilterChange("ALL")}
                            >
                                Show all listings
                            </Button>
                        )}
                    </div>
                )}

                {!loading && !loadError && listings.length > 0 && (
                    <section aria-label="Your listings" className="space-y-6">
                        <ul className="space-y-4">
                            {listings.map((listing) => {
                                const isBusy = mutatingId === listing.id;
                                const anyBusy = mutatingId !== null;
                                const isConfirming =
                                    pendingTransition?.listingId === listing.id;

                                return (
                                    <li
                                        key={listing.id}
                                        className="space-y-3 rounded-lg border bg-card p-4"
                                    >
                                        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                                            <Link
                                                to={`/listings/${listing.id}`}
                                                className="h-24 w-32 shrink-0 overflow-hidden rounded-md bg-muted"
                                            >
                                                <img
                                                    src={listing.coverImage.url}
                                                    alt={listing.title}
                                                    loading="lazy"
                                                    className="h-full w-full object-cover"
                                                />
                                            </Link>

                                            <div className="min-w-0 flex-1 space-y-1.5">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span
                                                        className={`rounded border px-2 py-0.5 text-xs font-medium ${STATUS_BADGE_CLASS[listing.status]}`}
                                                    >
                                                        {formatStatus(listing.status)}
                                                    </span>
                                                    <span className="rounded bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">
                                                        {listing.category.name}
                                                    </span>
                                                </div>

                                                <h2 className="truncate text-base font-semibold">
                                                    <Link
                                                        to={`/listings/${listing.id}`}
                                                        className="hover:underline"
                                                    >
                                                        {listing.title}
                                                    </Link>
                                                </h2>

                                                <p className="text-sm font-medium">
                                                    {formatInr(listing.dailyPrice)}
                                                    <span className="text-xs font-normal text-muted-foreground">
                                                        /day
                                                    </span>
                                                </p>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-2">
                                                <Link
                                                    to={`/listings/${listing.id}`}
                                                    className="inline-flex h-7 items-center justify-center rounded-md border px-2.5 text-xs font-medium hover:bg-muted"
                                                >
                                                    View
                                                </Link>

                                                {listing.status !== "ARCHIVED" && (
                                                    <Link
                                                        to={`/listings/${listing.id}/edit`}
                                                        className="inline-flex h-7 items-center justify-center rounded-md border px-2.5 text-xs font-medium hover:bg-muted"
                                                    >
                                                        Edit
                                                    </Link>
                                                )}

                                                {listing.status === "PUBLISHED" && (
                                                    <>
                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            size="sm"
                                                            disabled={anyBusy}
                                                            onClick={() => {
                                                                setActionError("");
                                                                setActionSuccess("");
                                                                setPendingTransition({
                                                                    listingId: listing.id,
                                                                    title: listing.title,
                                                                    targetStatus: "PAUSED",
                                                                });
                                                            }}
                                                        >
                                                            Pause
                                                        </Button>

                                                        <Button
                                                            type="button"
                                                            variant="destructive"
                                                            size="sm"
                                                            disabled={anyBusy}
                                                            onClick={() => {
                                                                setActionError("");
                                                                setActionSuccess("");
                                                                setPendingTransition({
                                                                    listingId: listing.id,
                                                                    title: listing.title,
                                                                    targetStatus: "ARCHIVED",
                                                                });
                                                            }}
                                                        >
                                                            Archive
                                                        </Button>
                                                    </>
                                                )}

                                                {listing.status === "PAUSED" && (
                                                    <>
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            disabled={anyBusy}
                                                            onClick={() =>
                                                                void executeTransition(
                                                                    listing,
                                                                    "PUBLISHED"
                                                                )
                                                            }
                                                        >
                                                            {isBusy ? "Resuming..." : "Resume"}
                                                        </Button>

                                                        <Button
                                                            type="button"
                                                            variant="destructive"
                                                            size="sm"
                                                            disabled={anyBusy}
                                                            onClick={() => {
                                                                setActionError("");
                                                                setActionSuccess("");
                                                                setPendingTransition({
                                                                    listingId: listing.id,
                                                                    title: listing.title,
                                                                    targetStatus: "ARCHIVED",
                                                                });
                                                            }}
                                                        >
                                                            Archive
                                                        </Button>
                                                    </>
                                                )}
                                            </div>
                                        </div>

                                        {isConfirming && pendingTransition && (
                                            <div
                                                role="alertdialog"
                                                aria-label={`Confirm ${pendingTransition.targetStatus === "PAUSED" ? "pause" : "archive"}`}
                                                className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                                            >
                                                {pendingTransition.targetStatus === "PAUSED" ? (
                                                    <p>
                                                        Pause <strong>{pendingTransition.title}</strong>?
                                                        Pausing hides the listing from the public marketplace and rejects pending booking requests.
                                                        Confirmed and active commitments are preserved. Resuming later will not restore rejected pending requests.
                                                    </p>
                                                ) : (
                                                    <p>
                                                        Permanently archive <strong>{pendingTransition.title}</strong>?
                                                        Archiving cannot be undone and preserves rental history.
                                                        It may be rejected if confirmed or active commitments exist.
                                                    </p>
                                                )}

                                                <div className="flex flex-wrap gap-2">
                                                    <Button
                                                        type="button"
                                                        variant={
                                                            pendingTransition.targetStatus === "ARCHIVED"
                                                                ? "destructive"
                                                                : "default"
                                                        }
                                                        size="sm"
                                                        disabled={anyBusy}
                                                        onClick={() =>
                                                            void executeTransition(
                                                                listing,
                                                                pendingTransition.targetStatus
                                                            )
                                                        }
                                                    >
                                                        {isBusy
                                                            ? "Updating..."
                                                            : pendingTransition.targetStatus === "PAUSED"
                                                                ? "Confirm pause"
                                                                : "Confirm archive"}
                                                    </Button>

                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        disabled={anyBusy}
                                                        onClick={() => setPendingTransition(null)}
                                                    >
                                                        Cancel
                                                    </Button>
                                                </div>
                                            </div>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>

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
                                    disabled={meta.page <= 1 || loading || mutatingId !== null}
                                    onClick={() => handlePageChange(meta.page - 1)}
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
                                        meta.page >= 1000 ||
                                        mutatingId !== null
                                    }
                                    onClick={() => handlePageChange(meta.page + 1)}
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
