import type { Prisma } from "../../generated/prisma/client.js";

import type {
    CreateReviewInput,
    ListingReviewsQuery,
} from "./review.validators.js";

import {
    getPaginationArgs,
} from "../../utils/pagination.js";

export const reviewSelect = {
    bookingId: true,
    rating: true,
    comment: true,
    createdAt: true,

    booking: {
        select: {
            borrower: {
                select: {
                    id: true,
                    name: true,
                    avatarUrl: true,
                },
            },
        },
    },
} satisfies Prisma.ReviewSelect;

export type ReviewRecord = Prisma.ReviewGetPayload<{
    select: typeof reviewSelect;
}>;

export function findReviewBooking(
    tx: Prisma.TransactionClient,
    userId: string,
    bookingId: string,
    listingId: string,
) {
    return tx.booking.findFirst({
        where: {
            id: bookingId,
            listingId,

            OR: [
                { borrowerId: userId },
                {
                    listing: {
                        ownerId: userId,
                    },
                },
            ],
        },

        select: {
            id: true,
            status: true,
            borrowerId: true,

            listing: {
                select: {
                    ownerId: true,
                },
            },
        },
    });
}

export function insertReview(
    tx: Prisma.TransactionClient,
    bookingId: string,
    input: CreateReviewInput,
) {
    return tx.review.createMany({
        data: {
            bookingId,
            rating: input.rating,
            comment: input.comment,
        },

        skipDuplicates: true,
    });
}

export function findReview(
    tx: Prisma.TransactionClient,
    bookingId: string,
) {
    return tx.review.findUniqueOrThrow({
        where: { bookingId },
        select: reviewSelect,
    });
}

export function findReviewListing(
    tx: Prisma.TransactionClient,
    listingId: string,
) {
    return tx.listing.findUnique({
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

export function findListingReviews(
    tx: Prisma.TransactionClient,
    listingId: string,
    query: ListingReviewsQuery,
) {
    return tx.review.findMany({
        where: {
            booking: {
                listingId,
                status: "COMPLETED",
            },
        },

        orderBy: [
            { createdAt: "desc" },
            { bookingId: "desc" },
        ],

        ...getPaginationArgs(query),

        select: reviewSelect,
    });
}