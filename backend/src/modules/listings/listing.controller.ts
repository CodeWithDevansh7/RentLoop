import type {
    Request,
    Response,
} from "express";

import {
    getAuthContext,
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
} from "./listing.validators.js";

import {
    galleryReplacementSchemaFor,
} from "./listing.media.validators.js";

import {
    createListing,
    updateListing,
    replaceListingImages,
    assertListingEditable,
} from "./listing.service.js";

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