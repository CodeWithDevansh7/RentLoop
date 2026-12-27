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
    withListingMultipart,
} from "./listing.multipart.js";

import {
    createListingSchema,
    updateListingSchema,
    listingParamsSchema,
    browseListingsQuerySchema,
    myListingsQuerySchema,
    updateListingStatusSchema,
    availabilityQuerySchema
} from "./listing.validators.js";

import {
    galleryReplacementSchemaFor,
} from "./listing.media.validators.js";

import {
    createListing,
    updateListing,
    replaceListingImages,
    assertListingEditable,
    browseListings,
    getPublicListing,
    getMyListings,
    changeListingStatus
} from "./listing.service.js";

import {
    getListingAvailability,
    changeListingBlocks
} from "./listing.availability.service.js";

// ====================
// Ownership preflight
// ====================

export async function requireEditableListing(
    req: Request,
    res: Response,
    next: () => void,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const { listingId } = validateInput(
        listingParamsSchema,
        req.params,
        "params",
    );

    await assertListingEditable(
        userId,
        listingId,
    );

    next();
}

// ====================
// POST /listings
// ====================

export const createListingController =
    withListingMultipart(
        async (_req, res, payload) => {
            const { userId } = getAuthContext(res);

            const input = validateInput(
                createListingSchema,
                payload.data,
                "body",
            );

            const listing = await createListing(
                userId,
                input,
                payload,
            );

            res.location(
                `/api/v1/listings/${listing.id}`,
            );

            res.status(201).json({
                success: true,
                data: listing,
            });
        },
    );

// ====================
// PATCH /listings/:listingId
// ====================

export async function updateListingController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const { listingId } = validateInput(
        listingParamsSchema,
        req.params,
        "params",
    );

    const input = validateInput(
        updateListingSchema,
        req.body,
        "body",
    );

    const listing = await updateListing(
        userId,
        listingId,
        input,
    );

    res.status(200).json({
        success: true,
        data: listing,
    });
}

// ====================
// PUT /listings/:listingId/images
// ====================

export const replaceListingImagesController =
    withListingMultipart(
        async (req, res, payload) => {
            const { userId } = getAuthContext(res);

            const { listingId } = validateInput(
                listingParamsSchema,
                req.params,
                "params",
            );

            const input = validateInput(
                galleryReplacementSchemaFor(
                    payload.files.length,
                ),
                payload.data,
                "body",
            );

            const listing = await replaceListingImages(
                userId,
                listingId,
                input,
                payload,
            );

            res.status(200).json({
                success: true,
                data: listing,
            });
        },
    );

export async function browseListingsController(
    req: Request,
    res: Response,
): Promise<void> {
    const query = validateInput(
        browseListingsQuerySchema,
        req.query,
        "query"
    );

    const auth = getOptionalAuthContext(res);

    const result = await browseListings(
        query,
        auth?.collegeId
    );

    res.status(200).json({
        success: true,
        ...result,
    });
}

export async function getListingController(
    req: Request,
    res: Response,
): Promise<void> {
    const { listingId } = validateInput(
        listingParamsSchema,
        req.params,
        "params"
    );

    const auth = getOptionalAuthContext(res);

    const listing = await getPublicListing(
        listingId,
        auth?.userId
    );

    res.status(200).json({
        success: true,
        data: listing,
    });
}

export async function getMyListingsController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const query = validateInput(
        myListingsQuerySchema,
        req.query,
        "query"
    );

    const result = await getMyListings(
        userId,
        query
    );

    res.status(200).json({
        success: true,
        ...result,
    });
}


export async function changeListingStatusController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const { listingId } = validateInput(
        listingParamsSchema,
        req.params,
        "params"
    );

    const { status } = validateInput(
        updateListingStatusSchema,
        req.body,
        "body"
    );

    const result = await changeListingStatus(
        userId,
        listingId,
        status
    );

    res.status(200).json({
        success: true,
        data: result,
    });
}

export async function getListingAvailabilityController(
    req: Request,
    res: Response,
): Promise<void> {
    const { listingId } = validateInput(
        listingParamsSchema,
        req.params,
        "params"
    );

    const { startDate, endDate } = validateInput(
        availabilityQuerySchema,
        req.query,
        "query"
    );

    const result = await getListingAvailability(
        listingId,
        startDate,
        endDate,
        getOptionalAuthContext(res)?.userId
    );

    res.status(200).json({
        success: true,
        data: result,
    });
}

export async function blockListingDatesController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const { listingId } = validateInput(
        listingParamsSchema, req.params, "params"
    );

    const { startDate, endDate } = validateInput(
        availabilityQuerySchema, req.body, "body"
    );

    const result = await changeListingBlocks(
        userId, listingId, startDate, endDate, "block"
    );

    res.status(200).json({
        success: true,
        data: result,
    });
}

export async function unblockListingDatesController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const { listingId } = validateInput(
        listingParamsSchema, req.params, "params"
    );

    const { startDate, endDate } = validateInput(
        availabilityQuerySchema, req.query, "query"
    );

    const result = await changeListingBlocks(
        userId, listingId, startDate, endDate, "unblock"
    );

    res.status(200).json({
        success: true,
        data: result,
    });
}