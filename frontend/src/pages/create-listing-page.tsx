import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import { AppHeader } from "@/components/app-header";
import { useAuth } from "@/features/auth/use-auth";
import { ListingGalleryEditor } from "@/features/listings/components/listing-gallery-editor";
import { ListingMetadataForm } from "@/features/listings/components/listing-metadata-form";
import {
    formatListingApiError,
    LISTING_IMAGE_LIMITS,
} from "@/features/listings/listing-form-utils";
import {
    createListing,
    getCategories,
} from "@/features/listings/listings-api";
import type {
    Category,
    GalleryEditorItem,
    ListingFieldsInput,
} from "@/features/listings/listing.types";

export default function CreateListingPage() {
    const navigate = useNavigate();
    const { state: authState } = useAuth();
    const collegeName =
        authState.status === "authenticated"
            ? authState.user.college?.name
            : undefined;

    const [categories, setCategories] = useState<Category[]>([]);
    const [categoriesLoading, setCategoriesLoading] = useState(true);
    const [categoriesError, setCategoriesError] = useState("");

    const [galleryItems, setGalleryItems] = useState<GalleryEditorItem[]>([]);
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState("");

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

    async function handleCreate(values: ListingFieldsInput) {
        if (submitting) {
            return;
        }

        setSubmitError("");

        const files = galleryItems
            .filter((item): item is Extract<GalleryEditorItem, { kind: "new" }> =>
                item.kind === "new"
            )
            .map((item) => item.file);

        if (files.length < LISTING_IMAGE_LIMITS.MIN_IMAGES) {
            setSubmitError("Please add at least 1 image for your listing.");
            return;
        }

        if (files.length > LISTING_IMAGE_LIMITS.MAX_IMAGES) {
            setSubmitError("You can upload at most 5 images.");
            return;
        }

        setSubmitting(true);

        try {
            const result = await createListing(values, files);
            navigate(`/listings/${result.data.id}`, { replace: true });
        } catch (error) {
            setSubmitError(
                formatListingApiError(
                    error,
                    "Unable to create listing. Please check your details and try again."
                )
            );
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <div className="min-h-screen bg-background">
            <AppHeader />

            <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
                <div>
                    <Link
                        to="/marketplace"
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                    >
                        <ArrowLeft className="size-4" aria-hidden="true" />
                        Back to Marketplace
                    </Link>
                </div>

                <div className="space-y-1">
                    <h1 className="text-2xl font-semibold tracking-tight">
                        Create Listing
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        {collegeName
                            ? `Publish an item for rent at ${collegeName}.`
                            : "Publish an item for rent. Your listing will use your profile college."}
                    </p>
                </div>

                <section className="rounded-lg border bg-card p-4 sm:p-6">
                    <ListingMetadataForm
                        categories={categories}
                        categoriesLoading={categoriesLoading}
                        categoriesError={categoriesError}
                        submitLabel="Publish Listing"
                        submittingLabel="Publishing..."
                        submitting={submitting}
                        belowFields={
                            <div className="space-y-4 border-t pt-4">
                                <ListingGalleryEditor
                                    items={galleryItems}
                                    onChange={setGalleryItems}
                                    disabled={submitting}
                                />

                                {submitError && (
                                    <p role="alert" className="text-sm text-destructive">
                                        {submitError}
                                    </p>
                                )}
                            </div>
                        }
                        onSubmit={handleCreate}
                    />
                </section>
            </main>
        </div>
    );
}
