const MILLISECONDS_PER_DAY = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;

export function parseDateOnly(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
}

export function formatDateOnly(value: Date): string {
    return value.toISOString().slice(0, 10);
}

export function inclusiveDays(
    startDate: string,
    endDate: string,
): number {
    return (
        (parseDateOnly(endDate).getTime() -
            parseDateOnly(startDate).getTime()) /
        MILLISECONDS_PER_DAY + 1
    );
}

export function istMidnightAfter(date: string): Date {
    return new Date(
        parseDateOnly(date).getTime() +
        MILLISECONDS_PER_DAY -
        IST_OFFSET_MS
    );
}