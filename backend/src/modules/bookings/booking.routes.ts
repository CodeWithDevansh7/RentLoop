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
    requireNoBody
} from "../../middleware/request-validation.js";

import {
    createBookingController,
    getBookingsController,
    getBookingDetailController,
    approveBookingController,
    rejectBookingController,
    cancelBookingController,
} from "./booking.controller.js";

const router = Router();

const bookingCreationLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    limit: 15,

    keyGenerator: (_req, res) =>
        getAuthContext(res).userId,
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

export default router;