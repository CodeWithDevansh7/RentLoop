import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/features/auth/auth-client";
import { getListingAvailability } from "../listings-api";
import type {
    CalendarDayState,
    ListingAvailability,
} from "../listing.types";
import {
    formatMonthLabel,
    getIstToday,
    getMonthGridCells,
    getMonthRange,
    parseIsoDateParts,
    shiftMonth,
} from "../listing-utils";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const DAY_STATE_STYLES: Record<
    CalendarDayState,
    { label: string; cellClass: string; swatchClass: string }
> = {
    AVAILABLE: {
        label: "Available",
        cellClass:
            "border-green-300 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-950/60 dark:text-green-200",
        swatchClass:
            "border-green-400 bg-green-100 dark:border-green-700 dark:bg-green-900/70",
    },
    RESERVED: {
        label: "Reserved",
        cellClass:
            "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200",
        swatchClass:
            "border-red-400 bg-red-100 dark:border-red-700 dark:bg-red-900/70",
    },
    BLOCKED: {
        label: "Blocked",
        cellClass:
            "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
        swatchClass:
            "border-amber-400 bg-amber-100 dark:border-amber-700 dark:bg-amber-900/70",
    },
    PAST: {
        label: "Past",
        cellClass:
            "border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-500",
        swatchClass:
            "border-zinc-300 bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800",
    },
    PHYSICALLY_UNAVAILABLE: {
        label: "Physically Unavailable",
        cellClass:
            "border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-200",
        swatchClass:
            "border-orange-400 bg-orange-100 dark:border-orange-700 dark:bg-orange-900/70",
    },
    UNAVAILABLE: {
        label: "Unavailable",
        cellClass:
            "border-purple-300 bg-purple-50 text-purple-900 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-200",
        swatchClass:
            "border-purple-400 bg-purple-100 dark:border-purple-700 dark:bg-purple-900/70",
    },
};

const LEGEND_ORDER: CalendarDayState[] = [
    "AVAILABLE",
    "RESERVED",
    "BLOCKED",
    "PAST",
    "PHYSICALLY_UNAVAILABLE",
    "UNAVAILABLE",
];

export interface AvailabilityCalendarProps {
    listingId: string;
    title?: string;
    refreshKey?: number;
    onTodayLoaded?: (today: string) => void;
}

