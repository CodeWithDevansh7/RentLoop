import { describe, it, expect } from "vitest";

import type { BookingSummary } from "../../src/features/bookings/booking.types";
import {
    buildUpcomingExchanges,
    filterNonTerminalRentals,
    formatMonthDayBlock,
    getFirstName,
    getUpcomingExchangeInfo,
    isConfirmedNewUser,
} from "../../src/features/dashboard/dashboard-utils";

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

    it("identifies a confirmed new user only when all scoped API checks succeed with zero activity", () => {
        // Truly new user: all checks succeeded with 0
        expect(
            isConfirmedNewUser({
                allBookingsLoaded: true,
                allBookingsCount: 0,
                historyLoaded: true,
                historyCount: 0,
                listingsLoaded: true,
                listingsCount: 0,
            })
        ).toBe(true);

        // Still loading or failed request must never show new-user dashboard
        expect(
            isConfirmedNewUser({
                allBookingsLoaded: false,
                allBookingsCount: 0,
                historyLoaded: true,
                historyCount: 0,
                listingsLoaded: true,
                listingsCount: 0,
            })
        ).toBe(false);
        expect(
            isConfirmedNewUser({
                allBookingsLoaded: true,
                allBookingsCount: 0,
                historyLoaded: false,
                historyCount: 0,
                listingsLoaded: true,
                listingsCount: 0,
            })
        ).toBe(false);
        expect(
            isConfirmedNewUser({
                allBookingsLoaded: true,
                allBookingsCount: 0,
                historyLoaded: true,
                historyCount: 0,
                listingsLoaded: false,
                listingsCount: 0,
            })
        ).toBe(false);

        // Past terminal history alone excludes new-user state
        expect(
            isConfirmedNewUser({
                allBookingsLoaded: true,
                allBookingsCount: 0,
                historyLoaded: true,
                historyCount: 1,
                listingsLoaded: true,
                listingsCount: 0,
            })
        ).toBe(false);

        // Existing bookings or listings exclude new-user state
        expect(
            isConfirmedNewUser({
                allBookingsLoaded: true,
                allBookingsCount: 2,
                historyLoaded: true,
                historyCount: 0,
                listingsLoaded: true,
                listingsCount: 0,
            })
        ).toBe(false);
        expect(
            isConfirmedNewUser({
                allBookingsLoaded: true,
                allBookingsCount: 0,
                historyLoaded: true,
                historyCount: 0,
                listingsLoaded: true,
                listingsCount: 1,
            })
        ).toBe(false);
    });
});
