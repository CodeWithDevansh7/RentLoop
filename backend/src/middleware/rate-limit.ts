import { rateLimit } from "express-rate-limit";
import type { Options } from "express-rate-limit";

import { AppError } from "../utils/app-error.js";
import { BoundedRateLimitStore } from
    "../utils/bounded-rate-limit-store.js";

type RateLimiterConfig = {
    windowMs: number;
    limit: number;
    maxKeys?: number;
} & Partial<Pick<Options, "keyGenerator" | "skip">>;

export function createRateLimiter(
    config: RateLimiterConfig
) {
    const {
        windowMs,
        limit,
        maxKeys = 10_000,
        ...options
    } = config;

    return rateLimit({
        ...options,
        windowMs,
        limit,

        store: new BoundedRateLimitStore(
            windowMs,
            limit,
            maxKeys
        ),

        standardHeaders: "draft-8",
        legacyHeaders: false,
        passOnStoreError: false,

        handler: (_req, _res, next) => {
            next(
                new AppError(
                    429,
                    "RATE_LIMITED",
                    "Too many requests. Please try again later."
                )
            );
        }
    });
}

export const apiIpLimiter = createRateLimiter({
    windowMs: 60_000,
    limit: 300
});