import { useState } from "react";
import { GraduationCap, ImageOff, Star } from "lucide-react";
import { Link } from "react-router-dom";

import type { ListingSummary } from "../listing.types";
import { formatCondition, formatInr } from "../listing-utils";

interface ListingCardProps {
    listing: ListingSummary;
}

export function ListingCard({ listing }: ListingCardProps) {
    const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
    const imageUrl = listing.coverImage?.url ?? "";
    const showImage = Boolean(imageUrl) && imageUrl !== failedImageUrl;

    return (
        <Link
            to={`/listings/${listing.id}`}
            className="group flex h-full flex-col overflow-hidden rounded-lg border bg-card text-card-foreground transition-colors hover:border-foreground/30 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
            {/* 1. Cover image (4:3) */}
            <div className="aspect-[4/3] w-full overflow-hidden bg-muted">
                {showImage ? (
                    <img
                        src={imageUrl}
                        alt={listing.title}
                        loading="lazy"
                        onError={() => setFailedImageUrl(imageUrl)}
                        className="h-full w-full object-cover"
                    />
                ) : (
                    <div
                        aria-hidden="true"
                        className="grid h-full w-full place-items-center text-muted-foreground"
                    >
                        <ImageOff className="size-7 opacity-60" />
                    </div>
                )}
            </div>

            <div className="flex flex-1 flex-col gap-2 p-4">
                {/* 2. Category (secondary muted text) */}
                <p className="truncate text-xs text-muted-foreground">
                    {listing.category.name}
                </p>

                {/* 3. Title on its own row */}
                <h2
                    title={listing.title}
                    className="line-clamp-2 min-h-[2.5rem] text-sm font-semibold leading-snug break-words group-hover:underline"
                >
                    {listing.title}
                </h2>

                {/* 4. Condition badge (left) and daily price (right) */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="inline-flex shrink-0 items-center rounded border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {formatCondition(listing.condition)}
                    </span>

                    <span className="shrink-0 text-base font-semibold tracking-tight">
                        {formatInr(listing.dailyPrice)}
                        <span className="text-xs font-normal text-muted-foreground">
                            /day
                        </span>
                    </span>
                </div>

                {/* 5. College name with GraduationCap icon */}
                <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <GraduationCap
                        className="size-3.5 shrink-0"
                        aria-hidden="true"
                    />
                    <span className="truncate">{listing.college.name}</span>
                </p>

                {/* 6. Rating / review summary */}
                <div className="mt-auto flex items-center gap-1 pt-1 text-xs text-muted-foreground">
                    {listing.rating.count > 0 &&
                    listing.rating.average !== null ? (
                        <>
                            <Star
                                className="size-3.5 shrink-0 fill-amber-400 text-amber-500"
                                aria-hidden="true"
                            />
                            <span className="text-foreground">
                                {listing.rating.average.toFixed(1)}
                            </span>
                            <span>({listing.rating.count})</span>
                        </>
                    ) : (
                        <span>No reviews yet</span>
                    )}
                </div>
            </div>
        </Link>
    );
}
