import { Router } from "express";

import { createRateLimiter } from "../../middleware/rate-limit.js";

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
    requireNoAuthBody,
} from "./middleware/auth-request.middleware.js";

import {
    getSession,
    prepareLogoutRequest,
    getPreparedLogout,
    logout,
} from "./session.controller.js";

const router = Router();

// OAuth rate limiting

function createOAuthRateLimiter() {
    return createRateLimiter({
        windowMs: 15 * 60_000,
        limit: 30,
    });
}

// Refresh rate limiting

const refreshIpLimiter = createRateLimiter({
    windowMs: 60_000,
    limit: 30,
});

const refreshSessionLimiter = createRateLimiter({
    windowMs: 60_000,
    limit: 10,

    keyGenerator: (_req, res) =>
        getPreparedRefresh(res).sessionId,
});

// Session probe rate limiting

const sessionProbeLimiter = createRateLimiter({
    windowMs: 60_000,
    limit: 60,
});

// Logout rate limiting

const logoutIpLimiter = createRateLimiter({
    windowMs: 60_000,
    limit: 30,
});

const logoutSessionLimiter = createRateLimiter({
    windowMs: 60_000,
    limit: 10,

    skip: (_req, res) =>
        getPreparedLogout(res) === null,

    keyGenerator: (_req, res) => {
        const context = getPreparedLogout(res);

        if (!context) {
            throw new Error("Missing logout session");
        }

        return context.sessionId;
    },
});

// Google OAuth routes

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

// Refresh route

router.post(
    "/refresh",

    refreshIpLimiter,
    requireTrustedOrigin,
    requireEmptyAuthRequest,
    prepareRefreshRequest,
    refreshSessionLimiter,

    refreshSession
);

// Session probe route

router.get(
    "/session",

    sessionProbeLimiter,
    requireNoAuthBody,

    getSession
);

// Logout route

router.post(
    "/logout",

    logoutIpLimiter,
    requireTrustedOrigin,
    requireNoAuthBody,
    prepareLogoutRequest,
    logoutSessionLimiter,

    logout
);

export default router;