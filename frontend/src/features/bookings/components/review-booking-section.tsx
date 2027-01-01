import { useEffect, useRef, useState } from "react";
import { Star, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/features/auth/auth-client";
import { createReview } from "../bookings-api";
import type { BookingDetail } from "../booking.types";
import {
    MAX_REVIEW_COMMENT_LENGTH,
    buildCreateReviewPayload,
    canSubmitReview,
    formatBookingApiError,
    validateReviewInput,
} from "../booking-utils";

export interface ReviewBookingSectionProps {
    booking: BookingDetail;
    onSubmitted: (message: string) => void;
    onRefresh: () => void;
}

const STAR_VALUES = [1, 2, 3, 4, 5] as const;

export function ReviewBookingSection({
    booking,
    onSubmitted,
    onRefresh,
}: ReviewBookingSectionProps) {
    const eligible = canSubmitReview(booking);

    const [open, setOpen] = useState(false);
    const [rating, setRating] = useState<number | null>(null);
    const [hoveredRating, setHoveredRating] = useState<number | null>(null);
    const [comment, setComment] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");

    const mountedRef = useRef(true);
    const submitSeqRef = useRef(0);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        setOpen(false);
        setRating(null);
        setHoveredRating(null);
        setComment("");
        setError("");
    }, [booking.id, booking.reviewed]);

    useEffect(() => {
        if (!open) {
            return;
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape" && !submitting) {
                setOpen(false);
            }
        }

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [open, submitting]);

    if (!eligible) {
        return null;
    }

    const activeStar = hoveredRating ?? rating ?? 0;

    function handleOpen() {
        setError("");
        setRating(null);
        setHoveredRating(null);
        setComment("");
        setOpen(true);
    }

    function handleClose() {
        if (submitting) {
            return;
        }
        setOpen(false);
        setError("");
    }

    async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (submitting) {
            return;
        }

        const validationError = validateReviewInput(rating, comment);
        if (validationError) {
            setError(validationError);
            return;
        }

        const currentSeq = ++submitSeqRef.current;
        const targetBookingId = booking.id;

        setError("");
        setSubmitting(true);

        try {
            await createReview(
                targetBookingId,
                buildCreateReviewPayload(rating as number, comment)
            );

            if (!mountedRef.current || submitSeqRef.current !== currentSeq) {
                return;
            }

            setOpen(false);
            setRating(null);
            setHoveredRating(null);
            setComment("");
            onSubmitted("Thank you for your review! Your rating has been submitted.");
            onRefresh();
        } catch (err) {
            if (!mountedRef.current || submitSeqRef.current !== currentSeq) {
                return;
            }

            setError(
                formatBookingApiError(err, "Unable to submit your review.")
            );

            if (
                err instanceof ApiError &&
                (err.code === "DUPLICATE_REVIEW" ||
                    err.code === "INVALID_STATE")
            ) {
                onRefresh();
            }
        } finally {
            if (mountedRef.current && submitSeqRef.current === currentSeq) {
                setSubmitting(false);
            }
        }
    }

    return (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
            <div className="space-y-0.5">
                <h2 className="text-sm font-semibold">Share your experience</h2>
                <p className="text-xs text-muted-foreground">
                    Rate your completed rental to help other students on campus.
                </p>
            </div>

            <Button type="button" size="sm" onClick={handleOpen}>
                Write a review
            </Button>

            {open && (
                <div
                    role="presentation"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
                    onClick={(event) => {
                        if (event.target === event.currentTarget) {
                            handleClose();
                        }
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="review-dialog-title"
                        className="w-full max-w-md space-y-4 rounded-lg border bg-card p-5 text-card-foreground shadow-lg"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1">
                                <h3
                                    id="review-dialog-title"
                                    className="text-base font-semibold"
                                >
                                    Write a review
                                </h3>
                                <p className="text-xs text-muted-foreground break-words">
                                    {booking.listing.title}
                                </p>
                            </div>

                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                disabled={submitting}
                                aria-label="Close review dialog"
                                onClick={handleClose}
                            >
                                <X className="size-4" aria-hidden="true" />
                            </Button>
                        </div>

                        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                            <fieldset className="space-y-2" disabled={submitting}>
                                <legend className="text-sm font-medium">
                                    Rating <span className="text-destructive">*</span>
                                </legend>

                                <div
                                    className="flex items-center gap-1"
                                    onMouseLeave={() => setHoveredRating(null)}
                                >
                                    {STAR_VALUES.map((value) => {
                                        const filled = value <= activeStar;
                                        return (
                                            <button
                                                key={value}
                                                type="button"
                                                aria-label={`${value} ${value === 1 ? "star" : "stars"}`}
                                                aria-pressed={rating === value}
                                                disabled={submitting}
                                                onMouseEnter={() => setHoveredRating(value)}
                                                onFocus={() => setHoveredRating(value)}
                                                onBlur={() => setHoveredRating(null)}
                                                onClick={() => {
                                                    setRating(value);
                                                    setError("");
                                                }}
                                                className="rounded p-1 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                                            >
                                                <Star
                                                    className={
                                                        filled
                                                            ? "size-6 fill-amber-400 text-amber-500"
                                                            : "size-6 text-muted-foreground"
                                                    }
                                                    aria-hidden="true"
                                                />
                                            </button>
                                        );
                                    })}

                                    <span className="ml-2 text-xs text-muted-foreground">
                                        {rating ? `${rating}/5` : "Select rating"}
                                    </span>
                                </div>
                            </fieldset>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="review-comment"
                                    className="text-sm font-medium"
                                >
                                    Comment (optional)
                                </label>
                                <textarea
                                    id="review-comment"
                                    rows={4}
                                    maxLength={MAX_REVIEW_COMMENT_LENGTH}
                                    disabled={submitting}
                                    value={comment}
                                    onChange={(event) => {
                                        setComment(event.target.value);
                                        setError("");
                                    }}
                                    placeholder="Share how the item and handover went..."
                                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
                                />
                                <p className="text-xs text-muted-foreground">
                                    {comment.trim().length}/{MAX_REVIEW_COMMENT_LENGTH} characters
                                </p>
                            </div>

                            {error && (
                                <p
                                    role="alert"
                                    className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                                >
                                    {error}
                                </p>
                            )}

                            <div className="flex flex-wrap justify-end gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={submitting}
                                    onClick={handleClose}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    type="submit"
                                    size="sm"
                                    disabled={submitting || rating === null}
                                >
                                    {submitting ? "Submitting..." : "Submit review"}
                                </Button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </section>
    );
}
