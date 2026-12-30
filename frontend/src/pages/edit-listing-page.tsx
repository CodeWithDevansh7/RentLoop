import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router-dom";

import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/features/auth/auth-client";
import { useAuth } from "@/features/auth/use-auth";
import { ListingGalleryEditor } from "@/features/listings/components/listing-gallery-editor";
import { ListingMetadataForm } from "@/features/listings/components/listing-metadata-form";
import { OwnerAvailabilityManager } from "@/features/listings/components/owner-availability-manager";
import {
    buildGalleryReplacementPayload,
    computeListingMetadataPatch,
    formatListingApiError,
    hasGalleryChanged,
    hasMetadataChanges,
    LISTING_IMAGE_LIMITS,
    toExistingGalleryItems,
} from "@/features/listings/listing-form-utils";
import {
    getCategories,
    getListingDetail,
    replaceListingImages,
    updateListing,
} from "@/features/listings/listings-api";
import type {
    Category,
    GalleryEditorItem,
    ListingDetail,
    ListingFieldsInput,
} from "@/features/listings/listing.types";

export default function EditListingPage() {
    const { listingId = "" } = useParams();
    const { state: authState } = useAuth();

    const [categories, setCategories] = useState<Category[]>([]);
    const [categoriesLoading, setCategoriesLoading] = useState(true);
    const [categoriesError, setCategoriesError] = useState("");

    const [listing, setListing] = useState<ListingDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [notFound, setNotFound] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [reloadToken, setReloadToken] = useState(0);

    // Metadata form state (saved independently from images).
    const [metadataVersion, setMetadataVersion] = useState(0);
    const [useProfileCollege, setUseProfileCollege] = useState(false);
    const [metadataSaving, setMetadataSaving] = useState(false);
    const [metadataError, setMetadataError] = useState("");
    const [metadataSuccess, setMetadataSuccess] = useState("");

    // Gallery editor state (saved independently from metadata).
    const [galleryItems, setGalleryItems] = useState<GalleryEditorItem[]>([]);
    const [gallerySaving, setGallerySaving] = useState(false);
    const [galleryError, setGalleryError] = useState("");
    const [gallerySuccess, setGallerySuccess] = useState("");
    const [galleryReloadNeeded, setGalleryReloadNeeded] = useState(false);

    useEffect(() => {
        const controller = new AbortController();

        setCategoriesLoading(true);
        setCategoriesError("");

        getCategories(controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) {
                    setCategories(result.data);
                }
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setCategories([]);
                    setCategoriesError("Unable to load categories.");
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setCategoriesLoading(false);
                }
            });

        return () => controller.abort();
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
        setLoadError("");

        getListingDetail(listingId, controller.signal)
            .then((result) => {
                if (controller.signal.aborted) return;

                setListing(result.data);
                setGalleryItems(toExistingGalleryItems(result.data.images));
                setMetadataVersion((version) => version + 1);
                setUseProfileCollege(false);
                setGalleryReloadNeeded(false);
                setGalleryError("");
            })
            .catch((error) => {
                if (controller.signal.aborted) return;

                setListing(null);

                if (error instanceof ApiError && error.status === 404) {
                    setNotFound(true);
                } else {
                    setLoadError(
                        formatListingApiError(error, "Unable to load listing details.")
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

    const currentUser =
        authState.status === "authenticated" ? authState.user : null;

    const isOwner =
        listing !== null &&
        currentUser !== null &&
        listing.owner.id === currentUser.id;

    const isArchived = listing?.status === "ARCHIVED";

    const profileCollegeDiffers =
        listing !== null &&
        currentUser?.college !== null &&
        currentUser?.college !== undefined &&
        currentUser.college.id !== listing.college.id;

    async function handleSaveMetadata(values: ListingFieldsInput) {
        if (!listing || metadataSaving) {
            return;
        }

        setMetadataError("");
        setMetadataSuccess("");

        const patch = computeListingMetadataPatch(
            listing,
            values,
            Boolean(profileCollegeDiffers && useProfileCollege)
        );

        if (!hasMetadataChanges(patch)) {
            setMetadataSuccess("No metadata changes to save.");
            return;
        }

        setMetadataSaving(true);

        try {
            const result = await updateListing(listing.id, patch);
            setListing(result.data);
            setMetadataVersion((version) => version + 1);
            setUseProfileCollege(false);
            setMetadataSuccess("Listing details saved.");
        } catch (error) {
            setMetadataError(
                formatListingApiError(error, "Unable to update listing details.")
            );
        } finally {
            setMetadataSaving(false);
        }
    }

    async function handleSaveGallery() {
        if (!listing || gallerySaving) {
            return;
        }

        setGalleryError("");
        setGallerySuccess("");

        if (galleryItems.length < LISTING_IMAGE_LIMITS.MIN_IMAGES) {
            setGalleryError("A listing must have at least 1 image.");
            return;
        }

        if (galleryItems.length > LISTING_IMAGE_LIMITS.MAX_IMAGES) {
            setGalleryError("A listing can have at most 5 images.");
            return;
        }

        if (!hasGalleryChanged(listing.images, galleryItems)) {
            setGallerySuccess("No gallery changes to save.");
            return;
        }

        const { order, files } = buildGalleryReplacementPayload(galleryItems);

        setGallerySaving(true);

        try {
            const result = await replaceListingImages(listing.id, order, files);
            setListing(result.data);
            setGalleryItems(toExistingGalleryItems(result.data.images));
            setGalleryReloadNeeded(false);
            setGallerySuccess("Listing gallery updated.");
        } catch (error) {
            if (error instanceof ApiError && error.code === "IMAGE_SET_CHANGED") {
                setGalleryReloadNeeded(true);
            }

            setGalleryError(
                formatListingApiError(error, "Unable to update listing images.")
            );
        } finally {
            setGallerySaving(false);
        }
    }

    const galleryChanged =
        listing !== null && hasGalleryChanged(listing.images, galleryItems);

    return (
        <div className="min-h-screen bg-background">
            <AppHeader />

            <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
                <div>
                    <Link
                        to={listing ? `/listings/${listing.id}` : "/marketplace"}
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                    >
                        <ArrowLeft className="size-4" aria-hidden="true" />
                        {listing ? "Back to listing" : "Back to Marketplace"}
                    </Link>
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

                {!loading && !notFound && loadError && (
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

                {!loading && listing && !isOwner && (
                    <div
                        role="alert"
                        className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-6 text-center text-sm text-destructive"
                    >
                        <h1 className="text-lg font-semibold">Unauthorized</h1>
                        <p>Only the listing owner can edit this listing.</p>
                        <Link
                            to={`/listings/${listing.id}`}
                            className="inline-flex h-8 items-center justify-center rounded-md border bg-background px-4 text-sm font-medium text-foreground hover:bg-muted"
                        >
                            View listing
                        </Link>
                    </div>
                )}

                {!loading && listing && isOwner && isArchived && (
                    <div className="space-y-3 rounded-lg border bg-card p-6 text-center">
                        <h1 className="text-lg font-semibold">Listing archived</h1>
                        <p className="text-sm text-muted-foreground">
                            Archived listings cannot be edited.
                        </p>
                        <Link
                            to={`/listings/${listing.id}`}
                            className="inline-flex h-8 items-center justify-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
                        >
                            View listing
                        </Link>
                    </div>
                )}

                {!loading && listing && isOwner && !isArchived && (
                    <div className="space-y-6">
                        <div className="space-y-3">
                            <div className="space-y-1">
                                <h1 className="text-2xl font-semibold tracking-tight">
                                    Edit Listing
                                </h1>
                                <p className="text-sm text-muted-foreground break-words">
                                    {listing.title} · Listing details, images, and availability are saved separately.
                                </p>
                            </div>

                            <nav
                                aria-label="Edit listing sections"
                                className="flex flex-wrap gap-2 text-xs"
                            >
                                <a
                                    href="#listing-details"
                                    className="rounded-md border bg-card px-2.5 py-1.5 font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                >
                                    Listing details
                                </a>
                                <a
                                    href="#listing-images"
                                    className="rounded-md border bg-card px-2.5 py-1.5 font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                >
                                    Images
                                </a>
                                <a
                                    href="#listing-availability"
                                    className="rounded-md border bg-card px-2.5 py-1.5 font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                >
                                    Availability
                                </a>
                            </nav>
                        </div>

                        {/* Metadata editing section */}
                        <section
                            id="listing-details"
                            className="scroll-mt-6 space-y-4 rounded-lg border bg-card p-4 sm:p-6"
                        >
                            <div>
                                <h2 className="text-lg font-semibold">Listing details</h2>
                                <p className="text-xs text-muted-foreground">
                                    Current listing college: {listing.college.name}
                                </p>
                            </div>

                            <ListingMetadataForm
                                key={`${listing.id}-${metadataVersion}`}
                                categories={categories}
                                categoriesLoading={categoriesLoading}
                                categoriesError={categoriesError}
                                initialValues={{
                                    title: listing.title,
                                    description: listing.description,
                                    categorySlug: listing.category.slug,
                                    condition: listing.condition,
                                    dailyPrice: listing.dailyPrice,
                                    preferredPickupLocation:
                                        listing.preferredPickupLocation,
                                    usageInstructions: listing.usageInstructions,
                                    maxRentalDays: listing.maxRentalDays,
                                }}
                                submitLabel="Save details"
                                submittingLabel="Saving details..."
                                submitting={metadataSaving}
                                extraFields={
                                    profileCollegeDiffers && currentUser?.college ? (
                                        <label className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm">
                                            <input
                                                type="checkbox"
                                                checked={useProfileCollege}
                                                disabled={metadataSaving}
                                                onChange={(event) =>
                                                    setUseProfileCollege(event.target.checked)
                                                }
                                                className="mt-1"
                                            />
                                            <span>
                                                Move this listing to my current profile college (
                                                <strong>{currentUser.college.name}</strong>)
                                            </span>
                                        </label>
                                    ) : null
                                }
                                belowFields={
                                    <>
                                        {metadataError && (
                                            <p role="alert" className="text-sm text-destructive">
                                                {metadataError}
                                            </p>
                                        )}
                                        {metadataSuccess && (
                                            <p role="status" className="text-sm text-green-700 dark:text-green-400">
                                                {metadataSuccess}
                                            </p>
                                        )}
                                    </>
                                }
                                onSubmit={handleSaveMetadata}
                            />
                        </section>

                        {/* Gallery management section */}
                        <section
                            id="listing-images"
                            className="scroll-mt-6 space-y-4 rounded-lg border bg-card p-4 sm:p-6"
                        >
                            <div>
                                <h2 className="text-lg font-semibold">Image gallery</h2>
                                <p className="text-xs text-muted-foreground">
                                    Retain, remove, reorder, or add images. Keep 1 to 5 images.
                                </p>
                            </div>

                            <ListingGalleryEditor
                                items={galleryItems}
                                onChange={(next) => {
                                    setGalleryItems(next);
                                    setGallerySuccess("");
                                }}
                                disabled={gallerySaving}
                                idPrefix="edit-listing-images"
                            />

                            {galleryError && (
                                <div role="alert" className="space-y-2 text-sm text-destructive">
                                    <p>{galleryError}</p>
                                    {galleryReloadNeeded && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => setReloadToken((token) => token + 1)}
                                        >
                                            Reload gallery
                                        </Button>
                                    )}
                                </div>
                            )}

                            {gallerySuccess && (
                                <p role="status" className="text-sm text-green-700 dark:text-green-400">
                                    {gallerySuccess}
                                </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <Button
                                    type="button"
                                    disabled={
                                        gallerySaving ||
                                        !galleryChanged ||
                                        galleryItems.length < LISTING_IMAGE_LIMITS.MIN_IMAGES
                                    }
                                    onClick={() => void handleSaveGallery()}
                                >
                                    {gallerySaving ? "Saving images..." : "Save images"}
                                </Button>

                                {galleryChanged && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        disabled={gallerySaving}
                                        onClick={() => {
                                            setGalleryItems(
                                                toExistingGalleryItems(listing.images)
                                            );
                                            setGalleryError("");
                                            setGallerySuccess("");
                                            setGalleryReloadNeeded(false);
                                        }}
                                    >
                                        Reset gallery
                                    </Button>
                                )}
                            </div>
                        </section>

                        {/* Owner availability management section */}
                        <div id="listing-availability" className="scroll-mt-6">
                            <OwnerAvailabilityManager listingId={listing.id} />
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
}
