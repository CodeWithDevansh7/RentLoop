import { Star } from "lucide-react";
import { Link } from "react-router-dom";

import type { ListingSummary } from "../listing.types";
import { formatCondition, formatInr } from "../listing-utils";

interface ListingCardProps {
    listing: ListingSummary;
}

export function ListingCard({ listing }: ListingCardProps) {
    return (
        <Link
            to={`/listings/${listing.id}`}
            className="group flex flex-col overflow-hidden rounded-lg border bg-card text-card-foreground transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <div className="aspect-[4/3] w-full overflow-hidden bg-muted">
                <img
                    src={listing.coverImage.url}
                    alt={listing.title}
                    loading="lazy"
                    className="h-full w-full object-cover"
                />
            </div>

            <div className="flex flex-1 flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                    <h2 className="line-clamp-2 text-sm font-semibold leading-snug group-hover:underline">
                        {listing.title}
                    </h2>
                    <span className="shrink-0 text-sm font-semibold">
                        {formatInr(listing.dailyPrice)}
                        <span className="text-xs font-normal text-muted-foreground">
                            /day
                        </span>
                    </span>
                </div>

                <div className="flex flex-wrap gap-1.5 text-xs">
                    <span className="rounded bg-secondary px-2 py-0.5 text-secondary-foreground">
                        {listing.category.name}
                    </span>
                    <span className="rounded border px-2 py-0.5 text-muted-foreground">
                        {formatCondition(listing.condition)}
                    </span>
                </div>

                <p className="line-clamp-1 text-xs text-muted-foreground">
                    {listing.college.name}
                </p>

                <div className="mt-auto flex items-center gap-1 pt-1 text-xs text-muted-foreground">
                    <Star className="size-3.5 shrink-0 fill-amber-400 text-amber-500" aria-hidden="true" />
                    {listing.rating.count > 0 && listing.rating.average !== null ? (
                        <span>
                            {listing.rating.average.toFixed(1)} ({listing.rating.count})
                        </span>
                    ) : (
                        <span>No ratings yet</span>
                    )}
                </div>
            </div>
        </Link>
    );
}
