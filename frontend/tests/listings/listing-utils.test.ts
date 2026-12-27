import {
    describe,
    it,
    expect,
    vi,
    afterEach,
} from "vitest";

import {
    formatCondition,
    formatStatus,
    formatInr,
    normalizeMoneyInput,
    isValidIsoDate,
    inclusiveDays,
    getIstToday,
    getMonthRange,
    shiftMonth,
    getMonthGridCells,
} from "../../src/features/listings/listing-utils";

describe("Listing display utilities", () => {
    it("formats listing conditions", () => {
        expect(formatCondition("LIKE_NEW")).toBe("Like New");
        expect(formatCondition("GOOD")).toBe("Good");
        expect(formatCondition("FAIR")).toBe("Fair");
        expect(formatCondition("POOR")).toBe("Poor");
    });

    it("formats listing statuses", () => {
        expect(formatStatus("PUBLISHED")).toBe("Published");
        expect(formatStatus("PAUSED")).toBe("Paused");
        expect(formatStatus("ARCHIVED")).toBe("Archived");
    });

    it("formats Indian currency", () => {
        expect(formatInr("0.00")).toBe("₹0.00");
        expect(formatInr("35.50")).toBe("₹35.50");
        expect(formatInr("123456.70")).toBe("₹1,23,456.70");
    });
});

describe("Listing money input", () => {
    it.each([
        ["0", "0.00"],
        ["100", "100.00"],
        ["35.5", "35.50"],
        ["35.50", "35.50"],
        [" 120 ", "120.00"],
        ["99999999.99", "99999999.99"],
    ])("normalizes %s to %s", (input, expected) => {
        expect(normalizeMoneyInput(input)).toBe(expected);
    });

    it.each([
        "",
        " ",
        "-10",
        "10.123",
        "100000000",
        "abc",
        "1e3",
        "NaN",
        ".50",
    ])("rejects invalid money input: %s", (input) => {
        expect(normalizeMoneyInput(input)).toBeNull();
    });
});

describe("Listing calendar utilities", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it.each([
        "2026-12-27",
        "2024-02-29",
        "2027-01-01",
    ])("accepts valid calendar date %s", (date) => {
        expect(isValidIsoDate(date)).toBe(true);
    });

    it.each([
        "2026-02-29",
        "2026-02-30",
        "2026-13-01",
        "2026-00-01",
        "2026-12-32",
        "2026-1-1",
        "0000-01-01",
        "2026-12-27T00:00:00Z",
    ])("rejects invalid calendar date %s", (date) => {
        expect(isValidIsoDate(date)).toBe(false);
    });

    it("counts rental dates inclusively", () => {
        expect(
            inclusiveDays("2026-12-27", "2026-12-27")
        ).toBe(1);

        expect(
            inclusiveDays("2026-12-27", "2026-12-29")
        ).toBe(3);

        expect(
            inclusiveDays("2026-12-30", "2027-01-02")
        ).toBe(4);

        expect(
            inclusiveDays("2024-02-28", "2024-03-01")
        ).toBe(3);
    });

    it("calculates today's date using IST instead of UTC", () => {
        vi.useFakeTimers();

        vi.setSystemTime(
            new Date("2026-12-27T18:29:59Z")
        );

        expect(getIstToday()).toBe("2026-12-27");

        vi.setSystemTime(
            new Date("2026-12-27T18:30:00Z")
        );

        expect(getIstToday()).toBe("2026-12-28");
    });

    it("constructs correct month boundaries", () => {
        expect(getMonthRange(2026, 12)).toEqual({
            startDate: "2026-12-01",
            endDate: "2026-12-31",
        });

        expect(getMonthRange(2026, 2)).toEqual({
            startDate: "2026-02-01",
            endDate: "2026-02-28",
        });

        expect(getMonthRange(2024, 2)).toEqual({
            startDate: "2024-02-01",
            endDate: "2024-02-29",
        });
    });

    it("navigates across year boundaries", () => {
        expect(shiftMonth(2026, 12, 1)).toEqual({
            year: 2027,
            month: 1,
        });

        expect(shiftMonth(2027, 1, -1)).toEqual({
            year: 2026,
            month: 12,
        });
    });

    it("constructs a Sunday-first calendar grid", () => {
        // February 2024 started on Thursday.
        const cells = getMonthGridCells(2024, 2);

        expect(cells.slice(0, 4)).toEqual([
            null,
            null,
            null,
            null,
        ]);

        expect(cells[4]).toBe("2024-02-01");
        expect(cells.at(-1)).toBe("2024-02-29");
        expect(cells).toHaveLength(33);
    });
});