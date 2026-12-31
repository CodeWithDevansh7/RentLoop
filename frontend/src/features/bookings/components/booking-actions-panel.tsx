import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/use-auth";
import { formatInr } from "@/features/listings/listing-utils";
import {
    approveBooking,
    cancelBooking,
    rejectBooking,
} from "../bookings-api";
import type { BookingDetail, ContactMethod } from "../booking.types";
import {
    BOOKING_CANCEL_REASON_PRESETS,
    MAX_BOOKING_REASON_LENGTH,
    buildApproveBookingPayload,
    buildCancelBookingPayload,
    buildRejectBookingPayload,
    formatBookingApiError,
    getVisibleBookingActions,
    isAmbiguousBookingError,
    shouldRefreshBookingAfterError,
    validateBookingReason,
    validateContactMethods,
} from "../booking-utils";
import { VerificationCodeSection } from "./verification-code-section";

type ActionDialog = "approve" | "reject" | "cancel" | null;

const OTHER_REASON = "__OTHER__";

export interface BookingActionsPanelProps {
    booking: BookingDetail;
    verificationRequired: boolean;
    onRequireVerification: () => void;
    onRefresh: () => void;
    onUpdated: (updated: BookingDetail, message: string) => void;
}

export function BookingActionsPanel({
    booking,
    verificationRequired,
    onRequireVerification,
    onRefresh,
    onUpdated,
}: BookingActionsPanelProps) {
    const { state: authState } = useAuth();
    const user = authState.status === "authenticated" ? authState.user : null;

    const {
        canApprove,
        canReject,
        canCancel,
        canGenerateHandover,
        canVerifyHandover,
        canGenerateReturn,
        canVerifyReturn,
    } = getVisibleBookingActions(booking.allowedActions);

    const hasVerificationActions =
        canGenerateHandover ||
        canVerifyHandover ||
        canGenerateReturn ||
        canVerifyReturn;

    const [activeDialog, setActiveDialog] = useState<ActionDialog>(null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");
    const [ambiguousError, setAmbiguousError] = useState(false);

    // Approve state (never preselected)
    const [contactMethods, setContactMethods] = useState<ContactMethod[]>([]);

    // Reject state
    const [rejectReason, setRejectReason] = useState("");

    // Cancel state
    const [cancelChoice, setCancelChoice] = useState<string>("");
    const [cancelCustomReason, setCancelCustomReason] = useState("");

    const mountedRef = useRef(true);
    const mutationSeqRef = useRef(0);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    // Close open dialog if booking ID or status changes.
    useEffect(() => {
        setActiveDialog(null);
        setContactMethods([]);
        setRejectReason("");
        setCancelChoice("");
        setCancelCustomReason("");
        setError("");
        setAmbiguousError(false);
    }, [booking.id, booking.status]);

    if (
        !canApprove &&
        !canReject &&
        !canCancel &&
        !hasVerificationActions &&
        !error &&
        !verificationRequired
    ) {
        return null;
    }

    const hasPhone = Boolean(user?.phone);
    const isConfirmedCancel = booking.status === "CONFIRMED";
    const controlsDisabled = submitting || verificationRequired;

    function openDialog(dialog: Exclude<ActionDialog, null>) {
        setError("");
        setAmbiguousError(false);
        setContactMethods([]);
        setRejectReason("");
        setCancelChoice("");
        setCancelCustomReason("");
        setActiveDialog(dialog);
    }

    function toggleContactMethod(method: ContactMethod) {
        setError("");
        setContactMethods((prev) =>
            prev.includes(method)
                ? prev.filter((item) => item !== method)
                : [...prev, method]
        );
    }

    function handleMutationError(err: unknown, fallback: string) {
        const ambiguous = isAmbiguousBookingError(err);
        const needsRefresh = shouldRefreshBookingAfterError(err);

        setAmbiguousError(ambiguous);
        setError(formatBookingApiError(err, fallback));

        if (needsRefresh) {
            onRequireVerification();
            onRefresh();
        }
    }

    async function handleApprove() {
        if (submitting || verificationRequired) {
            return;
        }

        const consentError = validateContactMethods(contactMethods, hasPhone);
        if (consentError) {
            setError(consentError);
            return;
        }

        const currentSeq = ++mutationSeqRef.current;
        const targetId = booking.id;

        setError("");
        setAmbiguousError(false);
        setSubmitting(true);

        try {
            const result = await approveBooking(
                targetId,
                buildApproveBookingPayload(contactMethods)
            );

            if (!mountedRef.current || mutationSeqRef.current !== currentSeq) {
                return;
            }

            setActiveDialog(null);
            setContactMethods([]);
            onUpdated(
                result.data,
                "Booking approved. The dates are now reserved and consented contact details are shared."
            );
        } catch (err) {
            if (!mountedRef.current || mutationSeqRef.current !== currentSeq) {
                return;
            }

            handleMutationError(err, "Unable to approve booking.");
        } finally {
            if (mountedRef.current && mutationSeqRef.current === currentSeq) {
                setSubmitting(false);
            }
        }
    }

    async function handleReject() {
        if (submitting || verificationRequired) {
            return;
        }

        const reasonError = validateBookingReason(rejectReason, false);
        if (reasonError) {
            setError(reasonError);
            return;
        }

        const currentSeq = ++mutationSeqRef.current;
        const targetId = booking.id;

        setError("");
        setAmbiguousError(false);
        setSubmitting(true);

        try {
            const result = await rejectBooking(
                targetId,
                buildRejectBookingPayload(rejectReason)
            );

            if (!mountedRef.current || mutationSeqRef.current !== currentSeq) {
                return;
            }

            setActiveDialog(null);
            setRejectReason("");
            onUpdated(result.data, "Booking request rejected.");
        } catch (err) {
            if (!mountedRef.current || mutationSeqRef.current !== currentSeq) {
                return;
            }

            handleMutationError(err, "Unable to reject booking.");
        } finally {
            if (mountedRef.current && mutationSeqRef.current === currentSeq) {
                setSubmitting(false);
            }
        }
    }

    async function handleCancel() {
        if (submitting || verificationRequired) {
            return;
        }

        const rawReason =
            cancelChoice === OTHER_REASON ? cancelCustomReason : cancelChoice;

        const reasonError = validateBookingReason(rawReason, isConfirmedCancel);
        if (reasonError) {
            setError(reasonError);
            return;
        }

        const currentSeq = ++mutationSeqRef.current;
        const targetId = booking.id;

        setError("");
        setAmbiguousError(false);
        setSubmitting(true);

        try {
            const result = await cancelBooking(
                targetId,
                buildCancelBookingPayload(rawReason)
            );

            if (!mountedRef.current || mutationSeqRef.current !== currentSeq) {
                return;
            }

            setActiveDialog(null);
            setCancelChoice("");
            setCancelCustomReason("");
            onUpdated(
                result.data,
                isConfirmedCancel
                    ? "Booking cancelled. Reserved dates have been released and shared contact access is closed."
                    : "Booking request cancelled."
            );
        } catch (err) {
            if (!mountedRef.current || mutationSeqRef.current !== currentSeq) {
                return;
            }

            handleMutationError(err, "Unable to cancel booking.");
        } finally {
            if (mountedRef.current && mutationSeqRef.current === currentSeq) {
                setSubmitting(false);
            }
        }
    }

    const inputClass =
        "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50";

    return (
        <section className="space-y-4 rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">Actions</h2>

                <div className="flex flex-wrap items-center gap-2">
                    {canApprove && (
                        <Button
                            type="button"
                            size="sm"
                            disabled={controlsDisabled}
                            onClick={() => openDialog("approve")}
                        >
                            Approve
                        </Button>
                    )}

                    {canReject && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={controlsDisabled}
                            className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => openDialog("reject")}
                        >
                            Reject
                        </Button>
                    )}

                    {canCancel && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={controlsDisabled}
                            className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => openDialog("cancel")}
                        >
                            Cancel booking
                        </Button>
                    )}
                </div>
            </div>

            {verificationRequired && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                >
                    <span>
                        The booking state could not be confirmed or has changed. Refresh to verify the latest status before taking another action.
                    </span>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={submitting}
                        onClick={onRefresh}
                    >
                        Refresh booking
                    </Button>
                </div>
            )}

            {error && (
                <div
                    role="alert"
                    className="space-y-1 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                    <p>{error}</p>
                    {ambiguousError && (
                        <p className="text-xs">
                            Do not blindly repeat this action. Refreshing will check the authoritative booking status.
                        </p>
                    )}
                </div>
            )}

            {/* Approve dialog */}
            {activeDialog === "approve" && (
                <div
                    role="alertdialog"
                    aria-label="Approve booking request"
                    className="space-y-4 rounded-md border bg-muted/30 p-4"
                >
                    <div className="space-y-1">
                        <h3 className="text-sm font-semibold">
                            Confirm booking approval
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            Approving reserves {booking.startDate} to {booking.endDate} and rejects any overlapping pending requests from other borrowers.
                        </p>
                    </div>

                    <div className="flex flex-wrap justify-between gap-2 rounded-md border bg-background p-3 text-sm">
                        <span className="text-muted-foreground">
                            Original quoted price ({booking.durationDays}{" "}
                            {booking.durationDays === 1 ? "day" : "days"} ×{" "}
                            {formatInr(booking.dailyPrice)})
                        </span>
                        <strong>{formatInr(booking.totalPrice)}</strong>
                    </div>

                    <fieldset className="space-y-2 rounded-md border bg-background p-3">
                        <legend className="px-1 text-sm font-medium">
                            Select contact details to share
                        </legend>
                        <p className="text-xs text-muted-foreground">
                            Select at least one method. Shared contacts are visible to the borrower while confirmed/active and removed after closure. Information already seen cannot be recalled.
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
                                Email:{" "}
                                <strong className="font-medium">
                                    {user?.email ?? "—"}
                                </strong>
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
                                    <strong className="font-medium">
                                        {user?.phone}
                                    </strong>
                                ) : (
                                    <span className="text-muted-foreground">
                                        Not added to your profile
                                    </span>
                                )}
                            </span>
                        </label>
                    </fieldset>

                    <div className="flex flex-wrap gap-2">
                        <Button
                            type="button"
                            size="sm"
                            disabled={controlsDisabled || contactMethods.length === 0}
                            onClick={() => void handleApprove()}
                        >
                            {submitting ? "Approving..." : "Confirm approve"}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={submitting}
                            onClick={() => {
                                setActiveDialog(null);
                                setError("");
                            }}
                        >
                            Cancel
                        </Button>
                    </div>
                </div>
            )}

            {/* Reject dialog */}
            {activeDialog === "reject" && (
                <div
                    role="alertdialog"
                    aria-label="Reject booking request"
                    className="space-y-4 rounded-md border bg-muted/30 p-4"
                >
                    <div className="space-y-1">
                        <h3 className="text-sm font-semibold">
                            Confirm booking rejection
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            Rejecting closes this pending request. No dates are reserved.
                        </p>
                    </div>

                    <div className="space-y-1.5">
                        <label
                            htmlFor="reject-reason"
                            className="text-sm font-medium"
                        >
                            Reason (optional)
                        </label>
                        <textarea
                            id="reject-reason"
                            rows={3}
                            maxLength={MAX_BOOKING_REASON_LENGTH}
                            disabled={submitting}
                            value={rejectReason}
                            onChange={(event) => {
                                setRejectReason(event.target.value);
                                setError("");
                            }}
                            placeholder="Optional note for the borrower."
                            className={inputClass}
                        />
                        <p className="text-xs text-muted-foreground">
                            {rejectReason.trim().length}/{MAX_BOOKING_REASON_LENGTH} characters
                        </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={controlsDisabled}
                            onClick={() => void handleReject()}
                        >
                            {submitting ? "Rejecting..." : "Confirm reject"}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={submitting}
                            onClick={() => {
                                setActiveDialog(null);
                                setError("");
                            }}
                        >
                            Cancel
                        </Button>
                    </div>
                </div>
            )}

            {/* Cancel dialog */}
            {activeDialog === "cancel" && (
                <div
                    role="alertdialog"
                    aria-label="Cancel booking"
                    className="space-y-4 rounded-md border bg-muted/30 p-4"
                >
                    <div className="space-y-1">
                        <h3 className="text-sm font-semibold">
                            Confirm cancellation
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            {isConfirmedCancel
                                ? "Cancelling a confirmed booking releases the reserved dates and closes shared contact access. A reason is required."
                                : "Cancelling withdraws this pending booking request. A reason is optional."}
                        </p>
                    </div>

                    <fieldset className="space-y-2">
                        <legend className="text-sm font-medium">
                            Reason {isConfirmedCancel ? "(required)" : "(optional)"}
                        </legend>

                        {BOOKING_CANCEL_REASON_PRESETS.map((preset) => (
                            <label
                                key={preset}
                                className="flex items-center gap-2 text-sm"
                            >
                                <input
                                    type="radio"
                                    name="cancel-reason"
                                    disabled={submitting}
                                    checked={cancelChoice === preset}
                                    onChange={() => {
                                        setCancelChoice(preset);
                                        setError("");
                                    }}
                                />
                                <span>{preset}</span>
                            </label>
                        ))}

                        <label className="flex items-center gap-2 text-sm">
                            <input
                                type="radio"
                                name="cancel-reason"
                                disabled={submitting}
                                checked={cancelChoice === OTHER_REASON}
                                onChange={() => {
                                    setCancelChoice(OTHER_REASON);
                                    setError("");
                                }}
                            />
                            <span>Other (custom explanation)</span>
                        </label>

                        {cancelChoice === OTHER_REASON && (
                            <div className="space-y-1 pt-1">
                                <textarea
                                    rows={3}
                                    maxLength={MAX_BOOKING_REASON_LENGTH}
                                    disabled={submitting}
                                    value={cancelCustomReason}
                                    onChange={(event) => {
                                        setCancelCustomReason(event.target.value);
                                        setError("");
                                    }}
                                    placeholder="Explain why you are cancelling..."
                                    aria-label="Custom cancellation reason"
                                    className={inputClass}
                                />
                                <p className="text-xs text-muted-foreground">
                                    {cancelCustomReason.trim().length}/{MAX_BOOKING_REASON_LENGTH} characters
                                </p>
                            </div>
                        )}
                    </fieldset>

                    <div className="flex flex-wrap gap-2">
                        <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={controlsDisabled}
                            onClick={() => void handleCancel()}
                        >
                            {submitting ? "Cancelling..." : "Confirm cancel"}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={submitting}
                            onClick={() => {
                                setActiveDialog(null);
                                setError("");
                            }}
                        >
                            Keep booking
                        </Button>
                    </div>
                </div>
            )}

            <VerificationCodeSection
                booking={booking}
                canGenerateHandover={canGenerateHandover}
                canVerifyHandover={canVerifyHandover}
                canGenerateReturn={canGenerateReturn}
                canVerifyReturn={canVerifyReturn}
                submitting={submitting}
                verificationRequired={verificationRequired}
                mutationSeqRef={mutationSeqRef}
                setSubmitting={setSubmitting}
                onRequireVerification={onRequireVerification}
                onRefresh={onRefresh}
                onUpdated={onUpdated}
            />
        </section>
    );
}
