import { Router } from "express";

import { createRateLimiter } from "../../middleware/rate-limit.js";

import {
    requireAuthentication,
    requireSessionCsrf,
    getAuthContext,
} from "../auth/middleware/authenticate.middleware.js";

import {
    requireTrustedOrigin,
} from "../auth/middleware/auth-request.middleware.js";

import {
    requireNoBody,
    requireNoQuery,
    parseJsonBody,
} from "../../middleware/request-validation.js";

import {
    getMe,
    updateMe,
} from "./user.controller.js";

const router = Router();

const profileWriteLimiter = createRateLimiter({
    windowMs: 60_000,
    limit: 60,

    keyGenerator: (_req, res) =>
        getAuthContext(res).userId,
});

router.get(
    "/me",

    requireAuthentication,
    requireNoQuery,
    requireNoBody,

    getMe
);

router.patch(
    "/me",

    requireAuthentication,
    requireTrustedOrigin,
    requireSessionCsrf,

    profileWriteLimiter,

    requireNoQuery,
    parseJsonBody,

    updateMe
);

export default router;