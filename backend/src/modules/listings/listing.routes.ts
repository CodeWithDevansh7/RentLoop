import { Router } from "express";

import {
    requireAuthentication,
    requireOnboarding,
    requireSessionCsrf,
    getAuthContext,
    optionalAuthentication,
} from "../auth/middleware/authenticate.middleware.js";

import {
    requireTrustedOrigin,
} from "../auth/middleware/auth-request.middleware.js";

import {
    authenticatedWriteLimiter,
} from "../auth/middleware/authenticated-write-limit.middleware.js";

import {
    createRateLimiter,
} from "../../middleware/rate-limit.js";

import {
    requireNoQuery,
    requireNoBody,
    parseJsonBody,
} from "../../middleware/request-validation.js";

import {
    requireEditableListing,
    createListingController,
    updateListingController,
    replaceListingImagesController,
    browseListingsController,
    getListingController,
    changeListingStatusController,
    getListingAvailabilityController,
    blockListingDatesController,
    unblockListingDatesController
} from "./listing.controller.js";

import {
    getListingReviewsController,
} from "../reviews/review.controller.js";

const router = Router();

const listingUploadLimiter = createRateLimiter({
    windowMs: 10 * 60_000,
    limit: 10,

    keyGenerator: (_req, res) =>
        getAuthContext(res).userId,
});

// Browse marketplace
router.get(
    "/",

    optionalAuthentication,
    requireNoBody,

    browseListingsController
);

// Listing detail
router.get(
    "/:listingId",

    optionalAuthentication,
    requireNoQuery,
    requireNoBody,

    getListingController
);

router.get(
    "/:listingId/availability",

    optionalAuthentication,
    requireNoBody,

    getListingAvailabilityController
);

// Create listing
router.post(
    "/",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,
    listingUploadLimiter,

    requireNoQuery,

    createListingController
);

// Update listing
router.patch(
    "/:listingId",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,

    requireNoQuery,
    requireEditableListing,
    parseJsonBody,

    updateListingController
);

// Replace listing images
router.put(
    "/:listingId/images",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,
    listingUploadLimiter,

    requireNoQuery,
    requireEditableListing,

    replaceListingImagesController
);

router.patch(
    "/:listingId/status",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,

    requireNoQuery,
    parseJsonBody,

    changeListingStatusController
);

router.put(
    "/:listingId/blocks",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,

    requireNoQuery,
    parseJsonBody,

    blockListingDatesController
);

router.delete(
    "/:listingId/blocks",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,

    requireNoBody,

    unblockListingDatesController
);


router.get(
    "/:listingId/reviews",

    optionalAuthentication,
    requireNoBody,

    getListingReviewsController
);

export default router;