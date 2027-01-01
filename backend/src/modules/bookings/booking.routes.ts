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
    parseOptionalJsonBody,
    requireNoBody,
} from "../../middleware/request-validation.js";

import {
    createBookingController,
    getBookingsController,
    getBookingDetailController,
    approveBookingController,
    rejectBookingController,
    cancelBookingController,
    generateHandoverCodeController,
    verifyHandoverCodeController,
    generateReturnCodeController,
    verifyReturnCodeController,
} from "./booking.controller.js";

import {
    createReviewController,
} from "../reviews/review.controller.js";

const router = Router();

const bookingCreationLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    limit: 15,

    keyGenerator: (_req, res) =>
        getAuthContext(res).userId,
});

// Shared by handover and return generation.

const verificationGenerationUserLimiter =
    createRateLimiter({
        windowMs: 10 * 60_000,
        limit: 10,

        keyGenerator: (_req, res) =>
            getAuthContext(res).userId,
    });

const verificationGenerationIpLimiter =
    createRateLimiter({
        windowMs: 10 * 60_000,
        limit: 30,
    });


// Shared by handover and return verification.

const verificationUserLimiter =
    createRateLimiter({
        windowMs: 10 * 60_000,
        limit: 20,

        keyGenerator: (_req, res) =>
            getAuthContext(res).userId,
    });

const verificationIpLimiter =
    createRateLimiter({
        windowMs: 10 * 60_000,
        limit: 60,
    });

// ====================
// Create booking
// ====================

router.post(
    "/",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,
    bookingCreationLimiter,

    requireNoQuery,
    parseJsonBody,

    createBookingController
);

// ====================
// Get own bookings
// ====================

router.get(
    "/",

    requireAuthentication,
    requireOnboarding,
    requireNoBody,

    getBookingsController
);

// ====================
// Get booking detail
// ====================

router.get(
    "/:bookingId",

    requireAuthentication,
    requireOnboarding,
    requireNoQuery,
    requireNoBody,

    getBookingDetailController
);

router.post(
    "/:bookingId/approve",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,

    requireNoQuery,
    parseJsonBody,

    approveBookingController
);

router.post(
    "/:bookingId/reject",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,

    requireNoQuery,
    parseJsonBody,

    rejectBookingController
);

router.post(
    "/:bookingId/cancel",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,

    requireNoQuery,
    parseJsonBody,

    cancelBookingController
);

// ====================
// Generate handover code
// ====================

router.post(
    "/:bookingId/handover/code",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,
    verificationGenerationUserLimiter,
    verificationGenerationIpLimiter,

    requireNoQuery,
    parseOptionalJsonBody,

    generateHandoverCodeController
);

// ====================
// Verify handover code
// ====================

router.post(
    "/:bookingId/handover/verify",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,
    verificationUserLimiter,
    verificationIpLimiter,

    requireNoQuery,
    parseJsonBody,

    verifyHandoverCodeController
);

// ====================
// Generate return code
// ====================

router.post(
    "/:bookingId/return/code",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,
    verificationGenerationUserLimiter,
    verificationGenerationIpLimiter,

    requireNoQuery,
    parseOptionalJsonBody,

    generateReturnCodeController
);

// ====================
// Verify return code
// ====================

router.post(
    "/:bookingId/return/verify",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,
    verificationUserLimiter,
    verificationIpLimiter,

    requireNoQuery,
    parseJsonBody,

    verifyReturnCodeController
);


router.post(
    "/:bookingId/review",

    requireAuthentication,
    requireOnboarding,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,

    requireNoQuery,
    parseJsonBody,

    createReviewController
);

export default router;