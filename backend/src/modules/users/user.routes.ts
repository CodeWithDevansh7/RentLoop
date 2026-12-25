import { Router } from "express";
import { rateLimit } from "express-rate-limit";

import { AppError } from "../../utils/app-error.js";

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

const profileWriteLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,

    standardHeaders: "draft-8",
    legacyHeaders: false,

    keyGenerator: (_req, res) =>
        getAuthContext(res).userId,

    handler: (_req, _res, next) => {
        next(
            new AppError(
                429,
                "RATE_LIMITED",
                "Too many profile update requests"
            )
        );
    },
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