import type { ListingCondition, ListingStatus } from "./listing.types";

const CONDITION_LABELS: Record<ListingCondition, string> = {
    LIKE_NEW: "Like New",
    GOOD: "Good",
    FAIR: "Fair",
    POOR: "Poor",
};

const STATUS_LABELS: Record<ListingStatus, string> = {
    PUBLISHED: "Published",
    PAUSED: "Paused",
    ARCHIVED: "Archived",
};

const MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

const MS_PER_DAY = 86_400_000;

export function formatCondition(condition: ListingCondition): string {
    return CONDITION_LABELS[condition];
}

export function formatStatus(status: ListingStatus): string {
    return STATUS_LABELS[status];
}

export function formatInr(amount: string): string {
    const parsed = Number(amount);

    if (!Number.isFinite(parsed)) {
        return `₹${amount}`;
    }

    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(parsed);
}

/**
 * Normalizes a non-negative price string into backend Money format (e.g. "100.00").
 * Returns null if the input is empty or invalid.
 */
export function normalizeMoneyInput(raw: string): string | null {
    const trimmed = raw.trim();

    if (!trimmed) {
        return null;
    }

    if (!/^[0-9]{1,8}(?:\.[0-9]{1,2})?$/.test(trimmed)) {
        return null;
    }

    const [whole, fraction = ""] = trimmed.split(".");
    const normalized = `${whole}.${fraction.padEnd(2, "0")}`;

    return normalized;
}

export function isValidIsoDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) {
        return false;
    }

    const timestamp = Date.parse(`${value}T00:00:00.000Z`);

    return (
        Number.isFinite(timestamp) &&
        new Date(timestamp).toISOString().slice(0, 10) === value
    );
}

export function parseIsoDateParts(value: string): {
    year: number;
    month: number; // 1-12
    day: number; // 1-31
} {
    const [year, month, day] = value.split("-").map(Number);

    return { year, month, day };
}

export function formatIsoDateParts(
    year: number,
    month: number,
    day: number
): string {
    const y = String(year).padStart(4, "0");
    const m = String(month).padStart(2, "0");
    const d = String(day).padStart(2, "0");

    return `${y}-${m}-${d}`;
}

/**
 * Returns today's calendar date (YYYY-MM-DD) in Asia/Kolkata (IST).
 */
export function getIstToday(): string {
    const formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    });

    const parts = formatter.formatToParts(new Date());
    const year = parts.find((part) => part.type === "year")?.value ?? "";
    const month = parts.find((part) => part.type === "month")?.value ?? "";
    const day = parts.find((part) => part.type === "day")?.value ?? "";

    return `${year}-${month}-${day}`;
}

export function inclusiveDays(startDate: string, endDate: string): number {
    const start = Date.parse(`${startDate}T00:00:00.000Z`);
    const end = Date.parse(`${endDate}T00:00:00.000Z`);

    return Math.round((end - start) / MS_PER_DAY) + 1;
}

export function daysInMonth(year: number, month: number): number {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function getMonthRange(
    year: number,
    month: number
): { startDate: string; endDate: string } {
    const lastDay = daysInMonth(year, month);

    return {
        startDate: formatIsoDateParts(year, month, 1),
        endDate: formatIsoDateParts(year, month, lastDay),
    };
}

export function shiftMonth(
    year: number,
    month: number,
    delta: number
): { year: number; month: number } {
    const date = new Date(Date.UTC(year, month - 1 + delta, 1));

    return {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1,
    };
}

export function formatMonthLabel(year: number, month: number): string {
    return `${MONTH_NAMES[month - 1]} ${year}`;
}

/**
 * Returns leading null slots followed by YYYY-MM-DD strings for a Sunday-first month grid.
 */
export function getMonthGridCells(
    year: number,
    month: number
): (string | null)[] {
    const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const totalDays = daysInMonth(year, month);

    const cells: (string | null)[] = Array.from(
        { length: firstWeekday },
        () => null
    );

    for (let day = 1; day <= totalDays; day++) {
        cells.push(formatIsoDateParts(year, month, day));
    }

    return cells;
}

/**
 * Adds a signed integer number of calendar days to a YYYY-MM-DD date using UTC math
 * to avoid browser-timezone shifts.
 */
export function addDaysToIsoDate(date: string, days: number): string {
    const timestamp = Date.parse(`${date}T00:00:00.000Z`);
    const result = new Date(timestamp + days * MS_PER_DAY);

    return result.toISOString().slice(0, 10);
}

/**
 * Validates a manual owner block/unblock range against the backend rules:
 * - Both dates required and valid Gregorian YYYY-MM-DD
 * - endDate >= startDate
 * - startDate >= tomorrow (IST)
 * - endDate <= today + 365 days (IST)
 * - Inclusive length 1..90 days
 */
export function validateBlockDateRange(
    startDate: string,
    endDate: string,
    today: string
): string | null {
    if (!startDate || !endDate) {
        return "Both start date and end date are required.";
    }

    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
        return "Please enter valid YYYY-MM-DD calendar dates.";
    }

    if (!isValidIsoDate(today)) {
        return "Unable to determine the current IST date.";
    }

    if (endDate < startDate) {
        return "End date cannot precede start date.";
    }

    const earliest = addDaysToIsoDate(today, 1);
    const latest = addDaysToIsoDate(today, 365);

    if (startDate < earliest) {
        return `Earliest permitted date is tomorrow (${earliest}).`;
    }

    if (endDate > latest) {
        return `Latest permitted date is ${latest} (365 days from today).`;
    }

    const duration = inclusiveDays(startDate, endDate);
    if (duration < 1 || duration > 90) {
        return "Date range must be between 1 and 90 inclusive days.";
    }

    return null;
}

export function parsePaginationValue(
    value: string | null,
    fallback: number,
    maximum: number
): number {
    if (!value || !/^[1-9]\d*$/.test(value)) {
        return fallback;
    }

    const parsed = Number(value);

    return parsed <= maximum ? parsed : fallback;
}
