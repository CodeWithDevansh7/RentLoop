import { ApiError, SessionEndedError } from "../auth/auth-client";
import type { AvailabilityCalendarDay } from "../listings/listing.types";
import {
    inclusiveDays,
    isValidIsoDate,
} from "../listings/listing-utils";
import type {
    ApproveBookingInput,
    BookingAction,
    BookingClosedReason,
    BookingRole,
    BookingRoleFilter,
    BookingStatus,
    CancelBookingInput,
    ContactMethod,
    CreateBookingInput,
    CreateReviewInput,
    RejectBookingInput,
    SharedContact,
} from "./booking.types";
import {
    BOOKING_ROLE_FILTERS,
    BOOKING_STATUSES,
    TERMINAL_BOOKING_STATUSES,
} from "./booking.types";

export const GLOBAL_MAX_RENTAL_DAYS = 30;
export const BOOKINGS_DEFAULT_LIMIT = 20;
export const BOOKINGS_MAX_LIMIT = 50;
export const BOOKINGS_MAX_PAGE = 1000;
export const MAX_BOOKING_REASON_LENGTH = 500;
export const MAX_REVIEW_COMMENT_LENGTH = 1000;
export const VERIFICATION_CODE_LENGTH = 6;

const VERIFICATION_CODE_PATTERN = /^[0-9]{6}$/;

export function isValidVerificationCode(code: string): boolean {
    return typeof code === "string" && VERIFICATION_CODE_PATTERN.test(code);
}

export function validateVerificationCode(code: string): string | null {
    if (!isValidVerificationCode(code)) {
        return "Verification code must be exactly 6 digits.";
    }

    return null;
}

export function getVerificationCodeRemainingSeconds(
    expiresAt: string,
    nowMs = Date.now()
): number {
    const expiryMs = Date.parse(expiresAt);
    if (!Number.isFinite(expiryMs)) {
        return 0;
    }

    return Math.max(0, Math.ceil((expiryMs - nowMs) / 1000));
}

export function isVerificationCodeExpired(
    expiresAt: string,
    nowMs = Date.now()
): boolean {
    return getVerificationCodeRemainingSeconds(expiresAt, nowMs) === 0;
}

