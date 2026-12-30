import { AlertTriangle, Clock } from "lucide-react";
import { Link } from "react-router-dom";

import { formatInr } from "@/features/listings/listing-utils";
import type { BookingSummary } from "../booking.types";
import {
    BOOKING_STATUS_BADGE_CLASS,
    formatBookingDirection,
    formatBookingStatus,
    formatIstCalendarDate,
    formatIstTimestamp,
} from "../booking-utils";

interface BookingCardProps {
    booking: BookingSummary;
}

export function BookingCard({ booking }: BookingCardProps) {
    const otherParty =
        booking.myRole === "LENDER" ? booking.borrower : booking.lender;
    const direction = formatBookingDirection(booking.myRole);

    return (
        <article className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:flex-row sm:items-center">
            <Link
                to={`/bookings/${booking.id}`}
                className="h-24 w-full shrink-0 overflow-hidden rounded-md bg-muted sm:w-32"
            >
                {booking.listing.coverImage ? (
                    <img
                        src={booking.listing.coverImage.url}
                        alt={booking.listing.title}
                        loading="lazy"
                        className="h-full w-full object-cover"
                    />
                ) : (
                    <div className="grid h-full w-full place-items-center text-xs text-muted-foreground">
                        No image
                    </div>
                )}
            </Link>

            <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                        className={`rounded border px-2 py-0.5 font-medium ${BOOKING_STATUS_BADGE_CLASS[booking.status]}`}
                    >
                        {formatBookingStatus(booking.status)}
                    </span>

                    <span className="rounded bg-secondary px-2 py-0.5 font-medium text-secondary-foreground">
                        {direction} ({booking.myRole === "LENDER" ? "Lender" : "Borrower"})
                    </span>

                    {booking.overdue && (
                        <span className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2 py-0.5 font-medium text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200">
                            <AlertTriangle className="size-3" aria-hidden="true" />
                            Overdue
                        </span>
                    )}
                </div>

                <h2 className="truncate text-base font-semibold">
                    <Link
                        to={`/bookings/${booking.id}`}
                        className="hover:underline"
                    >
                        {booking.listing.title}
                    </Link>
                </h2>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>
                        {booking.myRole === "LENDER" ? "Borrower" : "Lender"}:{" "}
                        <strong className="font-medium text-foreground">
                            {otherParty.name}
                        </strong>
                    </span>
                    <span>
                        {formatIstCalendarDate(booking.startDate)} –{" "}
                        {formatIstCalendarDate(booking.endDate)} (
                        {booking.durationDays}{" "}
                        {booking.durationDays === 1 ? "day" : "days"})
                    </span>
                </div>

                {booking.status === "PENDING" && (
                    <p className="flex items-center gap-1 text-xs text-amber-800 dark:text-amber-300">
                        <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                        Approval expires: {formatIstTimestamp(booking.pendingExpiresAt)}
                    </p>
                )}
            </div>

            <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
                <div className="sm:text-right">
                    <p className="text-base font-semibold">
                        {formatInr(booking.totalPrice)}
                    </p>
                    <p className="text-xs text-muted-foreground">Total quoted</p>
                </div>

                <Link
                    to={`/bookings/${booking.id}`}
                    className="inline-flex h-8 items-center justify-center rounded-md border px-3 text-xs font-medium hover:bg-muted"
                >
                    View Details
                </Link>
            </div>
        </article>
    );
}
