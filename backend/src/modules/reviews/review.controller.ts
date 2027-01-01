import type {
    Request,
    Response,
} from "express";

import {
    getAuthContext,
    getOptionalAuthContext,
} from "../auth/middleware/authenticate.middleware.js";

import {
    validateInput,
} from "../../utils/validate-input.js";

import {
    bookingParamsSchema,
} from "../bookings/booking.validators.js";

import {
    listingParamsSchema,
} from "../listings/listing.validators.js";

import {
    createReviewSchema,
    listingReviewsQuerySchema,
} from "./review.validators.js";

import {
    createReview,
    getListingReviews,
} from "./review.service.js";

// ====================
// Create review
// ====================

export async function createReviewController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const { bookingId } = validateInput(
        bookingParamsSchema,
        req.params,
        "params"
    );

    const input = validateInput(
        createReviewSchema,
        req.body,
        "body"
    );

    const review = await createReview(
        userId,
        bookingId,
        input
    );

    res.status(201).json({
        success: true,
        data: review,
    });
}

// ====================
// Get listing reviews
// ====================

export async function getListingReviewsController(
    req: Request,
    res: Response,
): Promise<void> {
    const { listingId } = validateInput(
        listingParamsSchema,
        req.params,
        "params"
    );

    const query = validateInput(
        listingReviewsQuerySchema,
        req.query,
        "query"
    );

    const auth = getOptionalAuthContext(res);

    const result = await getListingReviews(
        listingId,
        query,
        auth?.userId
    );

    res.status(200).json({
        success: true,
        ...result,
    });
}