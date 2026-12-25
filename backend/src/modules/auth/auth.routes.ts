import { Router } from "express";
import { rateLimit } from "express-rate-limit";

import { AppError } from "../../utils/app-error.js";

import {
    googleSignIn,
    googleCallback,
} from "./auth.controller.js";

import {
    authCookieService,
} from "./auth.dependencies.js";

import {
    prepareRefreshRequest,
    refreshSession,
    getPreparedRefresh,
} from "./refresh.controller.js";

import {
    requireTrustedOrigin,
    requireEmptyAuthRequest,
} from "./middleware/auth-request.middleware.js";

const router = Router();

function createOAuthRateLimiter() {
    return rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 30,

        standardHeaders: "draft-8",
        legacyHeaders: false,

        handler: (_req, _res, next) => {
            next(
                new AppError(
                    429,
                    "RATE_LIMITED",
                    "Too many authentication attempts. Please try again later."
                )
            );
        },
    });
}

const refreshIpLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,

    standardHeaders: "draft-8",
    legacyHeaders: false,

    handler: (_req, _res, next) => {
        next(
            new AppError(
                429,
                "RATE_LIMITED",
                "Too many refresh requests"
            )
        );
    },
});

const refreshSessionLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,

    standardHeaders: "draft-8",
    legacyHeaders: false,

    keyGenerator: (_req, res) => {
        return getPreparedRefresh(res).sessionId;
    },

    handler: (_req, _res, next) => {
        next(
            new AppError(
                429,
                "RATE_LIMITED",
                "Too many refresh requests for this session"
            )
        );
    },
});

router.get(
    "/google",
    createOAuthRateLimiter(),
    googleSignIn
);

router.get(
    "/google/callback",

    (_req, res, next) => {
        res.setHeader(
            "Referrer-Policy",
            "no-referrer"
        );

        authCookieService.clearOAuthFlowCookie(res);

        next();
    },

    createOAuthRateLimiter(),

    googleCallback
);

router.post(
    "/refresh",

    refreshIpLimiter,

    requireTrustedOrigin,

    requireEmptyAuthRequest,

    prepareRefreshRequest,

    refreshSessionLimiter,

    refreshSession
);


export default router;