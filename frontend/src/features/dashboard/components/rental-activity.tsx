import { useState } from "react";
import { ChevronRight, ImageOff } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import type {
    BookingRoleFilter,
    BookingSummary,
} from "@/features/bookings/booking.types";
import {
    BOOKING_STATUS_BADGE_CLASS,
    formatBookingDirection,
    formatBookingStatus,
    formatIstCalendarDate,
    formatPendingDeadlineLabel,
} from "@/features/bookings/booking-utils";
import { formatInr } from "@/features/listings/listing-utils";

const ROLE_TABS: { value: BookingRoleFilter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "borrower", label: "Borrowing" },
    { value: "lender", label: "Lending" },
];

interface RentalActivityProps {
    role: BookingRoleFilter;
    onRoleChange: (next: BookingRoleFilter) => void;
    bookings: BookingSummary[];
    loading: boolean;
    error: string;
    onRetry: () => void;
}

export function RentalActivity({
    role,
    onRoleChange,
    bookings,
    loading,
    error,
    onRetry,
}: RentalActivityProps) {
    const [failedImages, setFailedImages] = useState<Set<string>>(
        () => new Set()
    );

    const viewAllHref =
        role === "all" ? "/bookings" : `/bookings?role=${role}`;

    return (
        <section
            aria-labelledby="my-rentals-heading"
            className="rounded-xl border bg-card"
        >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 sm:px-5">
                <div className="space-y-0.5">
                    <h2
                        id="my-rentals-heading"
                        className="text-base font-semibold tracking-tight text-foreground"
                    >
                        My Rentals
                    </h2>
                    <p className="text-xs text-muted-foreground">
                        Active and pending preview
                    </p>
                </div>

                <Link
                    to={viewAllHref}
                    className="text-xs font-medium text-link underline-offset-4 hover:underline"
                >
                    View all bookings
                </Link>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2.5 sm:px-5">
                {ROLE_TABS.map((tab) => {
                    const active = role === tab.value;
                    return (
                        <Button
                            key={tab.value}
                            type="button"
                            size="sm"
                            variant={active ? "default" : "ghost"}
                            aria-pressed={active}
                            onClick={() => onRoleChange(tab.value)}
                            className="h-7 px-2.5 text-xs"
                        >
                            {tab.label}
                        </Button>
                    );
                })}
            </div>

            {loading ? (
                <p
                    role="status"
                    className="px-4 py-8 text-center text-sm text-muted-foreground sm:px-5"
                >
                    Loading rentals...
                </p>
            ) : error ? (
                <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-destructive sm:px-5"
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
                <div className="space-y-2 px-4 py-8 text-center text-sm text-muted-foreground sm:px-5">
                    <p>
                        {role === "lender"
                            ? "No active or pending lending requests."
                            : role === "borrower"
                                ? "No active or pending borrowing requests."
                                : "No active or pending rentals."}
                    </p>
                    <Link
                        to="/marketplace"
                        className="inline-block text-xs font-medium text-link underline-offset-4 hover:underline"
                    >
                        Browse marketplace
                    </Link>
                </div>
            ) : (
                <ul className="divide-y">
                    {bookings.map((booking) => {
                        const otherParty =
                            booking.myRole === "LENDER"
                                ? booking.borrower
                                : booking.lender;
                        const coverUrl = booking.listing.coverImage?.url ?? "";
                        const showImage =
                            Boolean(coverUrl) && !failedImages.has(coverUrl);

                        const nextStep = booking.overdue
                            ? "Overdue · Return required"
                            : booking.status === "PENDING"
                                ? formatPendingDeadlineLabel(booking.myRole)
                                : booking.status === "CONFIRMED"
                                    ? booking.myRole === "BORROWER"
                                        ? "Upcoming pickup"
                                        : "Upcoming handover"
                                    : booking.status === "ACTIVE"
                                        ? `Due ${formatIstCalendarDate(booking.endDate)}`
                                        : null;

                        return (
                            <li key={booking.id}>
                                <Link
                                    to={`/bookings/${booking.id}`}
                                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none sm:gap-4 sm:px-5"
                                >
                                    <div className="size-14 shrink-0 overflow-hidden rounded-md bg-muted sm:size-16">
                                        {showImage ? (
                                            <img
                                                src={coverUrl}
                                                alt=""
                                                loading="lazy"
                                                onError={() =>
                                                    setFailedImages((prev) => {
                                                        const next = new Set(prev);
                                                        next.add(coverUrl);
                                                        return next;
                                                    })
                                                }
                                                className="h-full w-full object-cover"
                                            />
                                        ) : (
                                            <div
                                                aria-hidden="true"
                                                className="grid h-full w-full place-items-center text-muted-foreground"
                                            >
                                                <ImageOff className="size-4 opacity-60" />
                                            </div>
                                        )}
                                    </div>

                                    <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                            <span
                                                className={`rounded border px-1.5 py-0.5 font-medium ${BOOKING_STATUS_BADGE_CLASS[booking.status]}`}
                                            >
                                                {formatBookingStatus(booking.status)}
                                            </span>
                                            <span className="text-muted-foreground">
                                                {formatBookingDirection(booking.myRole)}
                                            </span>
                                            {booking.overdue && (
                                                <span className="font-medium text-destructive">
                                                    · Overdue
                                                </span>
                                            )}
                                        </div>

                                        <p className="break-words text-sm font-medium leading-snug text-foreground sm:truncate">
                                            {booking.listing.title}
                                        </p>

                                        <p className="break-words text-xs leading-relaxed text-muted-foreground sm:truncate">
                                            {otherParty.name} ·{" "}
                                            {formatIstCalendarDate(booking.startDate)} –{" "}
                                            {formatIstCalendarDate(booking.endDate)}
                                        </p>

                                        {nextStep && (
                                            <p
                                                className={`break-words text-xs sm:truncate ${
                                                    booking.overdue
                                                        ? "font-medium text-destructive"
                                                        : "text-muted-foreground"
                                                }`}
                                            >
                                                {nextStep}
                                            </p>
                                        )}
                                    </div>

                                    <div className="flex shrink-0 items-center gap-1.5 self-start pt-0.5 sm:gap-2 sm:self-center sm:pt-0">
                                        <span className="text-right text-sm font-semibold tabular-nums text-foreground">
                                            {formatInr(booking.totalPrice)}
                                        </span>
                                        <ChevronRight
                                            className="size-4 text-muted-foreground"
                                            aria-hidden="true"
                                        />
                                    </div>
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
