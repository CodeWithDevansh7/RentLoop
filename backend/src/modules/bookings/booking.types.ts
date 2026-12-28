import type { z } from "zod";

import type {
    bookingParamsSchema,
    createBookingSchema,
    bookingsQuerySchema,
    approveBookingSchema,
    rejectBookingSchema,
    cancelBookingSchema,
    verifyVerificationCodeBodySchema,
} from "./booking.validators.js";

import type {
    PublicUserDto,
    ListingImageDto,
    ListingStatus,
} from "../listings/listing.types.js";

export const BOOKING_STATUSES = [
    "PENDING",
    "CONFIRMED",
    "ACTIVE",
    "COMPLETED",
    "REJECTED",
    "CANCELLED",
    "EXPIRED",
] as const;

export type BookingStatus =
    (typeof BOOKING_STATUSES)[number];

export const BOOKING_CLOSED_REASONS = [
    "MANUAL_REJECTION",
    "BOOKING_CONFLICT",
    "LENDER_BLOCKED",
    "LISTING_PAUSED",
    "LISTING_ARCHIVED",
    "PENDING_EXPIRED",
    "NO_SHOW",
    "CANCELLED",
] as const;

export type BookingClosedReason =
    (typeof BOOKING_CLOSED_REASONS)[number];

export const CONTACT_METHODS = [
    "EMAIL",
    "PHONE",
] as const;

export type ContactMethod =
    (typeof CONTACT_METHODS)[number];

export const BOOKING_ROLES = [
    "LENDER",
    "BORROWER",
] as const;

export type BookingRole =
    (typeof BOOKING_ROLES)[number];

export const BOOKING_ROLE_FILTERS = [
    "borrower",
    "lender",
    "all",
] as const;

export type BookingRoleFilter =
    (typeof BOOKING_ROLE_FILTERS)[number];

export const TERMINAL_BOOKING_STATUSES = [
    "COMPLETED",
    "REJECTED",
    "CANCELLED",
    "EXPIRED",
] as const satisfies readonly BookingStatus[];

export const BOOKING_ACTIONS = [
    "APPROVE",
    "REJECT",
    "CANCEL",
    "GENERATE_HANDOVER",
    "VERIFY_HANDOVER",
    "GENERATE_RETURN",
    "VERIFY_RETURN",
    "REVIEW",
] as const;

export type BookingAction =
    (typeof BOOKING_ACTIONS)[number];

export type SharedContact = {
    email: string | null;
    phone: string | null;
};


// ====================
// Validated request DTOs
// ====================

export type BookingParams = z.infer<
    typeof bookingParamsSchema
>;

export type CreateBookingInput = z.infer<
    typeof createBookingSchema
>;

export type BookingsQuery = z.infer<
    typeof bookingsQuerySchema
>;

export type ApproveBookingInput = z.infer<
    typeof approveBookingSchema
>;

export type RejectBookingInput = z.infer<
    typeof rejectBookingSchema
>;

export type CancelBookingInput = z.infer<
    typeof cancelBookingSchema
>;

// ====================
// Response DTOs
// ====================

export interface BookingListingDto {
    id: string;
    title: string;
    coverImage: ListingImageDto | null;
    status: ListingStatus;
    preferredPickupLocation: string;
}

export interface BookingSummaryDto {
    id: string;

    listing: BookingListingDto;
    lender: PublicUserDto;
    borrower: PublicUserDto;

    myRole: BookingRole;

    startDate: string;
    endDate: string;
    durationDays: number;

    dailyPrice: string;
    totalPrice: string;
    currency: "INR";

    status: BookingStatus;
    overdue: boolean;

    createdAt: string;
    pendingExpiresAt: string;
    noShowExpiresAt: string;

    approvedAt: string | null;
    actualHandoverAt: string | null;
    actualReturnAt: string | null;

    closedAt: string | null;
    closedReason: BookingClosedReason | null;

    reasonDetail: string | null;
    cancelledBy: string | null;
}

export interface BookingDetailDto extends BookingSummaryDto {
    otherPartyContact: SharedContact | null;
    allowedActions: BookingAction[];
    reviewed: boolean;
}

export type VerifyVerificationCodeInput = z.infer<
    typeof verifyVerificationCodeBodySchema
>;

export type VerificationOperation = "HANDOVER" | "RETURN";

export interface GeneratedVerificationCodeDto {
    operation: VerificationOperation;
    code: string;
    expiresAt: string;
}