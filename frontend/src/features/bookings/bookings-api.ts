import { apiRequest } from "../auth/auth-client";
import type { ApiSuccess } from "../auth/auth.types";
import type {
    ApproveBookingInput,
    BookingDetail,
    BookingSummary,
    CancelBookingInput,
    CreateBookingInput,
    CreateReviewInput,
    GeneratedVerificationCodeDto,
    GetBookingsParams,
    RejectBookingInput,
    ReviewDto,
    VerifyVerificationCodeInput,
} from "./booking.types";

export function createBooking(
    input: CreateBookingInput,
    signal?: AbortSignal
): Promise<ApiSuccess<BookingDetail>> {
    return apiRequest<BookingDetail>("/bookings", {
        method: "POST",
        body: JSON.stringify(input),
        signal,
    });
}

export function getBookings(
    params: GetBookingsParams = {},
    signal?: AbortSignal
): Promise<ApiSuccess<BookingSummary[]>> {
    const search = new URLSearchParams();

    if (params.role !== undefined) {
        search.set("role", params.role);
    }
    if (params.status !== undefined) {
        search.set("status", params.status);
    }
    if (params.overdue !== undefined) {
        search.set("overdue", String(params.overdue));
    }
    if (params.history !== undefined) {
        search.set("history", String(params.history));
    }
    if (params.page !== undefined) {
        search.set("page", String(params.page));
    }
    if (params.limit !== undefined) {
        search.set("limit", String(params.limit));
    }

    const query = search.toString();

    return apiRequest<BookingSummary[]>(
        query ? `/bookings?${query}` : "/bookings",
        { signal }
    );
}

export function getBookingDetail(
    bookingId: string,
    signal?: AbortSignal
): Promise<ApiSuccess<BookingDetail>> {
    return apiRequest<BookingDetail>(
        `/bookings/${encodeURIComponent(bookingId)}`,
        { signal }
    );
}

export function approveBooking(
    bookingId: string,
    input: ApproveBookingInput,
    signal?: AbortSignal
): Promise<ApiSuccess<BookingDetail>> {
    return apiRequest<BookingDetail>(
        `/bookings/${encodeURIComponent(bookingId)}/approve`,
        {
            method: "POST",
            body: JSON.stringify(input),
            signal,
        }
    );
}

export function rejectBooking(
    bookingId: string,
    input: RejectBookingInput = {},
    signal?: AbortSignal
): Promise<ApiSuccess<BookingDetail>> {
    return apiRequest<BookingDetail>(
        `/bookings/${encodeURIComponent(bookingId)}/reject`,
        {
            method: "POST",
            body: JSON.stringify(input),
            signal,
        }
    );
}

export function cancelBooking(
    bookingId: string,
    input: CancelBookingInput = {},
    signal?: AbortSignal
): Promise<ApiSuccess<BookingDetail>> {
    return apiRequest<BookingDetail>(
        `/bookings/${encodeURIComponent(bookingId)}/cancel`,
        {
            method: "POST",
            body: JSON.stringify(input),
            signal,
        }
    );
}

export function generateHandoverCode(
    bookingId: string,
    signal?: AbortSignal
): Promise<ApiSuccess<GeneratedVerificationCodeDto>> {
    return apiRequest<GeneratedVerificationCodeDto>(
        `/bookings/${encodeURIComponent(bookingId)}/handover/code`,
        {
            method: "POST",
            body: JSON.stringify({}),
            signal,
        }
    );
}

export function verifyHandoverCode(
    bookingId: string,
    input: VerifyVerificationCodeInput,
    signal?: AbortSignal
): Promise<ApiSuccess<BookingDetail>> {
    return apiRequest<BookingDetail>(
        `/bookings/${encodeURIComponent(bookingId)}/handover/verify`,
        {
            method: "POST",
            body: JSON.stringify({ code: input.code }),
            signal,
        }
    );
}

export function generateReturnCode(
    bookingId: string,
    signal?: AbortSignal
): Promise<ApiSuccess<GeneratedVerificationCodeDto>> {
    return apiRequest<GeneratedVerificationCodeDto>(
        `/bookings/${encodeURIComponent(bookingId)}/return/code`,
        {
            method: "POST",
            body: JSON.stringify({}),
            signal,
        }
    );
}

export function verifyReturnCode(
    bookingId: string,
    input: VerifyVerificationCodeInput,
    signal?: AbortSignal
): Promise<ApiSuccess<BookingDetail>> {
    return apiRequest<BookingDetail>(
        `/bookings/${encodeURIComponent(bookingId)}/return/verify`,
        {
            method: "POST",
            body: JSON.stringify({ code: input.code }),
            signal,
        }
    );
}

export function createReview(
    bookingId: string,
    input: CreateReviewInput,
    signal?: AbortSignal
): Promise<ApiSuccess<ReviewDto>> {
    return apiRequest<ReviewDto>(
        `/bookings/${encodeURIComponent(bookingId)}/review`,
        {
            method: "POST",
            body: JSON.stringify(input),
            signal,
        }
    );
}
