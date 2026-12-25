import { Router } from "express";
import { rateLimit } from "express-rate-limit";

import { AppError } from "../../utils/app-error.js";

import { googleSignIn } from "./auth.controller.js";

const router = Router();

const googleSignInLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,

    standardHeaders: "draft-8",
    legacyHeaders: false,

    handler: (_req, _res, next) => {
        next(
            new AppError(
                429,
                "RATE_LIMITED",
                "Too many sign-in attempts. Please try again later."
            )
        );
    },
});

router.get(
    "/google",
    googleSignInLimiter,
    googleSignIn
);

export default router;