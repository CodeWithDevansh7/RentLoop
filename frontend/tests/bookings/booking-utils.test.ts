import { describe, it, expect } from "vitest";

import {
    buildCreateBookingPayload,
    estimateBookingTotal,
    formatBookingApiError,
    getEffectiveMaxRentalDays,
    getUnavailableDates,
    isAmbiguousBookingError,
    validateBookingDateRange,
    validateContactMethods,
} from "../../src/features/bookings/booking-utils";
import { ApiError } from "../../src/features/auth/auth-client";

const LISTING_ID = "550e8400-e29b-41d4-a716-446655440000";
const TODAY = "2026-12-27";

describe("Booking date range validation", () => {
    it("accepts today as a single-day booking", () => {
        expect(validateBookingDateRange(TODAY, TODAY, TODAY, 7)).toBeNull();
    });

    it("rejects past start dates", () => {
        expect(
            validateBookingDateRange("2026-12-26", "2026-12-28", TODAY, 7)
        ).toContain("today");
    });

    it("rejects missing or invalid calendar dates", () => {
        expect(validateBookingDateRange("", "2026-12-28", TODAY, 7)).toContain(
            "required"
        );
        expect(
            validateBookingDateRange("2026-02-29", "2026-03-01", TODAY, 7)
        ).toContain("valid");
    });

    it("rejects end date preceding start date", () => {
        expect(
            validateBookingDateRange("2026-12-30", "2026-12-29", TODAY, 7)
        ).toContain("precede");
    });

    it("enforces listing maxRentalDays inclusively", () => {
        expect(
            validateBookingDateRange("2026-12-27", "2026-12-29", TODAY, 3)
        ).toBeNull();
        expect(
            validateBookingDateRange("2026-12-27", "2026-12-30", TODAY, 3)
        ).toContain("3");
    });

    it("caps effective maximum rental duration at 30 days", () => {
        expect(getEffectiveMaxRentalDays(45)).toBe(30);
        expect(
            validateBookingDateRange("2026-12-01", "2026-12-30", "2026-12-01", 45)
        ).toBeNull();
        expect(
            validateBookingDateRange("2026-12-01", "2026-12-31", "2026-12-01", 45)
        ).toContain("30");
    });
});

describe("Exact booking price estimation", () => {
    it("multiplies exact paise without floating-point errors", () => {
        expect(estimateBookingTotal("50.50", 3)).toBe("151.50");
        expect(estimateBookingTotal("0.10", 3)).toBe("0.30");
        expect(estimateBookingTotal("0.00", 5)).toBe("0.00");
        expect(estimateBookingTotal("999.99", 30)).toBe("29999.70");
    });

    it("returns null for invalid price or duration", () => {
        expect(estimateBookingTotal("50.5", 3)).toBeNull();
        expect(estimateBookingTotal("50.50", 0)).toBeNull();
        expect(estimateBookingTotal("50.50", 31)).toBeNull();
    });
});

describe("Booking contact consent and payload construction", () => {
    it("requires at least one contact method", () => {
        expect(validateContactMethods([], true)).toContain("at least one");
    });

    it("rejects PHONE when profile phone is missing", () => {
        expect(validateContactMethods(["PHONE"], false)).toContain("not available");
        expect(validateContactMethods(["EMAIL", "PHONE"], false)).toContain(
            "not available"
        );
    });

    it("accepts valid unique consent selections", () => {
        expect(validateContactMethods(["EMAIL"], false)).toBeNull();
        expect(validateContactMethods(["EMAIL", "PHONE"], true)).toBeNull();
    });

    it("rejects duplicate contact methods", () => {
        expect(validateContactMethods(["EMAIL", "EMAIL"], true)).toContain("unique");
    });

    it("builds a strict payload excluding price and raw contact fields", () => {
        const payload = buildCreateBookingPayload(
            LISTING_ID,
            "2026-12-28",
            "2026-12-30",
            ["EMAIL"]
        );

        expect(payload).toEqual({
            listingId: LISTING_ID,
            startDate: "2026-12-28",
            endDate: "2026-12-30",
            contactMethods: ["EMAIL"],
        });

        expect(Object.keys(payload).sort()).toEqual([
            "contactMethods",
            "endDate",
            "listingId",
            "startDate",
        ]);
    });
});

describe("Booking availability and error helpers", () => {
    it("detects unavailable or missing dates in the selected range", () => {
        expect(
            getUnavailableDates(
                [
                    { date: "2026-12-28", state: "AVAILABLE" },
                    { date: "2026-12-29", state: "RESERVED" },
                ],
                "2026-12-28",
                "2026-12-30"
            )
        ).toEqual(["2026-12-29", "2026-12-30"]);

        expect(
            getUnavailableDates(
                [
                    { date: "2026-12-28", state: "AVAILABLE" },
                    { date: "2026-12-29", state: "AVAILABLE" },
                ],
                "2026-12-28",
                "2026-12-29"
            )
        ).toEqual([]);
    });

    it("identifies ambiguous transport/server errors", () => {
        expect(isAmbiguousBookingError(new TypeError("Network error"))).toBe(true);
        expect(
            isAmbiguousBookingError(new ApiError(503, "TEMPORARILY_UNAVAILABLE", "down"))
        ).toBe(true);
        expect(
            isAmbiguousBookingError(new ApiError(409, "BOOKING_CONFLICT", "conflict"))
        ).toBe(false);
        expect(
            formatBookingApiError(new TypeError("timeout"), "fallback")
        ).toContain("outgoing bookings");
    });
});
