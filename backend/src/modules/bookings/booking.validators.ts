import { z } from "zod";

import {
    BOOKING_STATUSES,
    BOOKING_ROLE_FILTERS,
    CONTACT_METHODS,
    TERMINAL_BOOKING_STATUSES,
    BOOKING_CLOSED_REASONS
} from "./booking.types.js";

import { dateOnlySchema } from "../listings/listing.validators.js";

import { paginationShape } from "../../utils/pagination.js";
import { inclusiveDays } from "../../utils/calendar-date.js";

// ====================
// Shared field schemas
// ====================

export const bookingStatusSchema = z.enum(BOOKING_STATUSES);

export const bookingClosedReasonSchema = z.enum(
    BOOKING_CLOSED_REASONS
);

export const bookingRoleFilterSchema = z.enum(
    BOOKING_ROLE_FILTERS
);

export const contactMethodsSchema = z
    .array(z.enum(CONTACT_METHODS))
    .min(1, "Select at least one contact method")
    .max(2)
    .refine(
        methods => new Set(methods).size === methods.length,
        "Contact methods must be unique"
    );

const booleanQuerySchema = z
    .enum(["true", "false"])
    .transform(value => value === "true");

const reasonSchema = z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine(value => !value.includes("\0"))
    .optional();

// ====================
// Booking parameters
// ====================

export const bookingParamsSchema = z.strictObject({
    bookingId: z.uuid(),
});

// ====================
// Create booking
// ====================

export const createBookingSchema = z
    .strictObject({
        listingId: z.uuid(),
        startDate: dateOnlySchema,
        endDate: dateOnlySchema,
        contactMethods: contactMethodsSchema,
    })
    .refine(
        ({ startDate, endDate }) => {
            const days = inclusiveDays(startDate, endDate);

            return days >= 1 && days <= 30;
        },
        {
            path: ["endDate"],
            message: "Rental duration must be between 1 and 30 inclusive days",
        }
    );

// ====================
// Booking retrieval
// ====================

export const bookingsQuerySchema = z
    .strictObject({
        role: bookingRoleFilterSchema.default("all"),
        status: bookingStatusSchema.optional(),
        overdue: booleanQuerySchema.optional(),
        history: booleanQuerySchema.optional(),

        ...paginationShape,
    })
    .refine(
        ({ overdue, status }) =>
            overdue !== true ||
            status === undefined ||
            status === "ACTIVE",
        {
            path: ["status"],
            message: "Overdue bookings must have ACTIVE status",
        }
    )
    .refine(
        ({ history, status }) =>
            history !== true ||
            status === undefined ||
            TERMINAL_BOOKING_STATUSES.some(
                terminalStatus => terminalStatus === status
            ),
        {
            path: ["status"],
            message: "History requires a terminal booking status",
        }
    )
    .refine(
        ({ history, overdue }) =>
            !(history === true && overdue === true),
        {
            path: ["overdue"],
            message: "History cannot contain overdue active bookings",
        }
    );

// ====================
// Booking commands
// ====================

export const approveBookingSchema = z.strictObject({
    contactMethods: contactMethodsSchema,
});

export const rejectBookingSchema = z.strictObject({
    reason: reasonSchema,
});

export const cancelBookingSchema = z.strictObject({
    reason: reasonSchema,
});


export const generateVerificationCodeBodySchema =
    z.strictObject({}).default({});

export const verifyVerificationCodeBodySchema =
    z.strictObject({
        code: z.string()
            .length(6)
            .regex(/^[0-9]{6}$/, {
                message: "Code must contain exactly six digits",
            }),
    });
