import { Router } from "express";

import {
    requireAuthentication,
    requireOnboarding,
    requireSessionCsrf,
    getAuthContext,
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
    parseJsonBody,
} from "../../middleware/request-validation.js";

import {
    requireEditableListing,
    createListingController,
    updateListingController,
    replaceListingImagesController,
} from "./listing.controller.js";

const router = Router();

const listingUploadLimiter = createRateLimiter({
    windowMs: 10 * 60_000,
    limit: 10,

    keyGenerator: (_req, res) =>
        getAuthContext(res).userId,
});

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

export default router;