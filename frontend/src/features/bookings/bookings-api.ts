import { apiRequest } from "../auth/auth-client";
import type { ApiSuccess } from "../auth/auth.types";
import type {
    ApproveBookingInput,
    BookingDetail,
    BookingSummary,
    CancelBookingInput,
    CreateBookingInput,
    GetBookingsParams,
    RejectBookingInput,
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
