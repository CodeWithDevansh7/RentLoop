import { useEffect, useRef, useState } from "react";
import type { FormEvent, MutableRefObject } from "react";
import { KeyRound, RefreshCw, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/features/auth/auth-client";
import { useAuth } from "@/features/auth/use-auth";
import {
    generateHandoverCode,
    generateReturnCode,
    verifyHandoverCode,
    verifyReturnCode,
} from "../bookings-api";
import type {
    BookingDetail,
    GeneratedVerificationCodeDto,
    VerificationOperation,
} from "../booking.types";
import {
    VERIFICATION_CODE_LENGTH,
    formatBookingApiError,
    formatCountdown,
    formatRetryAfterSeconds,
    getVerificationCodeRemainingSeconds,
    isAmbiguousBookingError,
    shouldRefreshBookingAfterError,
    validateVerificationCode,
} from "../booking-utils";

interface VerificationCodeSectionProps {
    booking: BookingDetail;
    canGenerateHandover: boolean;
    canVerifyHandover: boolean;
    canGenerateReturn: boolean;
    canVerifyReturn: boolean;
    submitting: boolean;
    verificationRequired: boolean;
    mutationSeqRef: MutableRefObject<number>;
    setSubmitting: (busy: boolean) => void;
    onRequireVerification: () => void;
    onRefresh: () => void;
    onUpdated: (updated: BookingDetail, message: string) => void;
}

export function VerificationCodeSection({
    booking,
    canGenerateHandover,
    canVerifyHandover,
    canGenerateReturn,
    canVerifyReturn,
    submitting,
    verificationRequired,
    mutationSeqRef,
    setSubmitting,
    onRequireVerification,
    onRefresh,
    onUpdated,
}: VerificationCodeSectionProps) {
    const { state: authState } = useAuth();
    const currentUserId =
        authState.status === "authenticated" ? authState.user.id : null;

    const generateOp: VerificationOperation | null = canGenerateHandover
        ? "HANDOVER"
        : canGenerateReturn
            ? "RETURN"
            : null;

    const verifyOp: VerificationOperation | null = canVerifyHandover
        ? "HANDOVER"
        : canVerifyReturn
            ? "RETURN"
            : null;

    // Transient in-memory state only. Never persisted or logged.
    const [generatedCode, setGeneratedCode] =
        useState<GeneratedVerificationCodeDto | null>(null);
    const [remainingSeconds, setRemainingSeconds] = useState(0);
    const [cooldownUntilMs, setCooldownUntilMs] = useState<number | null>(null);
    const [cooldownRemaining, setCooldownRemaining] = useState(0);

    const [codeInput, setCodeInput] = useState("");
    const [confirmingVerify, setConfirmingVerify] = useState(false);

    const [error, setError] = useState("");
    const [ambiguousError, setAmbiguousError] = useState(false);
    const [ambiguousOp, setAmbiguousOp] = useState<"generate" | "verify" | null>(
        null
    );

    const mountedRef = useRef(true);
    const contextKeyRef = useRef("");
    const contextKey = `${currentUserId ?? ""}:${booking.id}:${booking.status}:${generateOp ?? ""}:${verifyOp ?? ""}`;

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    // Clear sensitive code/input state whenever booking, status, session, or allowed action changes.
    useEffect(() => {
        contextKeyRef.current = contextKey;
        setGeneratedCode(null);
        setRemainingSeconds(0);
        setCooldownUntilMs(null);
        setCooldownRemaining(0);
        setCodeInput("");
        setConfirmingVerify(false);
        setError("");
        setAmbiguousError(false);
        setAmbiguousOp(null);
    }, [contextKey]);

    // Countdown timer for active generated code; clears plaintext code immediately on expiry.
    useEffect(() => {
        if (!generatedCode) {
            setRemainingSeconds(0);
            return;
        }

        const updateRemaining = () => {
            const left = getVerificationCodeRemainingSeconds(
                generatedCode.expiresAt
            );
            setRemainingSeconds(left);

            if (left <= 0) {
                setGeneratedCode(null);
            }
        };

        updateRemaining();
        const interval = window.setInterval(updateRemaining, 1000);
        const onVisibilityChange = () => {
            if (document.visibilityState === "visible") {
                updateRemaining();
            }
        };
        document.addEventListener("visibilitychange", onVisibilityChange);

        return () => {
            window.clearInterval(interval);
            document.removeEventListener("visibilitychange", onVisibilityChange);
        };
    }, [generatedCode]);

    // Countdown timer for cooldown / persistent attempt lockout.
    useEffect(() => {
        if (!cooldownUntilMs) {
            setCooldownRemaining(0);
            return;
        }

        const updateCooldown = () => {
            const left = Math.max(
                0,
                Math.ceil((cooldownUntilMs - Date.now()) / 1000)
            );
            setCooldownRemaining(left);

            if (left <= 0) {
                setCooldownUntilMs(null);
            }
        };

        updateCooldown();
        const interval = window.setInterval(updateCooldown, 1000);
        const onVisibilityChange = () => {
            if (document.visibilityState === "visible") {
                updateCooldown();
            }
        };
        document.addEventListener("visibilitychange", onVisibilityChange);

        return () => {
            window.clearInterval(interval);
            document.removeEventListener("visibilitychange", onVisibilityChange);
        };
    }, [cooldownUntilMs]);

    if (!generateOp && !verifyOp && !error) {
        return null;
    }

    const controlsDisabled = submitting || verificationRequired;

    function applyErrorFeedback(
        err: unknown,
        op: "generate" | "verify",
        fallback: string
    ) {
        const ambiguous = isAmbiguousBookingError(err);
        const shouldRefresh = shouldRefreshBookingAfterError(err);

        setAmbiguousError(ambiguous);
        setAmbiguousOp(ambiguous ? op : null);
        setError(formatBookingApiError(err, fallback));

        if (
            err instanceof ApiError &&
            err.retryAfterSeconds !== undefined &&
            err.retryAfterSeconds > 0
        ) {
            setCooldownUntilMs(Date.now() + err.retryAfterSeconds * 1000);
        }

        if (shouldRefresh) {
            onRequireVerification();
            onRefresh();
        }
    }

    async function handleGenerate(operation: VerificationOperation) {
        if (submitting || verificationRequired || cooldownRemaining > 0) {
            return;
        }

        const currentSeq = ++mutationSeqRef.current;
        const expectedContext = contextKeyRef.current;

        setError("");
        setAmbiguousError(false);
        setAmbiguousOp(null);
        setSubmitting(true);

        try {
            const result =
                operation === "HANDOVER"
                    ? await generateHandoverCode(booking.id)
                    : await generateReturnCode(booking.id);

            if (
                !mountedRef.current ||
                mutationSeqRef.current !== currentSeq ||
                contextKeyRef.current !== expectedContext
            ) {
                return;
            }

            setGeneratedCode(result.data);
            setRemainingSeconds(
                getVerificationCodeRemainingSeconds(result.data.expiresAt)
            );
        } catch (err) {
            if (
                !mountedRef.current ||
                mutationSeqRef.current !== currentSeq ||
                contextKeyRef.current !== expectedContext
            ) {
                return;
            }

            applyErrorFeedback(
                err,
                "generate",
                "Unable to generate verification code."
            );
        } finally {
            if (mountedRef.current && mutationSeqRef.current === currentSeq) {
                setSubmitting(false);
            }
        }
    }

    function handleVerifySubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (controlsDisabled || !verifyOp) {
            return;
        }

        const validationError = validateVerificationCode(codeInput);
        if (validationError) {
            setError(validationError);
            return;
        }

        setError("");
        setConfirmingVerify(true);
    }

    async function handleConfirmVerify(operation: VerificationOperation) {
        if (submitting || verificationRequired || cooldownRemaining > 0) {
            return;
        }

        const validationError = validateVerificationCode(codeInput);
        if (validationError) {
            setError(validationError);
            setConfirmingVerify(false);
            return;
        }

        const submittedCode = codeInput;
        const currentSeq = ++mutationSeqRef.current;
        const expectedContext = contextKeyRef.current;

        setError("");
        setAmbiguousError(false);
        setAmbiguousOp(null);
        setSubmitting(true);

        try {
            const result =
                operation === "HANDOVER"
                    ? await verifyHandoverCode(booking.id, {
                        code: submittedCode,
                    })
                    : await verifyReturnCode(booking.id, {
                        code: submittedCode,
                    });

            if (
                !mountedRef.current ||
                mutationSeqRef.current !== currentSeq ||
                contextKeyRef.current !== expectedContext
            ) {
                return;
            }

            setCodeInput("");
            setConfirmingVerify(false);
            onUpdated(
                result.data,
                operation === "HANDOVER"
                    ? "Handover verified. The rental is now active."
                    : "Return verified. The rental is now completed."
            );
        } catch (err) {
            if (
                !mountedRef.current ||
                mutationSeqRef.current !== currentSeq ||
                contextKeyRef.current !== expectedContext
            ) {
                return;
            }

            setConfirmingVerify(false);
            applyErrorFeedback(
                err,
                "verify",
                "Unable to verify code."
            );
        } finally {
            if (mountedRef.current && mutationSeqRef.current === currentSeq) {
                setSubmitting(false);
            }
        }
    }

    const inputClass =
        "h-9 w-40 max-w-full rounded-md border border-input bg-background px-3 py-1.5 font-mono text-base tracking-[0.2em] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50";

    return (
        <div className="space-y-4 border-t pt-4">
            {/* Generation UI */}
            {generateOp && (
                <div className="space-y-3 rounded-md border bg-muted/30 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                                <KeyRound className="size-4" aria-hidden="true" />
                                {generateOp === "HANDOVER"
                                    ? "Handover verification code"
                                    : "Return verification code"}
                            </h3>
                            <p className="text-xs text-muted-foreground">
                                {generateOp === "HANDOVER"
                                    ? "Generate a one-time code and share it with the lender in person at pickup."
                                    : "Generate a one-time code and share it with the borrower in person upon return."}
                            </p>
                        </div>

                        <Button
                            type="button"
                            size="sm"
                            variant={generatedCode ? "outline" : "default"}
                            disabled={controlsDisabled || cooldownRemaining > 0}
                            onClick={() => void handleGenerate(generateOp)}
                        >
                            {generatedCode ? (
                                <>
                                    <RefreshCw className="size-3.5" aria-hidden="true" />
                                    {submitting ? "Generating..." : "Regenerate code"}
                                </>
                            ) : submitting ? (
                                "Generating..."
                            ) : generateOp === "HANDOVER" ? (
                                "Generate handover code"
                            ) : (
                                "Generate return code"
                            )}
                        </Button>
                    </div>

                    {generatedCode && remainingSeconds > 0 && (
                        <div
                            role="status"
                            className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-background p-3"
                        >
                            <div>
                                <p className="text-xs text-muted-foreground">
                                    One-time code
                                </p>
                                <p
                                    aria-label="Verification code"
                                    className="font-mono text-2xl font-bold tracking-[0.25em] text-foreground"
                                >
                                    {generatedCode.code}
                                </p>
                            </div>
                            <div className="text-right">
                                <p className="text-xs text-muted-foreground">
                                    Expires in
                                </p>
                                <p className="font-mono text-sm font-semibold">
                                    {formatCountdown(remainingSeconds)}
                                </p>
                            </div>
                        </div>
                    )}

                    <p className="text-xs text-muted-foreground">
                        Regenerating a code replaces the previous code and does not reset persistent failed-attempt limits.
                    </p>

                    {cooldownRemaining > 0 && (
                        <p role="status" className="text-xs text-amber-800 dark:text-amber-300">
                            Wait {formatRetryAfterSeconds(cooldownRemaining)} before trying again.
                        </p>
                    )}
                </div>
            )}

            {/* Verification UI */}
            {verifyOp && (
                <div className="space-y-3 rounded-md border bg-muted/30 p-4">
                    <div className="space-y-1">
                        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                            <ShieldCheck className="size-4" aria-hidden="true" />
                            {verifyOp === "HANDOVER"
                                ? "Verify handover"
                                : "Verify return"}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            {verifyOp === "HANDOVER"
                                ? "Enter the 6-digit code shared by the borrower at pickup to start the rental."
                                : "Enter the 6-digit code shared by the lender upon return to complete the rental."}
                        </p>
                    </div>

                    <form
                        onSubmit={handleVerifySubmit}
                        className="flex flex-wrap items-end gap-3"
                    >
                        <div className="space-y-1">
                            <label
                                htmlFor="verification-code-input"
                                className="block text-xs font-medium"
                            >
                                6-digit code
                            </label>
                            <input
                                id="verification-code-input"
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                maxLength={VERIFICATION_CODE_LENGTH}
                                disabled={controlsDisabled || cooldownRemaining > 0}
                                value={codeInput}
                                onChange={(event) => {
                                    setCodeInput(event.target.value);
                                    setConfirmingVerify(false);
                                    setError("");
                                }}
                                placeholder="000000"
                                className={inputClass}
                            />
                        </div>

                        <Button
                            type="submit"
                            size="sm"
                            disabled={
                                controlsDisabled ||
                                cooldownRemaining > 0 ||
                                codeInput.length !== VERIFICATION_CODE_LENGTH
                            }
                        >
                            {verifyOp === "HANDOVER"
                                ? "Verify handover"
                                : "Verify return"}
                        </Button>
                    </form>

                    {confirmingVerify && (
                        <div
                            role="alertdialog"
                            aria-label={`Confirm ${verifyOp.toLowerCase()}`}
                            className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                        >
                            <p>
                                {verifyOp === "HANDOVER"
                                    ? "Confirm item handover? This marks the rental as active."
                                    : "Confirm item return? This completes the rental and closes shared contact access."}
                            </p>
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={controlsDisabled || cooldownRemaining > 0}
                                    onClick={() =>
                                        void handleConfirmVerify(verifyOp)
                                    }
                                >
                                    {submitting
                                        ? "Verifying..."
                                        : verifyOp === "HANDOVER"
                                            ? "Confirm handover"
                                            : "Confirm return"}
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={submitting}
                                    onClick={() => setConfirmingVerify(false)}
                                >
                                    Cancel
                                </Button>
                            </div>
                        </div>
                    )}

                    {cooldownRemaining > 0 && (
                        <p role="status" className="text-xs text-amber-800 dark:text-amber-300">
                            Retry available in {formatRetryAfterSeconds(cooldownRemaining)}.
                        </p>
                    )}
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
                            {ambiguousOp === "generate"
                                ? "The result of this code generation request could not be confirmed and cannot be recovered by refreshing the booking. Do not regenerate automatically."
                                : "Do not blindly resubmit this code. Refreshing will check the authoritative booking status."}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
