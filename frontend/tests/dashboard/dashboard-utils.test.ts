import { describe, it, expect } from "vitest";

import type { BookingSummary } from "../../src/features/bookings/booking.types";
import type { DashboardSummaryData } from "../../src/features/dashboard/analytics-utils";
import {
    buildUpcomingExchanges,
    filterNonTerminalRentals,
    formatMonthDayBlock,
    getFirstName,
    getUpcomingExchangeInfo,
    isNewUserFromSummary,
} from "../../src/features/dashboard/dashboard-utils";

function makeSummary(
    overrides: Partial<DashboardSummaryData> = {}
): DashboardSummaryData {
    return {
        listingCounts: {
            published: 0,
            paused: 0,
            archived: 0,
            ...overrides.listingCounts,
        },
        incoming: {
            pending: 0,
            confirmed: 0,
            active: 0,
            overdue: 0,
            completed: 0,
            cancelled: 0,
            rejected: 0,
            expired: 0,
            history: 0,
            ...overrides.incoming,
        },
        outgoing: {
            pending: 0,
            confirmed: 0,
            active: 0,
            overdue: 0,
            completed: 0,
            cancelled: 0,
            rejected: 0,
            expired: 0,
            history: 0,
            ...overrides.outgoing,
        },
        asOf: overrides.asOf ?? "2027-01-01T10:00:00.000Z",
    };
}

function makeBooking(overrides: Partial<BookingSummary>): BookingSummary {
    return {
        id: "b-1",
        listing: {
            id: "l-1",
            title: "Casio Calculator",
            coverImage: null,
            status: "PUBLISHED",
            preferredPickupLocation: "Library",
        },
        lender: { id: "u-1", name: "Lender", avatarUrl: null },
        borrower: { id: "u-2", name: "Borrower", avatarUrl: null },
        myRole: "BORROWER",
        startDate: "2026-12-28",
        endDate: "2026-12-30",
        durationDays: 3,
        dailyPrice: "50.00",
        totalPrice: "150.00",
        currency: "INR",
        status: "CONFIRMED",
        overdue: false,
        createdAt: "2026-12-27T10:00:00.000Z",
        pendingExpiresAt: "2026-12-28T10:00:00.000Z",
        noShowExpiresAt: "2026-12-29T00:00:00.000Z",
        approvedAt: "2026-12-27T11:00:00.000Z",
        actualHandoverAt: null,
        actualReturnAt: null,
        closedAt: null,
        closedReason: null,
        reasonDetail: null,
        cancelledBy: null,
        ...overrides,
    };
}

describe("Dashboard helpers", () => {
    it("extracts first name safely", () => {
        expect(getFirstName("Mohit Sharma")).toBe("Mohit");
        expect(getFirstName("  Aarav  ")).toBe("Aarav");
        expect(getFirstName("   ")).toBe("there");
    });

    it("formats IST calendar date into month/day block without timezone shift", () => {
        expect(formatMonthDayBlock("2026-12-05")).toEqual({
            month: "Dec",
            day: "05",
        });
        expect(formatMonthDayBlock("2027-01-01")).toEqual({
            month: "Jan",
            day: "01",
        });
        expect(formatMonthDayBlock("invalid")).toEqual({
            month: "—",
            day: "—",
        });
    });

    it("maps confirmed and active bookings to role-specific exchange labels", () => {
        expect(
            getUpcomingExchangeInfo(
                makeBooking({ status: "CONFIRMED", myRole: "BORROWER" })
            )
        ).toEqual({ date: "2026-12-28", actionLabel: "Pick up item" });

        expect(
            getUpcomingExchangeInfo(
                makeBooking({ status: "CONFIRMED", myRole: "LENDER" })
            )
        ).toEqual({ date: "2026-12-28", actionLabel: "Hand over item" });

        expect(
            getUpcomingExchangeInfo(
                makeBooking({ status: "ACTIVE", myRole: "BORROWER" })
            )
        ).toEqual({ date: "2026-12-30", actionLabel: "Return item" });

        expect(
            getUpcomingExchangeInfo(
                makeBooking({ status: "ACTIVE", myRole: "LENDER" })
            )
        ).toEqual({ date: "2026-12-30", actionLabel: "Receive return" });

        expect(
            getUpcomingExchangeInfo(makeBooking({ status: "PENDING" }))
        ).toBeNull();
    });

    it("deduplicates, sorts by date ascending, and limits upcoming exchanges", () => {
        const items = buildUpcomingExchanges(
            [
                makeBooking({ id: "b-late", status: "ACTIVE", endDate: "2027-01-05" }),
                makeBooking({ id: "b-early", status: "CONFIRMED", startDate: "2026-12-29" }),
                makeBooking({ id: "b-early", status: "CONFIRMED", startDate: "2026-12-29" }),
                makeBooking({ id: "b-ignored", status: "COMPLETED" }),
            ],
            2
        );

        expect(items.map((item) => item.booking.id)).toEqual([
            "b-early",
            "b-late",
        ]);
    });

    it("filters out terminal bookings so My Rentals avoids duplicating Recent history", () => {
        const filtered = filterNonTerminalRentals([
            makeBooking({ id: "b-pending", status: "PENDING" }),
            makeBooking({ id: "b-confirmed", status: "CONFIRMED" }),
            makeBooking({ id: "b-active", status: "ACTIVE" }),
            makeBooking({ id: "b-completed", status: "COMPLETED" }),
            makeBooking({ id: "b-cancelled", status: "CANCELLED" }),
            makeBooking({ id: "b-rejected", status: "REJECTED" }),
            makeBooking({ id: "b-expired", status: "EXPIRED" }),
        ]);

        expect(filtered.map((item) => item.id)).toEqual([
            "b-pending",
            "b-confirmed",
            "b-active",
        ]);
    });

    it("identifies a new user strictly from authoritative summary counts", () => {
        // Loading or failed summary must never show new-user dashboard
        expect(isNewUserFromSummary(null)).toBe(false);

        // Truly new user: zero listings and zero incoming/outgoing bookings
        expect(isNewUserFromSummary(makeSummary())).toBe(true);

        // Any listing (even archived) excludes new-user state
        expect(
            isNewUserFromSummary(
                makeSummary({
                    listingCounts: { published: 0, paused: 0, archived: 1 },
                })
            )
        ).toBe(false);

        // Any incoming or outgoing booking status excludes new-user state
        expect(
            isNewUserFromSummary(
                makeSummary({
                    incoming: {
                        pending: 1,
                        confirmed: 0,
                        active: 0,
                        overdue: 0,
                        completed: 0,
                        cancelled: 0,
                        rejected: 0,
                        expired: 0,
                        history: 0,
                    },
                })
            )
        ).toBe(false);

        expect(
            isNewUserFromSummary(
                makeSummary({
                    outgoing: {
                        pending: 0,
                        confirmed: 0,
                        active: 0,
                        overdue: 0,
                        completed: 1,
                        cancelled: 0,
                        rejected: 0,
                        expired: 0,
                        history: 1,
                    },
                })
            )
        ).toBe(false);

        // Aggregate history count alone excludes new-user state
        expect(
            isNewUserFromSummary(
                makeSummary({
                    outgoing: {
                        pending: 0,
                        confirmed: 0,
                        active: 0,
                        overdue: 0,
                        completed: 0,
                        cancelled: 0,
                        rejected: 0,
                        expired: 0,
                        history: 1,
                    },
                })
            )
        ).toBe(false);
    });
});