export function formatRetryAfterSeconds(seconds: number): string {
    const safeSeconds = Math.max(0, Math.ceil(seconds));

    if (safeSeconds < 60) {
        return `${safeSeconds} ${safeSeconds === 1 ? "second" : "seconds"}`;
    }

    const minutes = Math.floor(safeSeconds / 60);
    const remainder = safeSeconds % 60;

    if (remainder === 0) {
        return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
    }

    return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ${remainder} ${remainder === 1 ? "second" : "seconds"}`;
}

export const BOOKING_CANCEL_REASON_PRESETS = [
    "Emergency",
    "Obtained elsewhere",
    "No longer needed",
    "Schedule conflict",
    "Item unavailable or damaged",
] as const;

export interface VisibleBookingActions {
    canApprove: boolean;
    canReject: boolean;
    canCancel: boolean;
    canGenerateHandover: boolean;
    canVerifyHandover: boolean;
    canGenerateReturn: boolean;
    canVerifyReturn: boolean;
}

export function getVisibleBookingActions(
    allowedActions: BookingAction[]
): VisibleBookingActions {
    return {
        canApprove: allowedActions.includes("APPROVE"),
        canReject: allowedActions.includes("REJECT"),
        canCancel: allowedActions.includes("CANCEL"),
        canGenerateHandover: allowedActions.includes("GENERATE_HANDOVER"),
        canVerifyHandover: allowedActions.includes("VERIFY_HANDOVER"),
        canGenerateReturn: allowedActions.includes("GENERATE_RETURN"),
        canVerifyReturn: allowedActions.includes("VERIFY_RETURN"),
    };
}

export function formatCountdown(seconds: number): string {
    const safe = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;

    return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function validateBookingReason(
    raw: string,
    required: boolean
): string | null {
    const trimmed = raw.trim();

    if (required && !trimmed) {
        return "A reason is required for this action.";
    }

    if (trimmed.length > MAX_BOOKING_REASON_LENGTH) {
        return `Reason must be at most ${MAX_BOOKING_REASON_LENGTH} characters.`;
    }

    if (trimmed.includes("\0")) {
        return "Reason contains an invalid character.";
    }

    return null;
}

export function buildApproveBookingPayload(
    contactMethods: ContactMethod[]
): ApproveBookingInput {
    return {
        contactMethods: [...contactMethods],
    };
}

export function buildRejectBookingPayload(
    reason?: string
): RejectBookingInput {
    const trimmed = reason?.trim() ?? "";
    return trimmed ? { reason: trimmed } : {};
}

export function buildCancelBookingPayload(
    reason?: string
): CancelBookingInput {
    const trimmed = reason?.trim() ?? "";
    return trimmed ? { reason: trimmed } : {};
}

export function canSubmitReview(booking: {
    allowedActions: BookingAction[];
    reviewed: boolean;
}): boolean {
    return booking.allowedActions.includes("REVIEW") && !booking.reviewed;
}

export function validateReviewInput(
    rating: number | null,
    comment: string
): string | null {
    if (
        rating === null ||
        !Number.isInteger(rating) ||
        rating < 1 ||
        rating > 5
    ) {
        return "Please select a rating from 1 to 5 stars.";
    }

    const trimmed = comment.trim();

    if (trimmed.length > MAX_REVIEW_COMMENT_LENGTH) {
        return `Comment must be at most ${MAX_REVIEW_COMMENT_LENGTH} characters.`;
    }

    if (trimmed.includes("\0")) {
        return "Comment contains an invalid character.";
    }

    return null;
}

export function buildCreateReviewPayload(
    rating: number,
    comment?: string
): CreateReviewInput {
    const trimmed = comment?.trim() ?? "";

    return trimmed ? { rating, comment: trimmed } : { rating };
}

const CONFLICT_OR_STATE_ERROR_CODES = new Set([
    "BOOKING_CONFLICT",
    "BOOKING_EXPIRED",
    "INVALID_STATE",
    "LISTING_UNAVAILABLE",
    "CONTACT_CHANGED",
    "CONTACT_UNAVAILABLE",
    "ACTIVE_RENTAL_EXISTS",
    "TURNOVER_UNAVAILABLE",
]);

export function shouldRefreshBookingAfterError(error: unknown): boolean {
    if (error instanceof SessionEndedError) {
        return false;
    }

    if (!(error instanceof ApiError)) {
        return true;
    }

    return (
        error.status >= 500 ||
        CONFLICT_OR_STATE_ERROR_CODES.has(error.code)
    );
}

const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
    PENDING: "Pending",
    CONFIRMED: "Confirmed",
    ACTIVE: "Active",
    COMPLETED: "Completed",
    REJECTED: "Rejected",
    CANCELLED: "Cancelled",
    EXPIRED: "Expired",
};

const BOOKING_CLOSED_REASON_LABELS: Record<BookingClosedReason, string> = {
    MANUAL_REJECTION: "Manually rejected by lender",
    BOOKING_CONFLICT: "Dates booked by another renter",
    LENDER_BLOCKED: "Dates blocked by lender",
    LISTING_PAUSED: "Listing was paused",
    LISTING_ARCHIVED: "Listing was archived",
    PENDING_EXPIRED: "Approval deadline passed",
    NO_SHOW: "Pickup deadline passed (no-show)",
    CANCELLED: "Cancelled before handover",
};

export const BOOKING_STATUS_BADGE_CLASS: Record<BookingStatus, string> = {
    PENDING:
        "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
    CONFIRMED:
        "border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200",
    ACTIVE:
        "border-green-300 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-950/60 dark:text-green-200",
    COMPLETED:
        "border-teal-300 bg-teal-50 text-teal-900 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200",
    REJECTED:
        "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200",
    CANCELLED:
        "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300",
    EXPIRED:
        "border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-200",
};

export function formatBookingStatus(status: BookingStatus): string {
    return BOOKING_STATUS_LABELS[status];
}

export function formatBookingClosedReason(
    reason: BookingClosedReason
): string {
    return BOOKING_CLOSED_REASON_LABELS[reason];
}

export function formatBookingRole(role: BookingRole): string {
    return role === "LENDER" ? "Lender" : "Borrower";
}

export function formatBookingDirection(role: BookingRole): string {
    return role === "LENDER" ? "Lending" : "Borrowing";
}

export function formatPendingDeadlineLabel(role: BookingRole): string {
    return role === "LENDER" ? "Approve by" : "Awaiting approval until";
}

export function getContactSectionHeading(role: BookingRole): string {
    return role === "LENDER"
        ? "Borrower contact details"
        : "Lender contact details";
}

export function isTerminalBookingStatus(status: BookingStatus): boolean {
    return (TERMINAL_BOOKING_STATUSES as readonly BookingStatus[]).includes(
        status
    );
}

/**
 * Formats a UTC ISO instant string into a readable Asia/Kolkata (IST) timestamp.
 */
export function formatIstTimestamp(isoInstant: string): string {
    const date = new Date(isoInstant);
    if (Number.isNaN(date.getTime())) {
        return isoInstant;
    }

    const formatted = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
    }).format(date);

    return `${formatted} IST`;
}

/**
 * Formats a YYYY-MM-DD calendar date without browser-timezone conversion.
 */
export function formatIstCalendarDate(dateStr: string): string {
    if (!isValidIsoDate(dateStr)) {
        return dateStr;
    }

    const date = new Date(`${dateStr}T00:00:00.000Z`);
    return new Intl.DateTimeFormat("en-IN", {
        timeZone: "UTC",
        year: "numeric",
        month: "short",
        day: "numeric",
    }).format(date);
}

export function parseBookingRoleFilter(
    value: string | null
): BookingRoleFilter {
    if (
        value &&
        (BOOKING_ROLE_FILTERS as readonly string[]).includes(value)
    ) {
        return value as BookingRoleFilter;
    }

    return "all";
}

export function parseBookingStatusFilter(
    value: string | null
): BookingStatus | undefined {
    if (value && (BOOKING_STATUSES as readonly string[]).includes(value)) {
        return value as BookingStatus;
    }

    return undefined;
}

export function parseBookingPage(value: string | null): number {
    if (!value || !/^\d+$/.test(value)) {
        return 1;
    }

    const parsed = Number(value);
    return parsed >= 1 && parsed <= BOOKINGS_MAX_PAGE ? parsed : 1;
}

export function parseBookingLimit(value: string | null): number {
    if (!value || !/^\d+$/.test(value)) {
        return BOOKINGS_DEFAULT_LIMIT;
    }

    const parsed = Number(value);
    return parsed >= 1 && parsed <= BOOKINGS_MAX_LIMIT
        ? parsed
        : BOOKINGS_DEFAULT_LIMIT;
}

export function areBookingFiltersCompatible(filters: {
    status?: BookingStatus;
    overdue?: boolean;
    history?: boolean;
}): boolean {
    if (filters.overdue && filters.history) {
        return false;
    }

    if (
        filters.overdue &&
        filters.status !== undefined &&
        filters.status !== "ACTIVE"
    ) {
        return false;
    }

    if (
        filters.history &&
        filters.status !== undefined &&
        !isTerminalBookingStatus(filters.status)
    ) {
        return false;
    }

    return true;
}

export interface ParsedBookingsQuery {
    role: BookingRoleFilter;
    status?: BookingStatus;
    overdue: boolean;
    history: boolean;
    page: number;
    limit: number;
}

/**
 * Parses URLSearchParams into a valid, bounded, non-contradictory booking query.
 */
export function parseBookingsQueryFromSearchParams(
    searchParams: URLSearchParams
): ParsedBookingsQuery {
    const role = parseBookingRoleFilter(searchParams.get("role"));
    const status = parseBookingStatusFilter(searchParams.get("status"));
    const rawOverdue = searchParams.get("overdue") === "true";
    const rawHistory = searchParams.get("history") === "true";
    const page = parseBookingPage(searchParams.get("page"));
    const limit = parseBookingLimit(searchParams.get("limit"));

    let overdue = rawOverdue;
    let history = rawHistory;

    if (overdue && history) {
        history = false;
    }

    if (overdue && status !== undefined && status !== "ACTIVE") {
        overdue = false;
    }

    if (
        history &&
        status !== undefined &&
        !isTerminalBookingStatus(status)
    ) {
        history = false;
    }

    return { role, status, overdue, history, page, limit };
}

export function canDisplaySharedContact(
    status: BookingStatus,
    contact: SharedContact | null
): contact is SharedContact {
    if (status !== "CONFIRMED" && status !== "ACTIVE") {
        return false;
    }

    if (!contact) {
        return false;
    }

    return Boolean(contact.email || contact.phone);
}

const SIMPLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_PHONE_PATTERN = /^\+[1-9][0-9]{6,14}$/;

export function getSafeEmailHref(email: string | null): string | null {
    if (!email) {
        return null;
    }

    const trimmed = email.trim();
    if (!SIMPLE_EMAIL_PATTERN.test(trimmed)) {
        return null;
    }

    return `mailto:${encodeURIComponent(trimmed)}`;
}

export function getSafePhoneHref(phone: string | null): string | null {
    if (!phone) {
        return null;
    }

    const trimmed = phone.trim();
    if (!E164_PHONE_PATTERN.test(trimmed)) {
        return null;
    }

    return `tel:${trimmed}`;
}

const MONEY_PATTERN = /^\d{1,8}\.\d{2}$/;

/**
 * Parses a strict Money decimal string (e.g. "50.50") into integer paise using BigInt.
 */
export function toPaise(amount: string): bigint | null {
    if (!MONEY_PATTERN.test(amount)) {
        return null;
    }

    return BigInt(amount.replace(".", ""));
}

/**
 * Formats integer paise (BigInt) back into a two-decimal Money string (e.g. "151.50").
 */
export function formatPaise(paise: bigint): string {
    const whole = paise / 100n;
    const fraction = (paise % 100n).toString().padStart(2, "0");

    return `${whole.toString()}.${fraction}`;
}

/**
 * Exact rental total preview computed using integer paise to avoid floating-point errors.
 */
export function estimateBookingTotal(
    dailyPrice: string,
    durationDays: number
): string | null {
    const unitPaise = toPaise(dailyPrice);

    if (
        unitPaise === null ||
        !Number.isInteger(durationDays) ||
        durationDays < 1 ||
        durationDays > GLOBAL_MAX_RENTAL_DAYS
    ) {
        return null;
    }

    return formatPaise(unitPaise * BigInt(durationDays));
}

export function getEffectiveMaxRentalDays(listingMaxRentalDays: number): number {
    return Math.min(listingMaxRentalDays, GLOBAL_MAX_RENTAL_DAYS);
}

/**
 * Validates booking dates against IST calendar rules without local-timezone conversion.
 */
export function validateBookingDateRange(
    startDate: string,
    endDate: string,
    today: string,
    listingMaxRentalDays: number
): string | null {
    if (!startDate || !endDate) {
        return "Both start date and end date are required.";
    }

    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
        return "Please enter valid YYYY-MM-DD calendar dates.";
    }

    if (!isValidIsoDate(today)) {
        return "Unable to determine the current IST date.";
    }

    if (startDate < today) {
        return `Start date cannot be earlier than today (${today}).`;
    }

    if (endDate < startDate) {
        return "End date cannot precede start date.";
    }

    const duration = inclusiveDays(startDate, endDate);
    const maxAllowed = getEffectiveMaxRentalDays(listingMaxRentalDays);

    if (duration < 1 || duration > maxAllowed) {
        return `Rental duration must be between 1 and ${maxAllowed} inclusive ${maxAllowed === 1 ? "day" : "days"}.`;
    }

    return null;
}

export function validateContactMethods(
    contactMethods: ContactMethod[],
    hasPhone: boolean
): string | null {
    if (contactMethods.length === 0) {
        return "Select at least one contact method to share upon approval.";
    }

    if (new Set(contactMethods).size !== contactMethods.length) {
        return "Contact methods must be unique.";
    }

    if (contactMethods.includes("PHONE") && !hasPhone) {
        return "Phone number is not available on your profile.";
    }

    return null;
}

/**
 * Builds the strict POST /api/v1/bookings payload without client prices or raw contact values.
 */
export function buildCreateBookingPayload(
    listingId: string,
    startDate: string,
    endDate: string,
    contactMethods: ContactMethod[]
): CreateBookingInput {
    return {
        listingId,
        startDate,
        endDate,
        contactMethods: [...contactMethods],
    };
}

/**
 * Returns any dates within [startDate, endDate] that are missing or not AVAILABLE.
 */
export function getUnavailableDates(
    days: AvailabilityCalendarDay[],
    startDate: string,
    endDate: string
): string[] {
    const stateByDate = new Map(days.map((day) => [day.date, day.state]));
    const unavailable: string[] = [];

    const current = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T00:00:00.000Z`);

    while (current <= end) {
        const date = current.toISOString().slice(0, 10);
        if (stateByDate.get(date) !== "AVAILABLE") {
            unavailable.push(date);
        }
        current.setUTCDate(current.getUTCDate() + 1);
    }

    return unavailable;
}

