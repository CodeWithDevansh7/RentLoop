import type {
    ListingSummaryDto,
    ListingDetailDto,
    ListingImageDto,
    RatingSummaryDto,
} from "./listing.types.js";

import {
    listingConditionSchema,
    listingStatusSchema,
} from "./listing.validators.js";

import type {
    ListingImageRow,
    ListingSummaryRow,
    ListingDetailRow,
} from "./listing.projections.js";

function toListingImageDto(
    image: ListingImageRow,
): ListingImageDto {
    return {
        id: image.id,
        url: image.imageUrl,
        position: image.position,
    };
}

export function toListingSummaryDto(
    row: ListingSummaryRow,
    rating: RatingSummaryDto,
): ListingSummaryDto {
    const coverImage = row.images.find(
        (image) => image.position === 1,
    );

    if (!coverImage) {
        throw new Error("Listing cover image is missing");
    }

    const condition = listingConditionSchema.safeParse(
        row.condition,
    );

    const status = listingStatusSchema.safeParse(
        row.status,
    );

    if (!condition.success || !status.success) {
        throw new Error("Invalid persisted listing state");
    }

    return {
        id: row.id,
        title: row.title,

        category: {
            id: row.category.id,
            slug: row.category.slug,
            name: row.category.name,
        },

        college: {
            id: row.college.id,
            name: row.college.name,
        },

        condition: condition.data,

        dailyPrice: row.dailyPrice.toFixed(2),
        currency: "INR",

        maxRentalDays: row.maxRentalDays,

        coverImage: toListingImageDto(coverImage),

        rating: {
            average: rating.average,
            count: rating.count,
        },

        owner: {
            id: row.owner.id,
            name: row.owner.name,
            avatarUrl: row.owner.avatarUrl,
        },

        createdAt: row.createdAt.toISOString(),
        status: status.data,
    };
}

export function toListingDetailDto(
    row: ListingDetailRow,
    rating: RatingSummaryDto,
): ListingDetailDto {
    const images = [...row.images].sort(
        (a, b) => a.position - b.position,
    );

    if (
        images.length < 1 ||
        images.length > 5 ||
        images.some((image, index) => image.position !== index + 1)
    ) {
        throw new Error("Invalid persisted listing gallery");
    }

    return {
        ...toListingSummaryDto(row, rating),

        description: row.description,

        preferredPickupLocation: row.preferredPickupLocation,

        usageInstructions: row.usageInstructions,

        images: images.map(toListingImageDto),

        updatedAt: row.updatedAt.toISOString(),
    };
}