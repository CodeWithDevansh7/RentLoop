import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import {
    formatMonthDayBlock,
    type UpcomingExchangeItem,
} from "../dashboard-utils";

interface UpcomingExchangesProps {
    items: UpcomingExchangeItem[];
    loading: boolean;
    error: string;
    onRetry: () => void;
}

export function UpcomingExchanges({
    items,
    loading,
    error,
    onRetry,
}: UpcomingExchangesProps) {
    return (
        <section
            aria-labelledby="upcoming-exchanges-heading"
            className="rounded-xl border bg-card"
        >
            <div className="border-b px-4 py-3.5 sm:px-5">
                <h2
                    id="upcoming-exchanges-heading"
                    className="text-base font-semibold tracking-tight"
                >
                    Upcoming exchanges
                </h2>
            </div>

            {loading ? (
                <p
                    role="status"
                    className="px-4 py-6 text-center text-sm text-muted-foreground sm:px-5"
                >
                    Loading schedule...
                </p>
            ) : error ? (
                <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-5 text-sm text-destructive sm:px-5"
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
            ) : items.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground sm:px-5">
                    No upcoming exchanges scheduled.
                </p>
            ) : (
                <ul className="divide-y">
                    {items.map((item) => {
                        const { month, day } = formatMonthDayBlock(item.date);
                        return (
                            <li key={item.booking.id}>
                                <Link
                                    to={`/bookings/${item.booking.id}`}
                                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none sm:px-5"
                                >
                                    <div className="flex w-11 shrink-0 flex-col items-center justify-center rounded-md border bg-muted/50 py-1 text-center">
                                        <span className="text-[10px] font-medium text-muted-foreground uppercase">
                                            {month}
                                        </span>
                                        <span className="text-sm font-semibold leading-tight tabular-nums">
                                            {day}
                                        </span>
                                    </div>

                                    <div className="min-w-0 flex-1 space-y-0.5">
                                        <p className="break-words text-sm font-medium leading-snug text-foreground sm:truncate">
                                            {item.booking.listing.title}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {item.actionLabel}
                                        </p>
                                    </div>

                                    <ChevronRight
                                        className="size-4 shrink-0 text-muted-foreground"
                                        aria-hidden="true"
                                    />
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
