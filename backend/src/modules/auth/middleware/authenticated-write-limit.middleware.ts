import {
    createRateLimiter,
} from "../../../middleware/rate-limit.js";

import {
    getAuthContext,
} from "./authenticate.middleware.js";

export const authenticatedWriteLimiter =
    createRateLimiter({
        windowMs: 60_000,
        limit: 60,

        keyGenerator: (_req, res) =>
            getAuthContext(res).userId,
    });