export function AvailabilityCalendar({
    listingId,
    title = "Availability calendar",
    refreshKey = 0,
    onTodayLoaded,
}: AvailabilityCalendarProps) {
    const initialMonth = useMemo(() => {
        const { year, month } = parseIsoDateParts(getIstToday());
        return { year, month };
    }, []);

    const [view, setView] = useState(initialMonth);
    const [reloadToken, setReloadToken] = useState(0);
    const [data, setData] = useState<ListingAvailability | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const requestSeq = useRef(0);

    const hasSyncedToday = useRef(false);

    useEffect(() => {
        const controller = new AbortController();
        const currentSeq = ++requestSeq.current;
        const { startDate, endDate } = getMonthRange(view.year, view.month);

        setLoading(true);
        setError("");

        getListingAvailability(listingId, startDate, endDate, controller.signal)
            .then((result) => {
                if (controller.signal.aborted || requestSeq.current !== currentSeq) {
                    return;
                }

                setData(result.data);
                onTodayLoaded?.(result.data.today);

                // Ensure initial view matches backend-provided IST today if browser clock differed.
                if (!hasSyncedToday.current) {
                    hasSyncedToday.current = true;
                    const serverToday = parseIsoDateParts(result.data.today);

                    if (
                        serverToday.year !== view.year ||
                        serverToday.month !== view.month
                    ) {
                        setView({
                            year: serverToday.year,
                            month: serverToday.month,
                        });
                    }
                }
            })
            .catch((err) => {
                if (controller.signal.aborted || requestSeq.current !== currentSeq) {
                    return;
                }

                setData(null);
                setError(
                    err instanceof ApiError
                        ? err.message
                        : "Unable to load availability."
                );
            })
            .finally(() => {
                if (!controller.signal.aborted && requestSeq.current === currentSeq) {
                    setLoading(false);
                }
            });

        return () => controller.abort();
    }, [listingId, view.year, view.month, reloadToken, refreshKey, onTodayLoaded]);

    const dayStateMap = useMemo(() => {
        const map = new Map<string, CalendarDayState>();

        if (data) {
            for (const day of data.days) {
                map.set(day.date, day.state);
            }
        }

        return map;
    }, [data]);

    const gridCells = useMemo(
        () => getMonthGridCells(view.year, view.month),
        [view.year, view.month]
    );

    const backendToday = data?.today ?? null;

    function navigateMonth(delta: number) {
        setView((current) => shiftMonth(current.year, current.month, delta));
    }

    function goToToday() {
        const target = parseIsoDateParts(backendToday ?? getIstToday());
        setView({ year: target.year, month: target.month });
    }

    return (
        <section className="space-y-4 rounded-lg border bg-card p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-lg font-semibold">{title}</h2>
                    <p className="text-xs text-muted-foreground">
                        Dates shown in IST ({data?.timeZone ?? "Asia/Kolkata"})
                        {backendToday ? ` · Today: ${backendToday}` : ""}
                    </p>
                </div>

                <div className="flex items-center gap-1.5">
                    <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label="Previous month"
                        onClick={() => navigateMonth(-1)}
                    >
                        <ChevronLeft />
                    </Button>

                    <span className="min-w-36 text-center text-sm font-medium">
                        {formatMonthLabel(view.year, view.month)}
                    </span>

                    <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label="Next month"
                        onClick={() => navigateMonth(1)}
                    >
                        <ChevronRight />
                    </Button>

                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={goToToday}
                    >
                        Today
                    </Button>
                </div>
            </div>

            {data?.currentlyOverdue && (
                <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-200"
                >
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <p>
                        This item currently has an overdue active rental. Same-day availability may be affected.
                    </p>
                </div>
            )}

            {error && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    <span>{error}</span>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setReloadToken((token) => token + 1)}
                    >
                        Retry
                    </Button>
                </div>
            )}

            <div className="space-y-1.5">
                <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
                    {WEEKDAYS.map((weekday) => (
                        <div key={weekday} className="py-1">
                            {weekday}
                        </div>
                    ))}
                </div>

                <div
                    aria-busy={loading}
                    className={`grid grid-cols-7 gap-1 ${loading ? "opacity-60" : ""}`}
                >
                    {gridCells.map((dateStr, index) => {
                        if (!dateStr) {
                            return <div key={`empty-${index}`} className="h-10 sm:h-11" />;
                        }

                        const dayNumber = Number(dateStr.slice(8, 10));
                        const state = dayStateMap.get(dateStr);
                        const style = state ? DAY_STATE_STYLES[state] : null;
                        const isToday = backendToday === dateStr;

                        return (
                            <div
                                key={dateStr}
                                title={
                                    style
                                        ? `${dateStr}: ${style.label}${isToday ? " (Today)" : ""}`
                                        : dateStr
                                }
                                aria-label={
                                    style
                                        ? `${dateStr}, ${style.label}${isToday ? ", Today" : ""}`
                                        : dateStr
                                }
                                className={[
                                    "flex h-10 flex-col items-center justify-center rounded-md border text-xs font-medium sm:h-11 sm:text-sm",
                                    style
                                        ? style.cellClass
                                        : "border-border bg-background text-muted-foreground",
                                    isToday ? "ring-2 ring-foreground ring-offset-1" : "",
                                ].join(" ")}
                            >
                                <span>{dayNumber}</span>
                            </div>
                        );
                    })}
                </div>
            </div>

            {loading && (
                <p role="status" className="text-xs text-muted-foreground">
                    Loading availability...
                </p>
            )}

            <ul className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-3 text-xs text-muted-foreground">
                {LEGEND_ORDER.map((state) => {
                    const style = DAY_STATE_STYLES[state];
                    return (
                        <li key={state} className="flex items-center gap-1.5">
                            <span
                                aria-hidden="true"
                                className={`inline-block size-3 rounded-sm border ${style.swatchClass}`}
                            />
                            <span>{style.label}</span>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
