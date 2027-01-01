import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, ImageOff, Mail, MapPin, Phone } from "lucide-react";
import { Link, useLocation, useParams } from "react-router-dom";

import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/features/auth/auth-client";
import { useAuth } from "@/features/auth/use-auth";
import { BookingActionsPanel } from "@/features/bookings/components/booking-actions-panel";
import { ReviewBookingSection } from "@/features/bookings/components/review-booking-section";
import { getBookingDetail } from "@/features/bookings/bookings-api";
import type { BookingDetail } from "@/features/bookings/booking.types";
import {
    BOOKING_STATUS_BADGE_CLASS,
    canDisplaySharedContact,
    formatBookingClosedReason,
    formatBookingRole,
    formatBookingStatus,
    formatBookingApiError,
    formatIstCalendarDate,
    formatIstTimestamp,
    formatPendingDeadlineLabel,
    getContactSectionHeading,
    getSafeEmailHref,
    getSafePhoneHref,
} from "@/features/bookings/booking-utils";
import { formatInr, formatStatus } from "@/features/listings/listing-utils";

const LISTING_STATUS_BADGE_CLASS = {
    PUBLISHED:
        "border-green-300 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-950/60 dark:text-green-200",
    PAUSED:
        "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
    ARCHIVED:
        "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300",
};

interface LocationState {
    created?: boolean;
}

