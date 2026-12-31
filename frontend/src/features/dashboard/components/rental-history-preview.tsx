import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import type { BookingSummary } from "@/features/bookings/booking.types";
import {
    BOOKING_STATUS_BADGE_CLASS,
    formatBookingDirection,
    formatBookingStatus,
    formatIstCalendarDate,
} from "@/features/bookings/booking-utils";
import { formatInr } from "@/features/listings/listing-utils";

interface RentalHistoryPreviewProps {
    bookings: BookingSummary[];
    loading: boolean;
    error: string;
    onRetry: () => void;
}

export function RentalHistoryPreview({
    bookings,
    loading,
    error,
    onRetry,
}: RentalHistoryPreviewProps) {
    return (
        <section
            aria-labelledby="recent-history-heading"
            className="rounded-xl border bg-card"
        >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 sm:px-5">
                <h2
                    id="recent-history-heading"
                    className="text-base font-semibold tracking-tight"
                >
                    Recent history
                </h2>

                <Link
                    to="/bookings?history=true"
                    className="text-xs font-medium text-link underline-offset-4 hover:underline"
                >
                    View booking history
                </Link>
            </div>

            {loading ? (
                <p
                    role="status"
                    className="px-4 py-6 text-center text-sm text-muted-foreground sm:px-5"
                >
                    Loading history...
                </p>
            ) : error ? (
                <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-5 text-sm text-destructive sm:px-5"
                >
                    <span>{error}</span>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onRetry}
                    >
                        Retry
                    </Button>
                </div>
            ) : bookings.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground sm:px-5">
                    No completed or closed rentals yet.
                </p>
            ) : (
                <ul className="divide-y">
                    {bookings.map((booking) => (
                        <li key={booking.id}>
                            <Link
                                to={`/bookings/${booking.id}`}
                                className="flex items-start justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none sm:px-5"
                            >
                                <div className="min-w-0 flex-1 space-y-1">
                                    <p className="break-words text-sm font-medium leading-snug text-foreground sm:truncate">
                                        {booking.listing.title}
                                    </p>
                                    <p className="text-xs leading-relaxed text-muted-foreground">
                                        {formatBookingDirection(booking.myRole)} ·{" "}
                                        {formatIstCalendarDate(booking.startDate)} –{" "}
                                        {formatIstCalendarDate(booking.endDate)}
                                    </p>
                                    <span
                                        className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium ${BOOKING_STATUS_BADGE_CLASS[booking.status]}`}
                                    >
                                        {formatBookingStatus(booking.status)}
                                    </span>
                                </div>

                                <span className="shrink-0 text-sm font-semibold tabular-nums">
                                    {formatInr(booking.totalPrice)}
                                </span>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
