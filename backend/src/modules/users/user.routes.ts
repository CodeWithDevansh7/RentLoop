import { Router } from "express";

import {
    requireAuthentication,
    requireOnboarding,
    requireSessionCsrf,
} from "../auth/middleware/authenticate.middleware.js";

import {
    requireTrustedOrigin,
} from "../auth/middleware/auth-request.middleware.js";

import {
    authenticatedWriteLimiter,
} from "../auth/middleware/authenticated-write-limit.middleware.js";

import {
    requireNoBody,
    requireNoQuery,
    parseJsonBody,
} from "../../middleware/request-validation.js";

import {
    getMe,
    updateMe,
} from "./user.controller.js";

import {
    getMyListingsController,
} from "../listings/listing.controller.js";

const router = Router();

router.get(
    "/me",

    requireAuthentication,
    requireNoQuery,
    requireNoBody,

    getMe
);

router.get(
    "/me/listings",

    requireAuthentication,
    requireOnboarding,
    requireNoBody,

    getMyListingsController
);

router.patch(
    "/me",

    requireAuthentication,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,

    requireNoQuery,
    parseJsonBody,

    updateMe
);

export default router;