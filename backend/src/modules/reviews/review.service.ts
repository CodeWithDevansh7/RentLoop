import prisma from "../../db/prisma.js";

import { AppError } from "../../utils/app-error.js";

import {
    runListingTransaction,
    runListingRead,
    lockListing,
} from "../listings/listing.transaction.js";

import {
    findParticipantBookingIdentity,
} from "../bookings/booking.repository.js";

import {
    findReviewBooking,
    insertReview,
    findReview,
    findReviewListing,
    findListingReviews,
} from "./review.repository.js";

import type {
    ReviewRecord,
} from "./review.repository.js";

import type {
    CreateReviewInput,
    ListingReviewsQuery,
} from "./review.validators.js";

import {
    getPageResult,
} from "../../utils/pagination.js";


export function mapReview(review: ReviewRecord) {
    return {
        bookingId: review.bookingId,
        author: review.booking.borrower,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt.toISOString(),
    };
}

export async function createReview(
    userId: string,
    bookingId: string,
    input: CreateReviewInput,
) {
    // Preflight authorization.

    const identity = await findParticipantBookingIdentity(
        prisma,
        userId,
        bookingId
    );

    if (!identity) {
        throw new AppError(
            404,
            "NOT_FOUND",
            "Booking not found"
        );
    }

    if (
        identity.borrowerId !== userId ||
        identity.listing.ownerId === userId
    ) {
        throw new AppError(
            403,
            "FORBIDDEN",
            "Only the borrower can review this rental"
        );
    }

    const { listingId } = identity;

    return runListingTransaction(async tx => {
        // Stable listing lock.

        if (!await lockListing(tx, listingId)) {
            throw new AppError(
                404,
                "NOT_FOUND",
                "Listing not found"
            );
        }

        // Fresh read after acquiring the lock.

        const booking = await findReviewBooking(
            tx,
            userId,
            bookingId,
            listingId
        );

        if (!booking) {
            throw new AppError(
                404,
                "NOT_FOUND",
                "Booking not found"
            );
        }

        if (
            booking.borrowerId !== userId ||
            booking.listing.ownerId === userId
        ) {
            throw new AppError(
                403,
                "FORBIDDEN",
                "Only the borrower can review this rental"
            );
        }

        if (booking.status !== "COMPLETED") {
            throw new AppError(
                409,
                "INVALID_STATE",
                "Only completed rentals can be reviewed"
            );
        }

        const result = await insertReview(
            tx,
            bookingId,
            input
        );

        if (result.count !== 1) {
            throw new AppError(
                409,
                "DUPLICATE_REVIEW",
                "This rental has already been reviewed"
            );
        }

        const review = await findReview(tx, bookingId);

        return mapReview(review);
    });
}


export function getListingReviews(
    listingId: string,
    query: ListingReviewsQuery,
    userId?: string,
) {
    return runListingRead(async tx => {
        const listing = await findReviewListing(
            tx,
            listingId
        );

        if (
            !listing ||
            (
                listing.status !== "PUBLISHED" &&
                listing.ownerId !== userId
            )
        ) {
            throw new AppError(
                404,
                "NOT_FOUND",
                "Listing not found"
            );
        }

        const reviews = await findListingReviews(
            tx,
            listingId,
            query
        );

        return getPageResult(
            reviews.map(mapReview),
            query
        );
    });
}