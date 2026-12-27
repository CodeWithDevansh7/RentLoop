import type {
    Request,
    Response,
} from "express";

import {
    getAuthContext,
} from "../auth/middleware/authenticate.middleware.js";

import {
    validateInput,
} from "../../utils/validate-input.js";

import {
    createBookingSchema,
} from "./booking.validators.js";

import {
    createBooking,
} from "./booking.service.js";

// ====================
// POST /bookings
// ====================

export async function createBookingController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const input = validateInput(
        createBookingSchema,
        req.body,
        "body"
    );

    const booking = await createBooking(
        userId,
        input
    );

    res.location(
        `/api/v1/bookings/${booking.id}`
    );

    res.status(201).json({
        success: true,
        data: booking,
    });
}