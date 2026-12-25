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

export default router;