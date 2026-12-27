import { ApiError, SessionEndedError } from "../auth/auth-client";
import type {
    GalleryEditorItem,
    GalleryOrderItem,
    ListingDetail,
    ListingFieldsInput,
    ListingImage,
    UpdateListingInput,
} from "./listing.types";

export const LISTING_IMAGE_LIMITS = {
    MIN_IMAGES: 1,
    MAX_IMAGES: 5,
    MAX_FILE_SIZE: 5 * 1024 * 1024,
} as const;

export const ALLOWED_IMAGE_MIME_TYPES = [
    "image/jpeg",
    "image/png",
    "image/webp",
] as const;

const ALLOWED_IMAGE_MIME_SET = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);

export function validateImageFile(file: File): string | null {
    if (!ALLOWED_IMAGE_MIME_SET.has(file.type)) {
        return `"${file.name}" must be a JPEG, PNG, or WebP image.`;
    }

    if (file.size > LISTING_IMAGE_LIMITS.MAX_FILE_SIZE) {
        return `"${file.name}" exceeds the 5 MiB size limit.`;
    }

    return null;
}

export function computeListingMetadataPatch(
    original: ListingDetail,
    next: ListingFieldsInput,
    useProfileCollege: boolean
): UpdateListingInput {
    const patch: UpdateListingInput = {};

    if (next.title !== original.title) {
        patch.title = next.title;
    }

    if (next.description !== original.description) {
        patch.description = next.description;
    }

    if (next.categorySlug !== original.category.slug) {
        patch.categorySlug = next.categorySlug;
    }

    if (next.condition !== original.condition) {
        patch.condition = next.condition;
    }

    if (next.dailyPrice !== original.dailyPrice) {
        patch.dailyPrice = next.dailyPrice;
    }

    if (next.preferredPickupLocation !== original.preferredPickupLocation) {
        patch.preferredPickupLocation = next.preferredPickupLocation;
    }

    if (next.usageInstructions !== original.usageInstructions) {
        patch.usageInstructions = next.usageInstructions;
    }

    if (next.maxRentalDays !== original.maxRentalDays) {
        patch.maxRentalDays = next.maxRentalDays;
    }

    if (useProfileCollege) {
        patch.useProfileCollege = true;
    }

    return patch;
}

export function hasMetadataChanges(patch: UpdateListingInput): boolean {
    return Object.keys(patch).length > 0;
}

export function toExistingGalleryItems(
    images: ListingImage[]
): GalleryEditorItem[] {
    return [...images]
        .sort((a, b) => a.position - b.position)
        .map((image) => ({
            kind: "existing" as const,
            id: image.id,
            url: image.url,
        }));
}

export function hasGalleryChanged(
    originalImages: ListingImage[],
    items: GalleryEditorItem[]
): boolean {
    const sortedOriginal = [...originalImages].sort(
        (a, b) => a.position - b.position
    );

    if (sortedOriginal.length !== items.length) {
        return true;
    }

    return items.some((item, index) => {
        if (item.kind !== "existing") {
            return true;
        }

        return item.id !== sortedOriginal[index].id;
    });
}

export function buildGalleryReplacementPayload(items: GalleryEditorItem[]): {
    order: GalleryOrderItem[];
    files: File[];
} {
    const order: GalleryOrderItem[] = [];
    const files: File[] = [];

    for (const item of items) {
        if (item.kind === "existing") {
            order.push({ imageId: item.id });
        } else {
            const uploadIndex = files.length;
            files.push(item.file);
            order.push({ uploadIndex });
        }
    }

    return { order, files };
}

export function formatListingApiError(
    error: unknown,
    fallback: string
): string {
    if (error instanceof SessionEndedError) {
        return "Your session has ended. Please sign in again.";
    }

    if (!(error instanceof ApiError)) {
        return fallback;
    }

    switch (error.code) {
        case "VALIDATION_ERROR":
            return error.message || "Please check your listing inputs and try again.";
        case "FORBIDDEN":
            return error.message || "You do not have permission to modify this listing.";
        case "ONBOARDING_REQUIRED":
            return "Please complete onboarding before creating or editing listings.";
        case "INVALID_STATE":
            return error.message || "This listing cannot be edited in its current state.";
        case "COMMITMENT_EXISTS":
            return error.message || "This change is blocked because the listing has confirmed or active bookings.";
        case "BOOKING_CONFLICT":
            return error.message || "Some requested dates overlap an existing reservation.";
        case "NOT_FOUND":
            return error.message || "Listing not found.";
        case "IMAGE_SET_CHANGED":
            return "The listing gallery changed in another session. Reload the current gallery before retrying.";
        case "PAYLOAD_TOO_LARGE":
            return "Uploaded images exceed the maximum allowed size (5 MiB per file, 25 MiB total).";
        case "UNSUPPORTED_MEDIA_TYPE":
            return "Only JPEG, PNG, and WebP images are supported.";
        case "EXTERNAL_SERVICE_ERROR":
            return "Image upload service failed. Please try again.";
        case "TEMPORARILY_UNAVAILABLE":
            return error.message || "The service is temporarily unavailable. Refresh and try again.";
        default:
            return error.message || fallback;
    }
}
