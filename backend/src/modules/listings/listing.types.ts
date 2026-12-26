import type { z } from "zod";

import type {
    listingConditionSchema,
    listingStatusSchema,
    listingSortSchema,
    createListingSchema,
    updateListingSchema,
    listingParamsSchema,
    browseListingsQuerySchema,
    myListingsQuerySchema,
    updateListingStatusSchema,
} from "./listing.validators.js";

// ====================
// Domain types
// ====================

export type ListingCondition = z.infer<
    typeof listingConditionSchema
>;

export type ListingStatus = z.infer<
    typeof listingStatusSchema
>;

export type ListingSort = z.infer<
    typeof listingSortSchema
>;

// ====================
// Validated request DTOs
// ====================

export type CreateListingInput = z.infer<
    typeof createListingSchema
>;

export type UpdateListingInput = z.infer<
    typeof updateListingSchema
>;

export type ListingParams = z.infer<
    typeof listingParamsSchema
>;

export type BrowseListingsQuery = z.infer<
    typeof browseListingsQuerySchema
>;

export type MyListingsQuery = z.infer<
    typeof myListingsQuerySchema
>;

export type UpdateListingStatusInput = z.infer<
    typeof updateListingStatusSchema
>;

// ====================
// Response DTO components
// ====================

export interface CollegeDto {
    id: string;
    name: string;
}

export interface CategoryDto {
    id: number;
    slug: string;
    name: string;
}

export interface PublicUserDto {
    id: string;
    name: string;
    avatarUrl: string | null;
}

export interface ListingImageDto {
    id: string;
    url: string;
    position: number;
}

export interface RatingSummaryDto {
    average: number | null;
    count: number;
}

// ====================
// Listing response DTOs
// ====================

export interface ListingSummaryDto {
    id: string;
    title: string;

    category: CategoryDto;
    college: CollegeDto;

    condition: ListingCondition;

    dailyPrice: string;
    currency: "INR";

    maxRentalDays: number;

    coverImage: ListingImageDto;
    rating: RatingSummaryDto;
    owner: PublicUserDto;

    createdAt: string;
    status: ListingStatus;
}

export interface ListingDetailDto extends ListingSummaryDto {
    description: string;
    preferredPickupLocation: string;
    usageInstructions: string | null;

    images: ListingImageDto[];
    updatedAt: string;
}

export interface UpdateListingStatusDto {
    listing: ListingDetailDto;
    rejectedPendingCount: number;
}