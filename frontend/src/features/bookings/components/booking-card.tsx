import { useState } from "react";
import { AlertTriangle, Clock, ImageOff } from "lucide-react";
import { Link } from "react-router-dom";

import { formatInr } from "@/features/listings/listing-utils";
import type { BookingSummary } from "../booking.types";
import {
    BOOKING_STATUS_BADGE_CLASS,
    formatBookingDirection,
    formatBookingStatus,
    formatIstCalendarDate,
    formatIstTimestamp,
    formatPendingDeadlineLabel,
} from "../booking-utils";

interface BookingCardProps {
    booking: BookingSummary;
}

export function BookingCard({ booking }: BookingCardProps) {
    const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
    const otherParty =
        booking.myRole === "LENDER" ? booking.borrower : booking.lender;
    const roleLabel = formatBookingDirection(booking.myRole);
    const coverUrl = booking.listing.coverImage?.url ?? "";
    const showImage = Boolean(coverUrl) && coverUrl !== failedImageUrl;

    return (
        <article className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:flex-row sm:items-center">
            <Link
                to={`/bookings/${booking.id}`}
                className="aspect-[4/3] w-full shrink-0 overflow-hidden rounded-md bg-muted sm:h-24 sm:w-32"
            >
                {showImage ? (
                    <img
                        src={coverUrl}
                        alt={booking.listing.title}
                        loading="lazy"
                        onError={() => setFailedImageUrl(coverUrl)}
                        className="h-full w-full object-cover"
                    />
                ) : (
                    <div
                        aria-hidden="true"
                        className="grid h-full w-full place-items-center text-muted-foreground"
                    >
                        <ImageOff className="size-6 opacity-60" />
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
                        {roleLabel}
                    </span>

                    {booking.overdue && (
                        <span className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2 py-0.5 font-medium text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200">
                            <AlertTriangle className="size-3" aria-hidden="true" />
                            Overdue
                        </span>
                    )}
                </div>

                <h2 className="text-base font-semibold break-words sm:truncate">
                    <Link
                        to={`/bookings/${booking.id}`}
                        className="hover:underline"
                    >
                        {booking.listing.title}
                    </Link>
                </h2>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span className="break-words">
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
                        <span>
                            {formatPendingDeadlineLabel(booking.myRole)}{" "}
                            {formatIstTimestamp(booking.pendingExpiresAt)}
                        </span>
                    </p>
                )}
            </div>

            <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
                <div className="sm:text-right">
                    <p className="text-base font-semibold">
                        {formatInr(booking.totalPrice)}
                    </p>
                    <p className="text-xs text-muted-foreground">Rental total</p>
                </div>

                <Link
                    to={`/bookings/${booking.id}`}
                    className="inline-flex h-8 items-center justify-center rounded-md border px-3 text-xs font-medium transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                    View Details
                </Link>
            </div>
        </article>
    );
}
