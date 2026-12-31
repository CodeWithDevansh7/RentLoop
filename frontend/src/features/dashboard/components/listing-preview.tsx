import { useState } from "react";
import { ImageOff, Plus } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import type {
    ListingStatus,
    ListingSummary,
} from "@/features/listings/listing.types";
import { formatInr, formatStatus } from "@/features/listings/listing-utils";

const STATUS_BADGE_CLASS: Record<ListingStatus, string> = {
    PUBLISHED:
        "border-green-300 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-950/60 dark:text-green-200",
    PAUSED:
        "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
    ARCHIVED:
        "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300",
};

interface ListingPreviewProps {
    listings: ListingSummary[];
    loading: boolean;
    error: string;
    onRetry: () => void;
}

export function ListingPreview({
    listings,
    loading,
    error,
    onRetry,
}: ListingPreviewProps) {
    const [failedImages, setFailedImages] = useState<Set<string>>(
        () => new Set()
    );

    return (
        <section
            aria-labelledby="my-listings-preview-heading"
            className="rounded-xl border bg-card"
        >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
                <h2
                    id="my-listings-preview-heading"
                    className="text-base font-semibold tracking-tight"
                >
                    My Listings
                </h2>

                <div className="flex items-center gap-3">
                    <Link
                        to="/my-listings"
                        className="text-xs font-medium text-link underline-offset-4 hover:underline"
                    >
                        Manage listings
                    </Link>

                    <Link
                        to="/listings/new"
                        className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors hover:bg-muted"
                    >
                        <Plus className="size-3.5" aria-hidden="true" />
                        <span>New</span>
                    </Link>
                </div>
            </div>

            <div className="p-4 sm:p-5">
                {loading ? (
                    <p
                        role="status"
                        className="py-6 text-center text-sm text-muted-foreground"
                    >
                        Loading listings...
                    </p>
                ) : error ? (
                    <div
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm text-destructive"
                    >
                        <span>{error}</span>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={onRetry}
                        >
                            Retry
                        </Button>
                    </div>
                ) : listings.length === 0 ? (
                    <div className="space-y-2 py-6 text-center text-sm text-muted-foreground">
                        <p>You have not listed any items yet.</p>
                        <Link
                            to="/listings/new"
                            className="inline-block text-xs font-medium text-link underline-offset-4 hover:underline"
                        >
                            Create your first listing
                        </Link>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                        {listings.map((listing) => {
                            const coverUrl = listing.coverImage?.url ?? "";
                            const showImage =
                                Boolean(coverUrl) && !failedImages.has(coverUrl);

                            return (
                                <Link
                                    key={listing.id}
                                    to={`/listings/${listing.id}`}
                                    className="group flex h-full flex-col overflow-hidden rounded-lg border bg-background transition-colors hover:border-foreground/30 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                >
                                    <div className="relative h-24 w-full shrink-0 overflow-hidden bg-muted sm:h-28">
                                        {showImage ? (
                                            <img
                                                src={coverUrl}
                                                alt={listing.title}
                                                loading="lazy"
                                                onError={() =>
                                                    setFailedImages((prev) => {
                                                        const next = new Set(prev);
                                                        next.add(coverUrl);
                                                        return next;
                                                    })
                                                }
                                                className="h-full w-full object-cover"
                                            />
                                        ) : (
                                            <div
                                                aria-hidden="true"
                                                className="grid h-full w-full place-items-center text-muted-foreground"
                                            >
                                                <ImageOff className="size-5 opacity-60" />
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex flex-1 flex-col gap-1.5 p-2.5">
                                        <span
                                            className={`w-fit rounded border px-1.5 py-0.5 text-[10px] font-medium ${STATUS_BADGE_CLASS[listing.status]}`}
                                        >
                                            {formatStatus(listing.status)}
                                        </span>

                                        <p className="line-clamp-2 text-xs font-semibold leading-snug text-foreground group-hover:underline sm:line-clamp-1">
                                            {listing.title}
                                        </p>

                                        <p className="mt-auto text-xs font-semibold tabular-nums">
                                            {formatInr(listing.dailyPrice)}
                                            <span className="font-normal text-muted-foreground">
                                                /day
                                            </span>
                                        </p>
                                    </div>
                                </Link>
                            );
                        })}
                    </div>
                )}
            </div>
        </section>
    );
}