export default function BookingDetailPage() {
    const { bookingId = "" } = useParams();
    const location = useLocation();
    const { state: authState } = useAuth();
    const currentUserId =
        authState.status === "authenticated" ? authState.user.id : null;

    const justCreated = Boolean((location.state as LocationState | null)?.created);

    const [booking, setBooking] = useState<BookingDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [notFound, setNotFound] = useState(false);
    const [unauthorized, setUnauthorized] = useState(false);
    const [error, setError] = useState("");
    const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
    const [reloadToken, setReloadToken] = useState(0);
    const [actionSuccess, setActionSuccess] = useState("");
    const [verificationRequired, setVerificationRequired] = useState(false);
    const requestSeqRef = useRef(0);

    const handleRefresh = useCallback(() => {
        setReloadToken((token) => token + 1);
    }, []);

    const handleRequireVerification = useCallback(() => {
        setVerificationRequired(true);
    }, []);

    const handleActionUpdated = useCallback(
        (updated: BookingDetail, message: string) => {
            // Invalidate any older in-flight GET before applying authoritative response.
            requestSeqRef.current++;
            setBooking(updated);
            setActionSuccess(message);
            setVerificationRequired(false);
        },
        []
    );

    // Clear previous booking/contact state when bookingId or session changes.
    useEffect(() => {
        setBooking(null);
        setActionSuccess("");
        setVerificationRequired(false);
    }, [bookingId, currentUserId]);

    useEffect(() => {
        if (!bookingId || !currentUserId) {
            setNotFound(!bookingId);
            setUnauthorized(false);
            setLoading(false);
            return;
        }

        const controller = new AbortController();
        const currentSeq = ++requestSeqRef.current;

        setLoading(true);
        setNotFound(false);
        setUnauthorized(false);
        setError("");

        getBookingDetail(bookingId, controller.signal)
            .then((result) => {
                if (
                    controller.signal.aborted ||
                    requestSeqRef.current !== currentSeq
                ) {
                    return;
                }

                setBooking(result.data);
                setVerificationRequired(false);
            })
            .catch((err) => {
                if (
                    controller.signal.aborted ||
                    requestSeqRef.current !== currentSeq
                ) {
                    return;
                }

                setBooking(null);

                if (err instanceof ApiError && err.status === 404) {
                    setNotFound(true);
                } else if (err instanceof ApiError && err.status === 403) {
                    setUnauthorized(true);
                } else {
                    setError(
                        formatBookingApiError(
                            err,
                            "Unable to load booking details."
                        )
                    );
                }
            })
            .finally(() => {
                if (
                    !controller.signal.aborted &&
                    requestSeqRef.current === currentSeq
                ) {
                    setLoading(false);
                }
            });

        return () => {
            controller.abort();
        };
    }, [bookingId, currentUserId, reloadToken]);

    const cancelledByLabel =
        booking?.cancelledBy === null || booking?.cancelledBy === undefined
            ? null
            : booking.cancelledBy === booking.lender.id
                ? `${booking.lender.name} (Lender)`
                : booking.cancelledBy === booking.borrower.id
                    ? `${booking.borrower.name} (Borrower)`
                    : "Participant";

    const sharedContact =
        booking !== null &&
        canDisplaySharedContact(booking.status, booking.otherPartyContact)
            ? booking.otherPartyContact
            : null;
    const showContact = sharedContact !== null;
    const emailHref = sharedContact ? getSafeEmailHref(sharedContact.email) : null;
    const phoneHref = sharedContact ? getSafePhoneHref(sharedContact.phone) : null;

    return (
        <div className="min-h-screen bg-background">
            <AppHeader />

            <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
                <div>
                    <Link
                        to="/bookings"
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                    >
                        <ArrowLeft className="size-4" aria-hidden="true" />
                        Back to Bookings
                    </Link>
                </div>

                {loading && (
                    <div
                        role="status"
                        className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground"
                    >
                        Loading booking details...
                    </div>
                )}

                {!loading && notFound && (
                    <div className="space-y-4 rounded-lg border bg-card p-8 text-center">
                        <h1 className="text-xl font-semibold">Booking not found</h1>
                        <p className="text-sm text-muted-foreground">
                            This booking does not exist or you do not have access to view it.
                        </p>
                        <Link
                            to="/bookings"
                            className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                        >
                            Go to Bookings
                        </Link>
                    </div>
                )}

                {!loading && unauthorized && (
                    <div
                        role="alert"
                        className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-6 text-center text-sm text-destructive"
                    >
                        <h1 className="text-lg font-semibold">Unauthorized</h1>
                        <p>You do not have permission to view this booking.</p>
                        <Link
                            to="/bookings"
                            className="inline-flex h-8 items-center justify-center rounded-md border bg-background px-4 text-sm font-medium text-foreground hover:bg-muted"
                        >
                            Go to Bookings
                        </Link>
                    </div>
                )}

                {!loading && !notFound && !unauthorized && error && (
                    <div
                        role="alert"
                        className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-6 text-center text-sm text-destructive"
                    >
                        <p>{error}</p>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setReloadToken((token) => token + 1)}
                        >
                            Retry
                        </Button>
                    </div>
                )}

                {!loading && booking && (
                    <div className="space-y-6">
                        {justCreated && booking.status === "PENDING" && !actionSuccess && (
                            <div
                                role="status"
                                className="rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-950 dark:border-green-800 dark:bg-green-950/50 dark:text-green-200"
                            >
                                Booking request submitted. Status is{" "}
                                <strong>{formatBookingStatus(booking.status)}</strong>.
                                Dates are <strong>not reserved</strong> until the lender approves this request.
                            </div>
                        )}

                        {actionSuccess && (
                            <div
                                role="status"
                                className="rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-950 dark:border-green-800 dark:bg-green-950/50 dark:text-green-200"
                            >
                                {actionSuccess}
                            </div>
                        )}

                        {/* Header & listing summary */}
                        <section className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:flex-row sm:items-start sm:p-6">
                            <div className="aspect-[4/3] w-full shrink-0 overflow-hidden rounded-md bg-muted sm:h-28 sm:w-40">
                                {booking.listing.coverImage?.url &&
                                booking.listing.coverImage.url !== failedCoverUrl ? (
                                    <img
                                        src={booking.listing.coverImage.url}
                                        alt={booking.listing.title}
                                        onError={() =>
                                            setFailedCoverUrl(
                                                booking.listing.coverImage?.url ?? null
                                            )
                                        }
                                        className="h-full w-full object-cover"
                                    />
                                ) : (
                                    <div
                                        aria-hidden="true"
                                        className="grid h-full w-full place-items-center text-muted-foreground"
                                    >
                                        <ImageOff className="size-7 opacity-60" />
                                    </div>
                                )}
                            </div>

                            <div className="min-w-0 flex-1 space-y-2">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span
                                        className={`rounded border px-2 py-0.5 font-medium ${BOOKING_STATUS_BADGE_CLASS[booking.status]}`}
                                    >
                                        {formatBookingStatus(booking.status)}
                                    </span>

                                    <span className="rounded bg-secondary px-2 py-0.5 font-medium text-secondary-foreground">
                                        {formatBookingRole(booking.myRole)}
                                    </span>

                                    <span
                                        className={`rounded border px-2 py-0.5 ${LISTING_STATUS_BADGE_CLASS[booking.listing.status]}`}
                                    >
                                        {formatStatus(booking.listing.status)}
                                    </span>

                                    {booking.overdue && (
                                        <span className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2 py-0.5 font-medium text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200">
                                            <AlertTriangle className="size-3" aria-hidden="true" />
                                            Overdue
                                        </span>
                                    )}
                                </div>

                                <h1 className="text-xl font-semibold tracking-tight break-words sm:text-2xl">
                                    {booking.listing.title}
                                </h1>

                                <p className="flex items-start gap-1.5 text-sm text-muted-foreground break-words">
                                    <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                                    <span>{booking.listing.preferredPickupLocation}</span>
                                </p>
                            </div>
                        </section>

                        {booking.overdue && (
                            <div
                                role="alert"
                                className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200"
                            >
                                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                                <p>
                                    This rental is <strong>overdue</strong> (scheduled return:{" "}
                                    {formatIstCalendarDate(booking.endDate)}). Please coordinate return and complete return verification as soon as possible.
                                </p>
                            </div>
                        )}

                        {/* Authoritative backend-allowed booking actions */}
                        <BookingActionsPanel
                            booking={booking}
                            verificationRequired={verificationRequired}
                            onRequireVerification={handleRequireVerification}
                            onRefresh={handleRefresh}
                            onUpdated={handleActionUpdated}
                        />

                        <ReviewBookingSection
                            booking={booking}
                            onSubmitted={setActionSuccess}
                            onRefresh={handleRefresh}
                        />

                        {/* Rental dates & pricing */}
                        <section className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-3 rounded-lg border bg-card p-4">
                                <h2 className="text-sm font-semibold">Rental schedule (IST)</h2>
                                <dl className="space-y-2 text-sm">
                                    <div className="flex justify-between gap-2">
                                        <dt className="text-muted-foreground">Start date</dt>
                                        <dd className="font-medium">
                                            {formatIstCalendarDate(booking.startDate)}
                                        </dd>
                                    </div>
                                    <div className="flex justify-between gap-2">
                                        <dt className="text-muted-foreground">
                                            {booking.status === "ACTIVE"
                                                ? "Scheduled return date"
                                                : "End date"}
                                        </dt>
                                        <dd className="font-medium">
                                            {formatIstCalendarDate(booking.endDate)}
                                        </dd>
                                    </div>
                                    <div className="flex justify-between gap-2">
                                        <dt className="text-muted-foreground">Duration</dt>
                                        <dd>
                                            {booking.durationDays}{" "}
                                            {booking.durationDays === 1 ? "day" : "days"}
                                        </dd>
                                    </div>
                                </dl>
                            </div>

                            <div className="space-y-3 rounded-lg border bg-card p-4">
                                <h2 className="text-sm font-semibold">Quoted pricing</h2>
                                <dl className="space-y-2 text-sm">
                                    <div className="flex justify-between gap-2">
                                        <dt className="text-muted-foreground">Daily price at booking</dt>
                                        <dd>{formatInr(booking.dailyPrice)}</dd>
                                    </div>
                                    <div className="flex justify-between gap-2 border-t pt-2 font-semibold">
                                        <dt>Quoted rental total</dt>
                                        <dd>{formatInr(booking.totalPrice)}</dd>
                                    </div>
                                </dl>
                            </div>
                        </section>

                        {/* Participants */}
                        <section className="grid gap-4 sm:grid-cols-2">
                            <div className="flex items-center gap-3 rounded-lg border bg-card p-4">
                                {booking.lender.avatarUrl ? (
                                    <img
                                        src={booking.lender.avatarUrl}
                                        alt={booking.lender.name}
                                        className="size-10 shrink-0 rounded-full object-cover"
                                    />
                                ) : (
                                    <div
                                        aria-hidden="true"
                                        className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-sm font-medium"
                                    >
                                        {booking.lender.name.charAt(0).toUpperCase()}
                                    </div>
                                )}
                                <div className="min-w-0">
                                    <p className="text-xs text-muted-foreground">
                                        Lender
                                        {currentUserId === booking.lender.id ? " (You)" : ""}
                                    </p>
                                    <p className="truncate text-sm font-medium">
                                        {booking.lender.name}
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-3 rounded-lg border bg-card p-4">
                                {booking.borrower.avatarUrl ? (
                                    <img
                                        src={booking.borrower.avatarUrl}
                                        alt={booking.borrower.name}
                                        className="size-10 shrink-0 rounded-full object-cover"
                                    />
                                ) : (
                                    <div
                                        aria-hidden="true"
                                        className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-sm font-medium"
                                    >
                                        {booking.borrower.name.charAt(0).toUpperCase()}
                                    </div>
                                )}
                                <div className="min-w-0">
                                    <p className="text-xs text-muted-foreground">
                                        Borrower
                                        {currentUserId === booking.borrower.id ? " (You)" : ""}
                                    </p>
                                    <p className="truncate text-sm font-medium">
                                        {booking.borrower.name}
                                    </p>
                                </div>
                            </div>
                        </section>

                        {/* State-dependent contact details */}
                        <section className="space-y-3 rounded-lg border bg-card p-4">
                            <h2 className="text-sm font-semibold">
                                {getContactSectionHeading(booking.myRole)}
                            </h2>

                            {showContact ? (
                                <div className="space-y-2 text-sm">
                                    {emailHref && sharedContact?.email && (
                                        <p className="flex min-w-0 items-center gap-2 break-all">
                                            <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                            <a
                                                href={emailHref}
                                                className="font-medium text-primary underline-offset-4 hover:underline"
                                            >
                                                {sharedContact.email}
                                            </a>
                                        </p>
                                    )}

                                    {phoneHref && sharedContact?.phone && (
                                        <p className="flex items-center gap-2">
                                            <Phone className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                            <a
                                                href={phoneHref}
                                                className="font-medium text-primary underline-offset-4 hover:underline"
                                            >
                                                {sharedContact.phone}
                                            </a>
                                        </p>
                                    )}

                                    <p className="text-xs text-muted-foreground">
                                        Shared contact details are available while this booking is confirmed or active and are removed after closure.
                                    </p>
                                </div>
                            ) : booking.status === "PENDING" ? (
                                <p className="text-sm text-muted-foreground">
                                    Consented contact information becomes available after lender approval.
                                </p>
                            ) : booking.status === "CONFIRMED" || booking.status === "ACTIVE" ? (
                                <p className="text-sm text-muted-foreground">
                                    No contact details are currently available for this booking.
                                </p>
                            ) : (
                                <p className="text-sm text-muted-foreground">
                                    Contact information is no longer available for closed bookings.
                                </p>
                            )}
                        </section>

                        {/* Timeline & closure metadata */}
                        <section className="space-y-3 rounded-lg border bg-card p-4">
                            <h2 className="text-sm font-semibold">Timeline & status details</h2>

                            {booking.status === "PENDING" && (
                                <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                                    {formatPendingDeadlineLabel(booking.myRole)}{" "}
                                    <strong>{formatIstTimestamp(booking.pendingExpiresAt)}</strong>
                                </p>
                            )}

                            {booking.status === "CONFIRMED" && (
                                <p className="rounded-md border border-blue-300 bg-blue-50 px-3 py-2 text-xs text-blue-900 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
                                    Pickup (no-show) deadline:{" "}
                                    <strong>{formatIstTimestamp(booking.noShowExpiresAt)}</strong>
                                </p>
                            )}

                            <ol className="space-y-2 border-l pl-4 text-sm">
                                <li className="space-y-0.5">
                                    <p className="font-medium">Request created</p>
                                    <p className="text-xs text-muted-foreground">
                                        {formatIstTimestamp(booking.createdAt)}
                                    </p>
                                </li>

                                {booking.approvedAt && (
                                    <li className="space-y-0.5">
                                        <p className="font-medium">Booking approved</p>
                                        <p className="text-xs text-muted-foreground">
                                            {formatIstTimestamp(booking.approvedAt)}
                                        </p>
                                    </li>
                                )}

                                {booking.actualHandoverAt && (
                                    <li className="space-y-0.5">
                                        <p className="font-medium">Actual handover</p>
                                        <p className="text-xs text-muted-foreground">
                                            {formatIstTimestamp(booking.actualHandoverAt)}
                                        </p>
                                    </li>
                                )}

                                {booking.actualReturnAt && (
                                    <li className="space-y-0.5">
                                        <p className="font-medium">Actual return</p>
                                        <p className="text-xs text-muted-foreground">
                                            {formatIstTimestamp(booking.actualReturnAt)}
                                        </p>
                                    </li>
                                )}

                                {booking.closedAt && (
                                    <li className="space-y-0.5">
                                        <p className="font-medium">
                                            Booking closed
                                            {booking.closedReason
                                                ? ` — ${formatBookingClosedReason(booking.closedReason)}`
                                                : ""}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {formatIstTimestamp(booking.closedAt)}
                                        </p>
                                    </li>
                                )}
                            </ol>

                            {(cancelledByLabel || booking.reasonDetail) && (
                                <dl className="grid gap-2 border-t pt-3 text-sm sm:grid-cols-2">
                                    {cancelledByLabel && (
                                        <div>
                                            <dt className="text-xs text-muted-foreground">
                                                Cancelled by
                                            </dt>
                                            <dd>{cancelledByLabel}</dd>
                                        </div>
                                    )}

                                    {booking.reasonDetail && (
                                        <div className="sm:col-span-2">
                                            <dt className="text-xs text-muted-foreground">
                                                Reason detail
                                            </dt>
                                            <dd className="whitespace-pre-line break-words">
                                                {booking.reasonDetail}
                                            </dd>
                                        </div>
                                    )}
                                </dl>
                            )}
                        </section>
                    </div>
                )}
            </main>
        </div>
    );
}
