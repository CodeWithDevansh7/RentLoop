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
    bookingsQuerySchema,
    bookingParamsSchema,
    approveBookingSchema,
    rejectBookingSchema,
    cancelBookingSchema,
} from "./booking.validators.js";

import {
    createBooking,
    getBookings,
    getBookingDetail,
    approveBooking,
    rejectBooking,
    cancelBooking,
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
// ====================
// GET /bookings
// ====================

export async function getBookingsController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const query = validateInput(
        bookingsQuerySchema,
        req.query,
        "query"
    );

    const result = await getBookings(
        userId,
        query
    );

    res.status(200).json({
        success: true,
        ...result,
    });
}

// ====================
// GET /bookings/:bookingId
// ====================

export async function getBookingDetailController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const { bookingId } = validateInput(
        bookingParamsSchema,
        req.params,
        "params"
    );

    const booking = await getBookingDetail(
        userId,
        bookingId
    );

    res.status(200).json({
        success: true,
        data: booking,
    });
}

// ====================
// POST /bookings/:bookingId/approve
// ====================

export async function approveBookingController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const { bookingId } = validateInput(
        bookingParamsSchema,
        req.params,
        "params"
    );

    const input = validateInput(
        approveBookingSchema,
        req.body,
        "body"
    );

    const booking = await approveBooking(
        userId,
        bookingId,
        input
    );

    res.status(200).json({
        success: true,
        data: booking,
    });
}

// ====================
// POST /bookings/:bookingId/reject
// ====================

export async function rejectBookingController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const { bookingId } = validateInput(
        bookingParamsSchema,
        req.params,
        "params"
    );

    const input = validateInput(
        rejectBookingSchema,
        req.body,
        "body"
    );

    const booking = await rejectBooking(
        userId,
        bookingId,
        input
    );

    res.status(200).json({
        success: true,
        data: booking,
    });
}

// ====================
// POST /bookings/:bookingId/cancel
// ====================

export async function cancelBookingController(
    req: Request,
    res: Response,
): Promise<void> {
    const { userId } = getAuthContext(res);

    const { bookingId } = validateInput(
        bookingParamsSchema,
        req.params,
        "params"
    );

    const input = validateInput(
        cancelBookingSchema,
        req.body,
        "body"
    );

    const booking = await cancelBooking(
        userId,
        bookingId,
        input
    );

    res.status(200).json({
        success: true,
        data: booking,
    });
}