export function isAmbiguousBookingError(error: unknown): boolean {
    if (error instanceof SessionEndedError) {
        return false;
    }

    if (!(error instanceof ApiError)) {
        return true;
    }

    return error.status >= 500;
}

export function formatBookingApiError(
    error: unknown,
    fallback: string
): string {
    if (error instanceof SessionEndedError) {
        return "Your session has ended. Please sign in again.";
    }

    if (!(error instanceof ApiError)) {
        return "The booking request result could not be confirmed. Check your outgoing bookings before retrying.";
    }

    switch (error.code) {
        case "VALIDATION_ERROR":
            return error.message || "Please check your booking details and try again.";
        case "FORBIDDEN":
            return error.message || "You cannot request a booking for this listing.";
        case "ONBOARDING_REQUIRED":
            return "Please complete onboarding before requesting a booking.";
        case "NOT_FOUND":
            return error.message || "Booking not found.";
        case "BOOKING_CONFLICT":
            return error.message || "Some requested dates are no longer available. Refresh to view current status.";
        case "BOOKING_EXPIRED":
            return error.message || "This booking deadline has already passed. Refreshing current status.";
        case "INVALID_STATE":
            return error.message || "This action is no longer valid for the booking's current status.";
        case "DUPLICATE_REVIEW":
            return "This rental has already been reviewed.";
        case "DUPLICATE_PENDING_REQUEST":
            return error.message || "You already have a pending request overlapping these dates.";
        case "LISTING_UNAVAILABLE":
            return error.message || "This listing is no longer available for booking.";
        case "CONTACT_CHANGED":
            return "The borrower's selected contact details have changed since this request was created. The borrower must cancel this request and submit a new one.";
        case "CONTACT_UNAVAILABLE":
            return error.message || "A selected contact method is no longer available on your profile.";
        case "INVALID_CODE":
            return error.message || "The verification code is incorrect. Please check and try again.";
        case "CODE_EXPIRED":
            return error.message || "This verification code has expired. Ask the other party to generate a new code.";
        case "CODE_ALREADY_USED":
            return error.message || "This verification code has already been used.";
        case "CODE_COOLDOWN":
            return error.retryAfterSeconds !== undefined
                ? `Please wait ${formatRetryAfterSeconds(error.retryAfterSeconds)} before requesting another code.`
                : error.message || "Please wait before requesting another verification code.";
        case "CODE_ATTEMPTS_EXHAUSTED":
            return error.retryAfterSeconds !== undefined
                ? `Too many failed attempts. Try again in ${formatRetryAfterSeconds(error.retryAfterSeconds)}.`
                : "Too many failed attempts for this code. Ask the other participant to generate a new code.";
        case "ACTIVE_RENTAL_EXISTS":
            return error.message || "Another rental is currently active for this listing.";
        case "TURNOVER_UNAVAILABLE":
            return error.message || "Handover cannot proceed yet because the item is unavailable for turnover today.";
        case "RATE_LIMITED":
            return error.message || "Too many booking requests. Please wait and try again.";
        case "TEMPORARILY_UNAVAILABLE":
            return error.message || "Service is temporarily unavailable. Check your outgoing bookings before retrying.";
        default:
            return error.message || fallback;
    }
}
