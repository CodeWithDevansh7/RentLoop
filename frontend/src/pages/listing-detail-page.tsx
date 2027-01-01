import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ImageOff, MapPin, Pencil, Star } from "lucide-react";
import { Link, useParams } from "react-router-dom";

import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/features/auth/auth-client";
import { useAuth } from "@/features/auth/use-auth";
import { BookingRequestForm } from "@/features/bookings/components/booking-request-form";
import { AvailabilityCalendar } from "@/features/listings/components/availability-calendar";
import { ListingReviewsSection } from "@/features/listings/components/listing-reviews-section";
import { getListingDetail } from "@/features/listings/listings-api";
import type { ListingDetail } from "@/features/listings/listing.types";
import {
    formatCondition,
    formatInr,
    formatStatus,
} from "@/features/listings/listing-utils";

const STATUS_BADGE_CLASS = {
    PUBLISHED:
        "border-green-300 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-950/60 dark:text-green-200",
    PAUSED:
        "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
    ARCHIVED:
        "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300",
};

export default function ListingDetailPage() {
    const { listingId = "" } = useParams();
    const { state: authState } = useAuth();

    const [listing, setListing] = useState<ListingDetail | null>(null);
    const [selectedImageIndex, setSelectedImageIndex] = useState(0);
    const [failedImageUrls, setFailedImageUrls] = useState<Set<string>>(
        () => new Set()
    );
    const [loading, setLoading] = useState(true);
    const [notFound, setNotFound] = useState(false);
    const [error, setError] = useState("");
    const [reloadToken, setReloadToken] = useState(0);
    const [calendarRefreshKey, setCalendarRefreshKey] = useState(0);
    const [backendToday, setBackendToday] = useState<string | null>(null);

    const handleTodayLoaded = useCallback((today: string) => {
        setBackendToday(today);
    }, []);

    const handleRefreshAvailability = useCallback(() => {
        setCalendarRefreshKey((key) => key + 1);
    }, []);

    useEffect(() => {
        if (!listingId) {
            setListing(null);
            setNotFound(true);
            setLoading(false);
            return;
        }

        const controller = new AbortController();

        setLoading(true);
        setNotFound(false);
        setError("");
        setSelectedImageIndex(0);

        getListingDetail(listingId, controller.signal)
            .then((result) => {
                if (controller.signal.aborted) return;

                setListing(result.data);
            })
            .catch((err) => {
                if (controller.signal.aborted) return;

                setListing(null);

                if (err instanceof ApiError && err.status === 404) {
                    setNotFound(true);
                } else {
                    setError(
                        err instanceof ApiError
                            ? err.message
                            : "Unable to load listing details."
                    );
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            });

        return () => controller.abort();
    }, [listingId, reloadToken]);

    const activeImage =
        listing?.images[selectedImageIndex] ?? listing?.coverImage ?? null;

    const canEditListing =
        listing !== null &&
        authState.status === "authenticated" &&
        authState.user.id === listing.owner.id &&
        listing.status !== "ARCHIVED";

    return (
        <div className="min-h-screen bg-background">
            <AppHeader />

            <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <Link
                        to="/marketplace"
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                    >
                        <ArrowLeft className="size-4" aria-hidden="true" />
                        Back to Marketplace
                    </Link>

                    {canEditListing && (
                        <Link
                            to={`/listings/${listing.id}/edit`}
                            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                            <Pencil className="size-3.5" aria-hidden="true" />
                            Edit Listing
                        </Link>
                    )}
                </div>

                {loading && (
                    <div
                        role="status"
                        className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground"
                    >
                        Loading listing...
                    </div>
                )}

                {!loading && notFound && (
                    <div className="space-y-4 rounded-lg border bg-card p-8 text-center">
                        <h1 className="text-xl font-semibold">Listing not found</h1>
                        <p className="text-sm text-muted-foreground">
                            This listing does not exist or is no longer available.
                        </p>
                        <Link
                            to="/marketplace"
                            className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                        >
                            Browse Marketplace
                        </Link>
                    </div>
                )}

                {!loading && !notFound && error && (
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

                {!loading && listing && (
                    <div className="space-y-8">
                        <div className="grid gap-8 lg:grid-cols-2">
                            {/* Image gallery */}
                            <section aria-label="Listing images" className="space-y-3">
                                <div className="aspect-[4/3] w-full overflow-hidden rounded-lg border bg-muted">
                                    {activeImage &&
                                    !failedImageUrls.has(activeImage.url) ? (
                                        <img
                                            src={activeImage.url}
                                            alt={`${listing.title} — image ${selectedImageIndex + 1}`}
                                            onError={() =>
                                                setFailedImageUrls((prev) => {
                                                    const next = new Set(prev);
                                                    next.add(activeImage.url);
                                                    return next;
                                                })
                                            }
                                            className="h-full w-full object-contain"
                                        />
                                    ) : (
                                        <div
                                            aria-hidden="true"
                                            className="grid h-full w-full place-items-center text-muted-foreground"
                                        >
                                            <ImageOff className="size-10 opacity-60" />
                                        </div>
                                    )}
                                </div>

                                {listing.images.length > 1 && (
                                    <div className="grid grid-cols-5 gap-2">
                                        {listing.images.map((image, index) => (
                                            <button
                                                key={image.id}
                                                type="button"
                                                aria-label={`View image ${index + 1}`}
                                                aria-pressed={index === selectedImageIndex}
                                                onClick={() => setSelectedImageIndex(index)}
                                                className={[
                                                    "aspect-square overflow-hidden rounded-md border bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                                                    index === selectedImageIndex
                                                        ? "ring-2 ring-primary"
                                                        : "opacity-75 hover:opacity-100",
                                                ].join(" ")}
                                            >
                                                {!failedImageUrls.has(image.url) ? (
                                                    <img
                                                        src={image.url}
                                                        alt=""
                                                        onError={() =>
                                                            setFailedImageUrls(
                                                                (prev) => {
                                                                    const next =
                                                                        new Set(
                                                                            prev
                                                                        );
                                                                    next.add(
                                                                        image.url
                                                                    );
                                                                    return next;
                                                                }
                                                            )
                                                        }
                                                        className="h-full w-full object-cover"
                                                    />
                                                ) : (
                                                    <div
                                                        aria-hidden="true"
                                                        className="grid h-full w-full place-items-center text-muted-foreground"
                                                    >
                                                        <ImageOff className="size-4 opacity-60" />
                                                    </div>
                                                )}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </section>

                            {/* Listing information */}
                            <section className="space-y-5">
                                <div className="space-y-2">
                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <span className="rounded bg-secondary px-2 py-0.5 font-medium text-secondary-foreground">
                                            {listing.category.name}
                                        </span>
                                        <span className="rounded border px-2 py-0.5 text-muted-foreground">
                                            {formatCondition(listing.condition)}
                                        </span>
                                        <span
                                            className={`rounded border px-2 py-0.5 font-medium ${STATUS_BADGE_CLASS[listing.status]}`}
                                        >
                                            {formatStatus(listing.status)}
                                        </span>
                                    </div>

                                    <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">
                                        {listing.title}
                                    </h1>

                                    <p className="text-sm text-muted-foreground break-words">
                                        {listing.college.name}
                                    </p>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-4">
                                    <div>
                                        <p className="text-2xl font-semibold">
                                            {formatInr(listing.dailyPrice)}
                                            <span className="text-sm font-normal text-muted-foreground">
                                                {" "}/ day
                                            </span>
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            Max rental duration: {listing.maxRentalDays}{" "}
                                            {listing.maxRentalDays === 1 ? "day" : "days"}
                                        </p>
                                    </div>

                                    <div className="flex flex-col items-end gap-1">
                                        <div className="flex items-center gap-1.5 text-sm">
                                            {listing.rating.count > 0 &&
                                            listing.rating.average !== null ? (
                                                <>
                                                    <Star
                                                        className="size-4 fill-amber-400 text-amber-500"
                                                        aria-hidden="true"
                                                    />
                                                    <span className="font-medium">
                                                        {listing.rating.average.toFixed(1)}{" "}
                                                        <span className="font-normal text-muted-foreground">
                                                            ({listing.rating.count}{" "}
                                                            {listing.rating.count === 1
                                                                ? "review"
                                                                : "reviews"}
                                                            )
                                                        </span>
                                                    </span>
                                                </>
                                            ) : (
                                                <span className="text-xs text-muted-foreground">
                                                    No reviews yet
                                                </span>
                                            )}
                                        </div>

                                        <a
                                            href="#availability-calendar"
                                            className="text-xs font-medium text-primary underline-offset-4 hover:underline"
                                        >
                                            Check availability
                                        </a>
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <h2 className="text-sm font-semibold">Description</h2>
                                    <p className="whitespace-pre-line break-words text-sm text-muted-foreground">
                                        {listing.description}
                                    </p>
                                </div>

                                <div className="space-y-1.5">
                                    <h2 className="text-sm font-semibold">
                                        Preferred pickup location
                                    </h2>
                                    <p className="flex items-start gap-2 text-sm text-muted-foreground break-words">
                                        <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                                        <span>{listing.preferredPickupLocation}</span>
                                    </p>
                                </div>

                                {listing.usageInstructions && (
                                    <div className="space-y-1.5">
                                        <h2 className="text-sm font-semibold">
                                            Usage instructions
                                        </h2>
                                        <p className="whitespace-pre-line break-words text-sm text-muted-foreground">
                                            {listing.usageInstructions}
                                        </p>
                                    </div>
                                )}

                                <div className="flex items-center gap-3 rounded-lg border bg-card p-3">
                                    {listing.owner.avatarUrl ? (
                                        <img
                                            src={listing.owner.avatarUrl}
                                            alt={listing.owner.name}
                                            className="size-10 rounded-full object-cover"
                                        />
                                    ) : (
                                        <div
                                            aria-hidden="true"
                                            className="grid size-10 place-items-center rounded-full bg-muted text-sm font-medium"
                                        >
                                            {listing.owner.name.charAt(0).toUpperCase()}
                                        </div>
                                    )}
                                    <div>
                                        <p className="text-xs text-muted-foreground">Listed by</p>
                                        <p className="text-sm font-medium">{listing.owner.name}</p>
                                    </div>
                                </div>
                            </section>
                        </div>

                        {listing.status === "PUBLISHED" &&
                            !(
                                authState.status === "authenticated" &&
                                authState.user.id === listing.owner.id
                            ) && (
                                <BookingRequestForm
                                    listing={listing}
                                    backendToday={backendToday}
                                    availabilityRefreshKey={calendarRefreshKey}
                                    onAvailabilityRefresh={handleRefreshAvailability}
                                    onBookingCreated={handleRefreshAvailability}
                                />
                            )}

                        <div id="availability-calendar" className="scroll-mt-6">
                            <AvailabilityCalendar
                                listingId={listing.id}
                                refreshKey={calendarRefreshKey}
                                onTodayLoaded={handleTodayLoaded}
                            />
                        </div>

                        <ListingReviewsSection
                            listingId={listing.id}
                            rating={listing.rating}
                        />
                    </div>
                )}
            </main>
        </div>
    );
}
