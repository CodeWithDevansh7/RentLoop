import { AlertTriangle, ChevronRight, Clock } from "lucide-react";
import { Link } from "react-router-dom";

import type { BookingSummary } from "@/features/bookings/booking.types";
import { formatIstCalendarDate } from "@/features/bookings/booking-utils";

interface AttentionPanelProps {
    overdueBookings: BookingSummary[];
    pendingIncoming: BookingSummary[];
}

/**
 * Compact actionable panel for overdue rentals and pending incoming requests.
 * Renders nothing when no actionable items are present.
 */
export function AttentionPanel({
    overdueBookings,
    pendingIncoming,
}: AttentionPanelProps) {
    if (overdueBookings.length === 0 && pendingIncoming.length === 0) {
        return null;
    }

    return (
        <section
            aria-labelledby="attention-heading"
            className="rounded-xl border bg-card"
        >
            <div className="border-b px-4 py-3.5 sm:px-5">
                <h2
                    id="attention-heading"
                    className="text-base font-semibold tracking-tight"
                >
                    Needs your attention
                </h2>
            </div>

            <div className="space-y-2 p-3 sm:p-4">
                {overdueBookings.map((booking) => (
                    <Link
                        key={booking.id}
                        to={`/bookings/${booking.id}`}
                        className="flex items-center gap-3 rounded-lg border border-border border-l-2 border-l-destructive bg-muted/40 px-3 py-2.5 text-sm text-foreground transition-colors hover:bg-muted/70"
                    >
                        <AlertTriangle
                            className="size-4 shrink-0 text-destructive"
                            aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="break-words text-xs font-semibold leading-snug sm:truncate">
                                {booking.listing.title}
                            </p>
                            <p className="text-xs text-muted-foreground">
                                Overdue since {formatIstCalendarDate(booking.endDate)} · Return required
                            </p>
                        </div>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </Link>
                ))}

                {pendingIncoming.map((booking) => (
                    <Link
                        key={booking.id}
                        to={`/bookings/${booking.id}`}
                        className="flex items-center gap-3 rounded-lg border border-border border-l-2 border-l-status-pending bg-muted/40 px-3 py-2.5 text-sm text-foreground transition-colors hover:bg-muted/70"
                    >
                        <Clock
                            className="size-4 shrink-0 text-status-pending"
                            aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="break-words text-xs font-semibold leading-snug sm:truncate">
                                {booking.listing.title}
                            </p>
                            <p className="break-words text-xs text-muted-foreground sm:truncate">
                                Pending request from {booking.borrower.name}
                            </p>
                        </div>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </Link>
                ))}

                {pendingIncoming.length > 0 && (
                    <div className="pt-1 text-right">
                        <Link
                            to="/bookings?role=lender&status=PENDING"
                            className="text-xs font-medium text-link underline-offset-4 hover:underline"
                        >
                            Review incoming requests
                        </Link>
                    </div>
                )}
            </div>
        </section>
    );
}
