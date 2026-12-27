import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/features/auth/auth-client";
import { useAuth } from "@/features/auth/use-auth";
import { getListingAvailability } from "@/features/listings/listings-api";
import type { ListingDetail } from "@/features/listings/listing.types";
import {
    formatInr,
    getIstToday,
    inclusiveDays,
} from "@/features/listings/listing-utils";
import { createBooking } from "../bookings-api";
import type { BookingDetail, ContactMethod } from "../booking.types";
import {
    buildCreateBookingPayload,
    estimateBookingTotal,
    formatBookingApiError,
    getEffectiveMaxRentalDays,
    getUnavailableDates,
    isAmbiguousBookingError,
    validateBookingDateRange,
    validateContactMethods,
} from "../booking-utils";

type AvailabilityCheckState =
    | { status: "idle" }
    | { status: "loading" }
    | { status: "available" }
    | { status: "unavailable"; dates: string[] }
    | { status: "error"; message: string };

export interface BookingRequestFormProps {
    listing: ListingDetail;
    backendToday: string | null;
    availabilityRefreshKey?: number;
    onAvailabilityRefresh: () => void;
    onBookingCreated: (booking: BookingDetail) => void;
}

export function BookingRequestForm({
    listing,
    backendToday,
    availabilityRefreshKey = 0,
    onAvailabilityRefresh,
    onBookingCreated,
}: BookingRequestFormProps) {
    const { state: authState } = useAuth();

    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [contactMethods, setContactMethods] = useState<ContactMethod[]>([]);

    const [availabilityCheck, setAvailabilityCheck] =
        useState<AvailabilityCheckState>({ status: "idle" });
    const availabilitySeq = useRef(0);

    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState("");
    const [ambiguousError, setAmbiguousError] = useState(false);
    const [createdBooking, setCreatedBooking] = useState<BookingDetail | null>(
        null
    );

    const effectiveToday = backendToday ?? getIstToday();
    const maxRentalDays = getEffectiveMaxRentalDays(listing.maxRentalDays);

    const dateValidationError = useMemo(() => {
        if (!startDate || !endDate) {
            return null;
        }

        return validateBookingDateRange(
            startDate,
            endDate,
            effectiveToday,
            listing.maxRentalDays
        );
    }, [startDate, endDate, effectiveToday, listing.maxRentalDays]);

    const durationDays = useMemo(() => {
        if (!startDate || !endDate || dateValidationError) {
            return null;
        }

        return inclusiveDays(startDate, endDate);
    }, [startDate, endDate, dateValidationError]);

    const estimatedTotal = useMemo(() => {
        if (durationDays === null) {
            return null;
        }

        return estimateBookingTotal(listing.dailyPrice, durationDays);
    }, [listing.dailyPrice, durationDays]);

    const isEligibleBorrower =
        authState.status === "authenticated" &&
        authState.user.onboarded &&
        authState.user.id !== listing.owner.id;

    // Verify exact selected date range against backend availability endpoint.
    useEffect(() => {
        if (!isEligibleBorrower || !startDate || !endDate || dateValidationError) {
            setAvailabilityCheck({ status: "idle" });
            return;
        }

        const controller = new AbortController();
        const currentSeq = ++availabilitySeq.current;

        setAvailabilityCheck({ status: "loading" });

        getListingAvailability(listing.id, startDate, endDate, controller.signal)
            .then((result) => {
                if (
                    controller.signal.aborted ||
                    availabilitySeq.current !== currentSeq
                ) {
                    return;
                }

                const unavailableDates = getUnavailableDates(
                    result.data.days,
                    startDate,
                    endDate
                );

                if (unavailableDates.length > 0) {
                    setAvailabilityCheck({
                        status: "unavailable",
                        dates: unavailableDates,
                    });
                } else {
                    setAvailabilityCheck({ status: "available" });
                }
            })
            .catch((error) => {
                if (
                    controller.signal.aborted ||
                    availabilitySeq.current !== currentSeq
                ) {
                    return;
                }

                setAvailabilityCheck({
                    status: "error",
                    message:
                        error instanceof ApiError
                            ? error.message
                            : "Unable to verify availability for the selected dates.",
                });
            });

        return () => controller.abort();
    }, [
        isEligibleBorrower,
        listing.id,
        startDate,
        endDate,
        dateValidationError,
        availabilityRefreshKey,
    ]);

    if (authState.status !== "authenticated") {
        return (
            <section className="space-y-3 rounded-lg border bg-card p-4 sm:p-6">
                <h2 className="text-lg font-semibold">Request a booking</h2>
                <p className="text-sm text-muted-foreground">
                    Sign in with Google to request rental dates for this item.
                </p>
                <Link
                    to="/login"
                    className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                    Sign in to request booking
                </Link>
            </section>
        );
    }

    const { user } = authState;

    if (!user.onboarded) {
        return (
            <section className="space-y-3 rounded-lg border bg-card p-4 sm:p-6">
                <h2 className="text-lg font-semibold">Request a booking</h2>
                <p className="text-sm text-muted-foreground">
                    Complete your onboarding to request rentals on RentLoop.
                </p>
                <Link
                    to="/onboarding"
                    className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                    Complete onboarding
                </Link>
            </section>
        );
    }

    if (user.id === listing.owner.id || listing.status !== "PUBLISHED") {
        return null;
    }

    const hasPhone = Boolean(user.phone);

    function toggleContactMethod(method: ContactMethod) {
        setSubmitError("");
        setContactMethods((prev) =>
            prev.includes(method)
                ? prev.filter((item) => item !== method)
                : [...prev, method]
        );
    }

    const canSubmit =
        !submitting &&
        Boolean(startDate && endDate) &&
        dateValidationError === null &&
        availabilityCheck.status === "available" &&
        contactMethods.length > 0 &&
        validateContactMethods(contactMethods, hasPhone) === null;

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (submitting) {
            return;
        }

        setSubmitError("");
        setAmbiguousError(false);

        const dateError = validateBookingDateRange(
            startDate,
            endDate,
            effectiveToday,
            listing.maxRentalDays
        );
        if (dateError) {
            setSubmitError(dateError);
            return;
        }

        if (availabilityCheck.status !== "available") {
            setSubmitError(
                "Please wait until availability is verified as available for all selected dates."
            );
            return;
        }

        const consentError = validateContactMethods(contactMethods, hasPhone);
        if (consentError) {
            setSubmitError(consentError);
            return;
        }

        const payload = buildCreateBookingPayload(
            listing.id,
            startDate,
            endDate,
            contactMethods
        );

        setSubmitting(true);

        try {
            const result = await createBooking(payload);
            setCreatedBooking(result.data);
            setStartDate("");
            setEndDate("");
            setContactMethods([]);
            onBookingCreated(result.data);
        } catch (error) {
            setAmbiguousError(isAmbiguousBookingError(error));
            setSubmitError(
                formatBookingApiError(
                    error,
                    "Unable to submit booking request."
                )
            );

            if (
                error instanceof ApiError &&
                (error.code === "BOOKING_CONFLICT" ||
                    error.code === "LISTING_UNAVAILABLE")
            ) {
                onAvailabilityRefresh();
            }
        } finally {
            setSubmitting(false);
        }
    }

    const inputClass =
        "h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50";

    if (createdBooking) {
        return (
            <section
                role="status"
                className="space-y-4 rounded-lg border border-green-300 bg-green-50 p-4 text-green-950 sm:p-6"
            >
                <div className="space-y-1">
                    <h2 className="text-lg font-semibold">
                        Booking request submitted
                    </h2>
                    <p className="text-sm">
                        Status: <strong>{createdBooking.status}</strong>. Your request is pending lender approval.
                        Dates are <strong>not reserved</strong> until the lender approves this booking.
                    </p>
                </div>

                <dl className="grid gap-2 rounded-md border border-green-200 bg-background/80 p-3 text-sm sm:grid-cols-2">
                    <div>
                        <dt className="text-xs text-muted-foreground">Booking ID</dt>
                        <dd className="font-mono text-xs">{createdBooking.id}</dd>
                    </div>
                    <div>
                        <dt className="text-xs text-muted-foreground">Dates (IST)</dt>
                        <dd>
                            {createdBooking.startDate} to {createdBooking.endDate} (
                            {createdBooking.durationDays}{" "}
                            {createdBooking.durationDays === 1 ? "day" : "days"})
                        </dd>
                    </div>
                    <div>
                        <dt className="text-xs text-muted-foreground">
                            Quoted daily price
                        </dt>
                        <dd>{formatInr(createdBooking.dailyPrice)}</dd>
                    </div>
                    <div>
                        <dt className="text-xs text-muted-foreground">
                            Authoritative total
                        </dt>
                        <dd className="font-semibold">
                            {formatInr(createdBooking.totalPrice)}
                        </dd>
                    </div>
                </dl>

                <p className="text-xs text-muted-foreground">
                    Booking detail pages will be available in Phase 8.7.2.
                </p>

                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCreatedBooking(null)}
                >
                    Request different dates
                </Button>
            </section>
        );
    }

    return (
        <section className="space-y-4 rounded-lg border bg-card p-4 sm:p-6">
            <div className="space-y-1">
                <h2 className="text-lg font-semibold">Request a booking</h2>
                <p className="text-xs text-muted-foreground">
                    Select inclusive IST dates from {effectiveToday} (max {maxRentalDays}{" "}
                    {maxRentalDays === 1 ? "day" : "days"}). Pending requests do not reserve dates until approved.
                </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                        <label
                            htmlFor="booking-start-date"
                            className="text-sm font-medium"
                        >
                            Start date
                        </label>
                        <input
                            id="booking-start-date"
                            type="date"
                            required
                            min={effectiveToday}
                            disabled={submitting}
                            value={startDate}
                            onChange={(event) => {
                                setStartDate(event.target.value);
                                setSubmitError("");
                                setAmbiguousError(false);
                            }}
                            className={inputClass}
                        />
                    </div>

                    <div className="space-y-1.5">
                        <label
                            htmlFor="booking-end-date"
                            className="text-sm font-medium"
                        >
                            End date
                        </label>
                        <input
                            id="booking-end-date"
                            type="date"
                            required
                            min={startDate || effectiveToday}
                            disabled={submitting}
                            value={endDate}
                            onChange={(event) => {
                                setEndDate(event.target.value);
                                setSubmitError("");
                                setAmbiguousError(false);
                            }}
                            className={inputClass}
                        />
                    </div>
                </div>

                {dateValidationError && (
                    <p role="alert" className="text-sm text-destructive">
                        {dateValidationError}
                    </p>
                )}

                {!dateValidationError && availabilityCheck.status === "loading" && (
                    <p role="status" className="text-sm text-muted-foreground">
                        Checking availability for selected dates...
                    </p>
                )}

                {!dateValidationError && availabilityCheck.status === "available" && (
                    <p role="status" className="text-sm text-green-700">
                        Selected dates are currently available.
                    </p>
                )}

                {!dateValidationError &&
                    availabilityCheck.status === "unavailable" && (
                        <p role="alert" className="text-sm text-destructive">
                            Unavailable date
                            {availabilityCheck.dates.length === 1 ? "" : "s"}:{" "}
                            {availabilityCheck.dates.join(", ")}. Choose different dates.
                        </p>
                    )}

                {!dateValidationError && availabilityCheck.status === "error" && (
                    <div
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive"
                    >
                        <span>{availabilityCheck.message}</span>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={onAvailabilityRefresh}
                        >
                            Retry check
                        </Button>
                    </div>
                )}

                {/* Rental price preview */}
                <div className="space-y-1.5 rounded-md border bg-muted/40 p-3 text-sm">
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Daily price</span>
                        <span>{formatInr(listing.dailyPrice)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Duration</span>
                        <span>
                            {durationDays !== null
                                ? `${durationDays} ${durationDays === 1 ? "day" : "days"}`
                                : "—"}
                        </span>
                    </div>
                    <div className="flex justify-between border-t pt-1.5 font-semibold">
                        <span>Estimated total</span>
                        <span>
                            {estimatedTotal !== null
                                ? formatInr(estimatedTotal)
                                : "—"}
                        </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        The backend quote returned upon submission is authoritative if the listing price changes.
                    </p>
                </div>

                {/* Contact-sharing consent */}
                <fieldset className="space-y-2 rounded-md border p-3">
                    <legend className="px-1 text-sm font-medium">
                        Contact sharing consent
                    </legend>
                    <p className="text-xs text-muted-foreground">
                        Select at least one contact method to share with the lender only after booking approval.
                        Contact details are no longer exposed after closure. Information already seen cannot be recalled.
                    </p>

                    <label className="flex items-start gap-2 text-sm">
                        <input
                            type="checkbox"
                            disabled={submitting}
                            checked={contactMethods.includes("EMAIL")}
                            onChange={() => toggleContactMethod("EMAIL")}
                            className="mt-1"
                        />
                        <span>
                            Email: <strong className="font-medium">{user.email}</strong>
                        </span>
                    </label>

                    <label className="flex items-start gap-2 text-sm">
                        <input
                            type="checkbox"
                            disabled={submitting || !hasPhone}
                            checked={hasPhone && contactMethods.includes("PHONE")}
                            onChange={() => toggleContactMethod("PHONE")}
                            className="mt-1"
                        />
                        <span>
                            Phone:{" "}
                            {hasPhone ? (
                                <strong className="font-medium">{user.phone}</strong>
                            ) : (
                                <span className="text-muted-foreground">
                                    Not added to your profile
                                </span>
                            )}
                        </span>
                    </label>
                </fieldset>

                {submitError && (
                    <div
                        role="alert"
                        className="space-y-1 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    >
                        <p>{submitError}</p>
                        {ambiguousError && (
                            <p className="text-xs">
                                Do not blindly resubmit. Check your outgoing bookings before explicitly retrying.
                            </p>
                        )}
                    </div>
                )}

                <Button type="submit" disabled={!canSubmit}>
                    {submitting ? "Submitting request..." : "Request Booking"}
                </Button>
            </form>
        </section>
    );
}
