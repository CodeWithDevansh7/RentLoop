import { useEffect, useRef, useState } from "react";
import { Star } from "lucide-react";

import { PaginationNav } from "@/components/pagination-nav";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/features/auth/auth-client";
import { getListingReviews } from "../listings-api";
import type { ListingReview, RatingSummary } from "../listing.types";

const REVIEWS_PAGE_LIMIT = 10;
const STAR_VALUES = [1, 2, 3, 4, 5] as const;

function formatReviewDate(isoInstant: string): string {
    const date = new Date(isoInstant);
    if (Number.isNaN(date.getTime())) {
        return isoInstant;
    }

    return new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "short",
        day: "numeric",
    }).format(date);
}

export interface ListingReviewsSectionProps {
    listingId: string;
    rating: RatingSummary;
}

export function ListingReviewsSection({
    listingId,
    rating,
}: ListingReviewsSectionProps) {
    const [page, setPage] = useState(1);
    const [reviews, setReviews] = useState<ListingReview[]>([]);
    const [meta, setMeta] = useState({
        page: 1,
        limit: REVIEWS_PAGE_LIMIT,
        hasNext: false,
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reloadToken, setReloadToken] = useState(0);
    const [failedAvatars, setFailedAvatars] = useState<Set<string>>(
        () => new Set()
    );
    const requestSeqRef = useRef(0);

    useEffect(() => {
        setPage(1);
    }, [listingId]);

    useEffect(() => {
        if (!listingId) {
            setReviews([]);
            setLoading(false);
            return;
        }

        const controller = new AbortController();
        const currentSeq = ++requestSeqRef.current;

        setLoading(true);
        setError("");

        getListingReviews(
            listingId,
            { page, limit: REVIEWS_PAGE_LIMIT },
            controller.signal
        )
            .then((result) => {
                if (
                    controller.signal.aborted ||
                    requestSeqRef.current !== currentSeq
                ) {
                    return;
                }

                setReviews(result.data);
                setMeta(
                    result.meta ?? {
                        page,
                        limit: REVIEWS_PAGE_LIMIT,
                        hasNext: false,
                    }
                );
            })
            .catch((err) => {
                if (
                    controller.signal.aborted ||
                    requestSeqRef.current !== currentSeq
                ) {
                    return;
                }

                setReviews([]);
                setMeta({
                    page,
                    limit: REVIEWS_PAGE_LIMIT,
                    hasNext: false,
                });
                setError(
                    err instanceof ApiError
                        ? err.message
                        : "Unable to load reviews."
                );
            })
            .finally(() => {
                if (
                    !controller.signal.aborted &&
                    requestSeqRef.current === currentSeq
                ) {
                    setLoading(false);
                }
            });

        return () => controller.abort();
    }, [listingId, page, reloadToken]);

    return (
        <section
            aria-label="Reviews"
            className="space-y-4 rounded-lg border bg-card p-5"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Reviews</h2>

                <div className="flex items-center gap-1.5 text-sm">
                    {rating.count > 0 && rating.average !== null ? (
                        <>
                            <Star
                                className="size-4 fill-amber-400 text-amber-500"
                                aria-hidden="true"
                            />
                            <span className="font-semibold">
                                {rating.average.toFixed(1)}
                            </span>
                            <span className="text-muted-foreground">
                                ({rating.count}{" "}
                                {rating.count === 1 ? "review" : "reviews"})
                            </span>
                        </>
                    ) : (
                        <span className="text-sm text-muted-foreground">
                            No reviews yet
                        </span>
                    )}
                </div>
            </div>

            {loading && (
                <p
                    role="status"
                    className="py-6 text-center text-sm text-muted-foreground"
                >
                    Loading reviews...
                </p>
            )}

            {!loading && error && (
                <div
                    role="alert"
                    className="space-y-3 rounded-md border border-destructive/40 bg-destructive/10 p-4 text-center text-sm text-destructive"
                >
                    <p>{error}</p>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setReloadToken((token) => token + 1)}
                    >
                        Retry
                    </Button>
                </div>
            )}

            {!loading && !error && reviews.length === 0 && (
                <p className="py-4 text-sm text-muted-foreground">
                    {page > 1
                        ? "No reviews found on this page."
                        : "No reviews yet."}
                </p>
            )}

            {!loading && !error && reviews.length > 0 && (
                <ul className="divide-y">
                    {reviews.map((review) => {
                        const avatarUrl = review.author.avatarUrl;
                        const showAvatar =
                            Boolean(avatarUrl) &&
                            !failedAvatars.has(avatarUrl as string);

                        return (
                            <li
                                key={review.bookingId}
                                className="space-y-2 py-4 first:pt-0 last:pb-0"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex min-w-0 items-center gap-2.5">
                                        {showAvatar ? (
                                            <img
                                                src={avatarUrl as string}
                                                alt={review.author.name}
                                                loading="lazy"
                                                onError={() =>
                                                    setFailedAvatars((prev) => {
                                                        const next = new Set(prev);
                                                        next.add(avatarUrl as string);
                                                        return next;
                                                    })
                                                }
                                                className="size-8 shrink-0 rounded-full object-cover"
                                            />
                                        ) : (
                                            <div
                                                aria-hidden="true"
                                                className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium"
                                            >
                                                {review.author.name
                                                    .charAt(0)
                                                    .toUpperCase()}
                                            </div>
                                        )}

                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-medium">
                                                {review.author.name}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                {formatReviewDate(review.createdAt)}
                                            </p>
                                        </div>
                                    </div>

                                    <div
                                        className="flex items-center gap-0.5"
                                        role="img"
                                        aria-label={`${review.rating} out of 5 stars`}
                                    >
                                        {STAR_VALUES.map((value) => (
                                            <Star
                                                key={value}
                                                aria-hidden="true"
                                                className={
                                                    value <= review.rating
                                                        ? "size-3.5 fill-amber-400 text-amber-500"
                                                        : "size-3.5 text-muted-foreground/40"
                                                }
                                            />
                                        ))}
                                    </div>
                                </div>

                                {review.comment && (
                                    <p className="whitespace-pre-line break-words text-sm text-muted-foreground">
                                        {review.comment}
                                    </p>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}

            {!loading && !error && (page > 1 || meta.hasNext) && (
                <PaginationNav
                    ariaLabel="Reviews pagination"
                    page={meta.page}
                    limit={meta.limit}
                    hasNext={meta.hasNext}
                    loading={loading}
                    onPageChange={setPage}
                />
            )}
        </section>
    );
}
