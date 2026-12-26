import { Prisma } from "../../generated/prisma/client.js";

import type {
    CreateListingInput,
} from "./listing.types.js";

import type {
    UploadedListingImage,
} from "./listing.image-storage.js";

import {
    listingDetailSelect,
} from "./listing.projections.js";

import type {
    ListingDetailRow,
} from "./listing.projections.js";

interface CreateListingRecordInput {
    ownerId: string;
    collegeId: string;
    categoryId: number;

    listing: CreateListingInput;

    images: readonly UploadedListingImage[];
}

// ====================
// Reference data
// ====================

export function findListingActor(
    db: Prisma.TransactionClient,
    userId: string,
) {
    return db.user.findUnique({
        where: {
            id: userId,
        },

        select: {
            id: true,
            collegeId: true,
        },
    });
}

export function findListingCategory(
    db: Prisma.TransactionClient,
    slug: string,
) {
    return db.category.findUnique({
        where: {
            slug,
        },

        select: {
            id: true,
        },
    });
}

// ====================
// Listing creation
// ====================

export function createListingRecord(
    tx: Prisma.TransactionClient,
    {
        ownerId,
        collegeId,
        categoryId,
        listing,
        images,
    }: CreateListingRecordInput,
): Promise<ListingDetailRow> {
    return tx.listing.create({
        data: {
            owner: {
                connect: { id: ownerId },
            },

            college: {
                connect: { id: collegeId },
            },

            category: {
                connect: { id: categoryId },
            },

            title: listing.title,
            description: listing.description,
            condition: listing.condition,

            dailyPrice: new Prisma.Decimal(
                listing.dailyPrice,
            ),

            preferredPickupLocation:
                listing.preferredPickupLocation,

            usageInstructions:
                listing.usageInstructions ?? null,

            maxRentalDays: listing.maxRentalDays,

            status: "PUBLISHED",

            images: {
                create: images.map((image, index) => ({
                    cloudinaryPublicId:
                        image.cloudinaryPublicId,

                    imageUrl: image.imageUrl,

                    position: index + 1,
                })),
            },
        },

        select: listingDetailSelect,
    });
}

// ====================
// Listing reads
// ====================

export function findListingDetail(
    db: Prisma.TransactionClient,
    listingId: string,
) {
    return db.listing.findUnique({
        where: {
            id: listingId,
        },

        select: listingDetailSelect,
    });
}

export function findListingOwnership(
    db: Prisma.TransactionClient,
    listingId: string,
) {
    return db.listing.findUnique({
        where: {
            id: listingId,
        },

        select: {
            id: true,
            ownerId: true,
            status: true,
        },
    });
}

export async function getListingRating(
    db: Prisma.TransactionClient,
    listingId: string,
) {
    const result = await db.review.aggregate({
        where: {
            booking: {
                listingId,
                status: "COMPLETED",
            },
        },

        _avg: {
            rating: true,
        },

        _count: {
            rating: true,
        },
    });

    return {
        average: result._avg.rating === null
            ? null
            : Math.round(result._avg.rating * 10) / 10,

        count: result._count.rating,
    };
}

export function updateListingRecord(
    tx: Prisma.TransactionClient,
    listingId: string,
    data: Prisma.ListingUncheckedUpdateInput,
) {
    return tx.listing.update({
        where: {
            id: listingId,
        },

        data,

        select: listingDetailSelect,
    });
}

export async function hasListingCommitment(
    tx: Prisma.TransactionClient,
    listingId: string,
): Promise<boolean> {
    const booking = await tx.booking.findFirst({
        where: {
            listingId,

            status: {
                in: ["CONFIRMED", "ACTIVE"],
            },
        },

        select: {
            id: true,
        },
    });

    return booking !== null;
}

export function findListingImageRecords(
    db: Prisma.TransactionClient,
    listingId: string,
) {
    return db.listingImage.findMany({
        where: {
            listingId,
        },

        select: {
            id: true,
            position: true,
            cloudinaryPublicId: true,
        },

        orderBy: {
            position: "asc",
        },
    });
}

