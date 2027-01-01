import type {
    ListingImage,
    ListingReview,
    ListingStatus,
    PublicUser,
} from "../listings/listing.types";

export const BOOKING_STATUSES = [
    "PENDING",
    "CONFIRMED",
    "ACTIVE",
    "COMPLETED",
    "REJECTED",
    "CANCELLED",
    "EXPIRED",
] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];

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

export type BookingClosedReason = (typeof BOOKING_CLOSED_REASONS)[number];

export const CONTACT_METHODS = ["EMAIL", "PHONE"] as const;

export type ContactMethod = (typeof CONTACT_METHODS)[number];

export const BOOKING_ROLES = ["LENDER", "BORROWER"] as const;

export type BookingRole = (typeof BOOKING_ROLES)[number];

export const BOOKING_ROLE_FILTERS = ["borrower", "lender", "all"] as const;

export type BookingRoleFilter = (typeof BOOKING_ROLE_FILTERS)[number];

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

export type BookingAction = (typeof BOOKING_ACTIONS)[number];

export interface SharedContact {
    email: string | null;
    phone: string | null;
}

export interface BookingListingSummary {
    id: string;
    title: string;
    coverImage: ListingImage | null;
    status: ListingStatus;
    preferredPickupLocation: string;
}

export interface BookingSummary {
    id: string;
    listing: BookingListingSummary;
    lender: PublicUser;
    borrower: PublicUser;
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

export interface BookingDetail extends BookingSummary {
    otherPartyContact: SharedContact | null;
    allowedActions: BookingAction[];
    reviewed: boolean;
}

export interface CreateBookingInput {
    listingId: string;
    startDate: string;
    endDate: string;
    contactMethods: ContactMethod[];
}

export interface GetBookingsParams {
    role?: BookingRoleFilter;
    status?: BookingStatus;
    overdue?: boolean;
    history?: boolean;
    page?: number;
    limit?: number;
}

export interface ApproveBookingInput {
    contactMethods: ContactMethod[];
}

export interface RejectBookingInput {
    reason?: string;
}

export interface CancelBookingInput {
    reason?: string;
}

export const VERIFICATION_OPERATIONS = ["HANDOVER", "RETURN"] as const;

export type VerificationOperation = (typeof VERIFICATION_OPERATIONS)[number];

export interface GeneratedVerificationCodeDto {
    operation: VerificationOperation;
    code: string;
    expiresAt: string;
}

export interface VerifyVerificationCodeInput {
    code: string;
}

export interface CreateReviewInput {
    rating: number;
    comment?: string | null;
}

export type ReviewDto = ListingReview;
