import type { Prisma } from "../../generated/prisma/client.js";

// ====================
// Shared projections
// ====================

export const listingImageSelect = {
    id: true,
    imageUrl: true,
    position: true,
} satisfies Prisma.ListingImageSelect;

export const listingOwnerSelect = {
    id: true,
    name: true,
    avatarUrl: true,
} satisfies Prisma.UserSelect;

export const listingCategorySelect = {
    id: true,
    slug: true,
    name: true,
} satisfies Prisma.CategorySelect;

export const listingCollegeSelect = {
    id: true,
    name: true,
} satisfies Prisma.CollegeSelect;

// ====================
// Marketplace projection
// ====================

export const listingSummarySelect = {
    id: true,
    title: true,
    condition: true,
    dailyPrice: true,
    maxRentalDays: true,
    status: true,
    createdAt: true,

    owner: {
        select: listingOwnerSelect,
    },

    category: {
        select: listingCategorySelect,
    },

    college: {
        select: listingCollegeSelect,
    },

    images: {
        where: {
            position: 1,
        },

        select: listingImageSelect,
    },
} satisfies Prisma.ListingSelect;

// ====================
// Listing detail projection
// ====================

export const listingDetailSelect = {
    ...listingSummarySelect,

    description: true,
    preferredPickupLocation: true,
    usageInstructions: true,
    updatedAt: true,

    images: {
        orderBy: {
            position: "asc",
        },

        select: listingImageSelect,
    },
} satisfies Prisma.ListingSelect;

// ====================
// Inferred database result types
// ====================

export type ListingSummaryRow = Prisma.ListingGetPayload<{
    select: typeof listingSummarySelect;
}>;

export type ListingDetailRow = Prisma.ListingGetPayload<{
    select: typeof listingDetailSelect;
}>;

export type ListingImageRow = Prisma.ListingImageGetPayload<{
    select: typeof listingImageSelect;
}>;