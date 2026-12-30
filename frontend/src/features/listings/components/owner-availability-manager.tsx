import { useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import { AvailabilityCalendar } from "./availability-calendar";
import { formatListingApiError } from "../listing-form-utils";
import {
    blockListingDates,
    unblockListingDates,
} from "../listings-api";
import {
    addDaysToIsoDate,
    getIstToday,
    validateBlockDateRange,
} from "../listing-utils";

interface OwnerAvailabilityManagerProps {
    listingId: string;
}

export function OwnerAvailabilityManager({
    listingId,
}: OwnerAvailabilityManagerProps) {
    const [backendToday, setBackendToday] = useState<string | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);

    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");

    const [pendingAction, setPendingAction] = useState<"block" | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    const handleTodayLoaded = useCallback((today: string) => {
        setBackendToday(today);
    }, []);

    const effectiveToday = backendToday ?? getIstToday();
    const minDate = addDaysToIsoDate(effectiveToday, 1);
    const maxDate = addDaysToIsoDate(effectiveToday, 365);

    const inputClass =
        "h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50";

    function handleRequestBlock() {
        setError("");
        setSuccess("");

        const validationError = validateBlockDateRange(
            startDate,
            endDate,
            effectiveToday
        );

        if (validationError) {
            setError(validationError);
            setPendingAction(null);
            return;
        }

        setPendingAction("block");
    }

    async function handleConfirmBlock() {
        if (submitting) {
            return;
        }

        setError("");
        setSuccess("");

        const validationError = validateBlockDateRange(
            startDate,
            endDate,
            effectiveToday
        );

        if (validationError) {
            setError(validationError);
            setPendingAction(null);
            return;
        }

        setSubmitting(true);

        try {
            const result = await blockListingDates(
                listingId,
                startDate,
                endDate
            );

            const { addedDays, rejectedPendingCount } = result.data;

            const parts = [
                addedDays === 0
                    ? "Selected dates were already blocked (no new days added)."
                    : `Blocked ${addedDays} ${addedDays === 1 ? "day" : "days"} (${startDate} to ${endDate}).`,
            ];

            if (rejectedPendingCount > 0) {
                parts.push(
                    `Rejected ${rejectedPendingCount} overlapping pending booking ${rejectedPendingCount === 1 ? "request" : "requests"}.`
                );
            }

            setSuccess(parts.join(" "));
            setPendingAction(null);
            setRefreshKey((key) => key + 1);
        } catch (err) {
            setPendingAction(null);
            setError(
                formatListingApiError(err, "Unable to block the selected dates.")
            );
        } finally {
            setSubmitting(false);
        }
    }

    async function handleUnblock() {
        if (submitting) {
            return;
        }

        setError("");
        setSuccess("");
        setPendingAction(null);

        const validationError = validateBlockDateRange(
            startDate,
            endDate,
            effectiveToday
        );

        if (validationError) {
            setError(validationError);
            return;
        }

        setSubmitting(true);

        try {
            const result = await unblockListingDates(
                listingId,
                startDate,
                endDate
            );

            const { removedDays } = result.data;

            setSuccess(
                removedDays === 0
                    ? "No manual blocks found in the selected range."
                    : `Removed ${removedDays} blocked ${removedDays === 1 ? "day" : "days"} (${startDate} to ${endDate}).`
            );
            setRefreshKey((key) => key + 1);
        } catch (err) {
            setError(
                formatListingApiError(err, "Unable to unblock the selected dates.")
            );
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <section className="space-y-4">
            <AvailabilityCalendar
                listingId={listingId}
                title="Manage availability"
                refreshKey={refreshKey}
                onTodayLoaded={handleTodayLoaded}
            />

            <div className="space-y-4 rounded-lg border bg-card p-4 sm:p-6">
                <div className="space-y-1">
                    <h3 className="text-base font-semibold">
                        Block or unblock personal-use dates
                    </h3>
                    <p className="text-xs text-muted-foreground">
                        Dates are inclusive IST calendar dates from {minDate} to {maxDate} (max 90 days per request).
                        Unblocking removes only manual blocks; reservations cannot be removed here and rejected requests are not restored.
                    </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                        <label htmlFor="block-start-date" className="text-sm font-medium">
                            Start date
                        </label>
                        <input
                            id="block-start-date"
                            type="date"
                            min={minDate}
                            max={maxDate}
                            disabled={submitting}
                            value={startDate}
                            onChange={(event) => {
                                setStartDate(event.target.value);
                                setPendingAction(null);
                            }}
                            className={inputClass}
                        />
                    </div>

                    <div className="space-y-1.5">
                        <label htmlFor="block-end-date" className="text-sm font-medium">
                            End date
                        </label>
                        <input
                            id="block-end-date"
                            type="date"
                            min={minDate}
                            max={maxDate}
                            disabled={submitting}
                            value={endDate}
                            onChange={(event) => {
                                setEndDate(event.target.value);
                                setPendingAction(null);
                            }}
                            className={inputClass}
                        />
                    </div>
                </div>

                {pendingAction === "block" && (
                    <div
                        role="alertdialog"
                        aria-label="Confirm blocking dates"
                        className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                    >
                        <p>
                            Block <strong>{startDate}</strong> to <strong>{endDate}</strong>?
                            Blocking these dates can reject overlapping pending booking requests.
                            If any date has a confirmed reservation, the entire request will fail without partial blocking.
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="button"
                                size="sm"
                                disabled={submitting}
                                onClick={() => void handleConfirmBlock()}
                            >
                                {submitting ? "Blocking..." : "Confirm block"}
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={submitting}
                                onClick={() => setPendingAction(null)}
                            >
                                Cancel
                            </Button>
                        </div>
                    </div>
                )}

                {error && (
                    <div
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    >
                        <span>{error}</span>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={submitting}
                            onClick={() => setRefreshKey((key) => key + 1)}
                        >
                            Refresh calendar
                        </Button>
                    </div>
                )}

                {success && (
                    <p role="status" className="text-sm text-green-700 dark:text-green-400">
                        {success}
                    </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        disabled={submitting}
                        onClick={handleRequestBlock}
                    >
                        Block dates
                    </Button>

                    <Button
                        type="button"
                        variant="outline"
                        disabled={submitting}
                        onClick={() => void handleUnblock()}
                    >
                        {submitting ? "Updating..." : "Unblock dates"}
                    </Button>
                </div>
            </div>
        </section>
    );
}
