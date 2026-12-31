import { describe, it, expect } from "vitest";

import {
    BOOKING_STATUS_BADGE_CLASS,
    MAX_BOOKING_REASON_LENGTH,
    areBookingFiltersCompatible,
    buildApproveBookingPayload,
    buildCancelBookingPayload,
    buildCreateBookingPayload,
    buildRejectBookingPayload,
    canDisplaySharedContact,
    estimateBookingTotal,
    formatBookingApiError,
    formatBookingClosedReason,
    formatBookingDirection,
    formatBookingRole,
    formatBookingStatus,
    formatCountdown,
    formatIstCalendarDate,
    formatIstTimestamp,
    formatPendingDeadlineLabel,
    getContactSectionHeading,
    getEffectiveMaxRentalDays,
    getSafeEmailHref,
    getSafePhoneHref,
    getUnavailableDates,
    getVisibleBookingActions,
    isAmbiguousBookingError,
    isTerminalBookingStatus,
    parseBookingLimit,
    parseBookingPage,
    parseBookingRoleFilter,
    parseBookingStatusFilter,
    parseBookingsQueryFromSearchParams,
    shouldRefreshBookingAfterError,
    validateBookingDateRange,
    validateBookingReason,
    validateContactMethods,
} from "../../src/features/bookings/booking-utils";
import {
    BOOKING_CLOSED_REASONS,
    BOOKING_STATUSES,
} from "../../src/features/bookings/booking.types";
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

describe("Booking filters and URL parameter parsing", () => {
    it("parses valid role and status filters and defaults invalid values", () => {
        expect(parseBookingRoleFilter("lender")).toBe("lender");
        expect(parseBookingRoleFilter("borrower")).toBe("borrower");
        expect(parseBookingRoleFilter("all")).toBe("all");
        expect(parseBookingRoleFilter("admin")).toBe("all");
        expect(parseBookingRoleFilter(null)).toBe("all");

        expect(parseBookingStatusFilter("PENDING")).toBe("PENDING");
        expect(parseBookingStatusFilter("EXPIRED")).toBe("EXPIRED");
        expect(parseBookingStatusFilter("UNKNOWN")).toBeUndefined();
        expect(parseBookingStatusFilter(null)).toBeUndefined();
    });

    it("bounds page (1-1000) and limit (1-50, default 20)", () => {
        expect(parseBookingPage("1")).toBe(1);
        expect(parseBookingPage("1000")).toBe(1000);
        expect(parseBookingPage("0")).toBe(1);
        expect(parseBookingPage("1001")).toBe(1);
        expect(parseBookingPage("abc")).toBe(1);
        expect(parseBookingPage(null)).toBe(1);

        expect(parseBookingLimit("1")).toBe(1);
        expect(parseBookingLimit("50")).toBe(50);
        expect(parseBookingLimit("0")).toBe(20);
        expect(parseBookingLimit("51")).toBe(20);
        expect(parseBookingLimit("xyz")).toBe(20);
        expect(parseBookingLimit(null)).toBe(20);
    });

    it("enforces overdue and history compatibility rules", () => {
        expect(isTerminalBookingStatus("COMPLETED")).toBe(true);
        expect(isTerminalBookingStatus("REJECTED")).toBe(true);
        expect(isTerminalBookingStatus("CANCELLED")).toBe(true);
        expect(isTerminalBookingStatus("EXPIRED")).toBe(true);
        expect(isTerminalBookingStatus("PENDING")).toBe(false);
        expect(isTerminalBookingStatus("CONFIRMED")).toBe(false);
        expect(isTerminalBookingStatus("ACTIVE")).toBe(false);

        expect(areBookingFiltersCompatible({ overdue: true, status: "ACTIVE" })).toBe(true);
        expect(areBookingFiltersCompatible({ overdue: true })).toBe(true);
        expect(areBookingFiltersCompatible({ overdue: true, status: "PENDING" })).toBe(false);
        expect(areBookingFiltersCompatible({ history: true, status: "COMPLETED" })).toBe(true);
        expect(areBookingFiltersCompatible({ history: true, status: "ACTIVE" })).toBe(false);
        expect(areBookingFiltersCompatible({ overdue: true, history: true })).toBe(false);
    });

    it("sanitizes contradictory URLSearchParams", () => {
        expect(
            parseBookingsQueryFromSearchParams(
                new URLSearchParams("role=lender&overdue=true&history=true&page=3&limit=10")
            )
        ).toEqual({
            role: "lender",
            status: undefined,
            overdue: true,
            history: false,
            page: 3,
            limit: 10,
        });

        expect(
            parseBookingsQueryFromSearchParams(
                new URLSearchParams("status=PENDING&overdue=true")
            )
        ).toEqual({
            role: "all",
            status: "PENDING",
            overdue: false,
            history: false,
            page: 1,
            limit: 20,
        });

        expect(
            parseBookingsQueryFromSearchParams(
                new URLSearchParams("status=ACTIVE&history=true")
            )
        ).toEqual({
            role: "all",
            status: "ACTIVE",
            overdue: false,
            history: false,
            page: 1,
            limit: 20,
        });
    });
});

describe("Booking presentation, IST formatting, and contact visibility", () => {
    it("formats all booking statuses, roles, directions, and closed reasons", () => {
        for (const status of BOOKING_STATUSES) {
            expect(formatBookingStatus(status).length).toBeGreaterThan(0);
            expect(BOOKING_STATUS_BADGE_CLASS[status].length).toBeGreaterThan(0);
        }

        for (const reason of BOOKING_CLOSED_REASONS) {
            expect(formatBookingClosedReason(reason).length).toBeGreaterThan(0);
        }

        expect(formatBookingRole("LENDER")).toBe("Lender");
        expect(formatBookingRole("BORROWER")).toBe("Borrower");
        expect(formatBookingDirection("LENDER")).toBe("Lending");
        expect(formatBookingDirection("BORROWER")).toBe("Borrowing");
        expect(formatPendingDeadlineLabel("LENDER")).toBe("Approve by");
        expect(formatPendingDeadlineLabel("BORROWER")).toBe(
            "Awaiting approval until"
        );
        expect(getContactSectionHeading("LENDER")).toBe(
            "Borrower contact details"
        );
        expect(getContactSectionHeading("BORROWER")).toBe(
            "Lender contact details"
        );
    });

    it("formats IST calendar dates and UTC timestamps in Asia/Kolkata", () => {
        expect(formatIstCalendarDate("2026-12-27")).toContain("2026");
        expect(formatIstCalendarDate("2026-12-27")).toContain("27");

        // 2026-12-27T18:30:00Z is 2026-12-28 00:00 IST.
        const formatted = formatIstTimestamp("2026-12-27T18:30:00Z");
        expect(formatted).toContain("28");
        expect(formatted).toContain("IST");
    });

    it("displays shared contacts only for CONFIRMED and ACTIVE with non-null values", () => {
        const contact = { email: "a@example.com", phone: "+919876543210" };

        expect(canDisplaySharedContact("CONFIRMED", contact)).toBe(true);
        expect(canDisplaySharedContact("ACTIVE", contact)).toBe(true);
        expect(canDisplaySharedContact("CONFIRMED", null)).toBe(false);
        expect(
            canDisplaySharedContact("ACTIVE", { email: null, phone: null })
        ).toBe(false);

        for (const hidden of [
            "PENDING",
            "COMPLETED",
            "REJECTED",
            "CANCELLED",
            "EXPIRED",
        ] as const) {
            expect(canDisplaySharedContact(hidden, contact)).toBe(false);
        }
    });

    it("builds safe mailto and tel hrefs only for valid contact values", () => {
        expect(getSafeEmailHref("student@college.edu")).toBe(
            "mailto:student%40college.edu"
        );
        expect(getSafeEmailHref("not-an-email")).toBeNull();
        expect(getSafeEmailHref("javascript:alert(1)")).toBeNull();

        expect(getSafePhoneHref("+919876543210")).toBe("tel:+919876543210");
        expect(getSafePhoneHref("9876543210")).toBeNull();
        expect(getSafePhoneHref("tel:invalid")).toBeNull();
    });
});

describe("Booking actions, reasons, and mutation safety", () => {
    it("derives visible actions strictly from backend allowedActions", () => {
        expect(getVisibleBookingActions([])).toEqual({
            canApprove: false,
            canReject: false,
            canCancel: false,
            canGenerateHandover: false,
            canVerifyHandover: false,
            canGenerateReturn: false,
            canVerifyReturn: false,
        });

        expect(getVisibleBookingActions(["APPROVE", "REJECT"])).toEqual({
            canApprove: true,
            canReject: true,
            canCancel: false,
            canGenerateHandover: false,
            canVerifyHandover: false,
            canGenerateReturn: false,
            canVerifyReturn: false,
        });

        expect(getVisibleBookingActions(["CANCEL"])).toEqual({
            canApprove: false,
            canReject: false,
            canCancel: true,
            canGenerateHandover: false,
            canVerifyHandover: false,
            canGenerateReturn: false,
            canVerifyReturn: false,
        });

        expect(
            getVisibleBookingActions([
                "GENERATE_HANDOVER",
                "VERIFY_HANDOVER",
                "GENERATE_RETURN",
                "VERIFY_RETURN",
                "REVIEW",
            ])
        ).toEqual({
            canApprove: false,
            canReject: false,
            canCancel: false,
            canGenerateHandover: true,
            canVerifyHandover: true,
            canGenerateReturn: true,
            canVerifyReturn: true,
        });
    });

    it("formats verification countdowns and per-generation attempt exhaustion messages", () => {
        expect(formatCountdown(300)).toBe("5:00");
        expect(formatCountdown(65)).toBe("1:05");
        expect(formatCountdown(9)).toBe("0:09");
        expect(formatCountdown(0)).toBe("0:00");

        const perGenExhausted = new ApiError(
            429,
            "CODE_ATTEMPTS_EXHAUSTED",
            "Too many attempts"
        );
        expect(
            formatBookingApiError(perGenExhausted, "fallback")
        ).toContain("generate a new code");

        const persistentExhausted = new ApiError(
            429,
            "CODE_ATTEMPTS_EXHAUSTED",
            "Too many attempts",
            120
        );
        expect(
            formatBookingApiError(persistentExhausted, "fallback")
        ).toContain("2 minutes");
    });

    it("validates optional vs required booking reasons and max length", () => {
        expect(validateBookingReason("", false)).toBeNull();
        expect(validateBookingReason("   ", false)).toBeNull();
        expect(validateBookingReason("", true)).toContain("required");
        expect(validateBookingReason("   ", true)).toContain("required");
        expect(validateBookingReason("Schedule conflict", true)).toBeNull();
        expect(
            validateBookingReason("a".repeat(MAX_BOOKING_REASON_LENGTH), true)
        ).toBeNull();
        expect(
            validateBookingReason("a".repeat(MAX_BOOKING_REASON_LENGTH + 1), false)
        ).toContain("500");
        expect(validateBookingReason("bad\0reason", false)).toContain("invalid");
    });

    it("builds strict approve, reject, and cancel payloads", () => {
        expect(buildApproveBookingPayload(["EMAIL", "PHONE"])).toEqual({
            contactMethods: ["EMAIL", "PHONE"],
        });

        expect(buildRejectBookingPayload("")).toEqual({});
        expect(buildRejectBookingPayload("   ")).toEqual({});
        expect(buildRejectBookingPayload("  Busy  ")).toEqual({
            reason: "Busy",
        });

        expect(buildCancelBookingPayload("")).toEqual({});
        expect(buildCancelBookingPayload("   ")).toEqual({});
        expect(buildCancelBookingPayload("  Emergency  ")).toEqual({
            reason: "Emergency",
        });
    });

    it("formats CONTACT_CHANGED and BOOKING_EXPIRED and flags refresh-required errors", () => {
        const contactChanged = new ApiError(409, "CONTACT_CHANGED", "changed");
        expect(formatBookingApiError(contactChanged, "fallback")).toContain(
            "cancel this request and submit a new one"
        );
        expect(shouldRefreshBookingAfterError(contactChanged)).toBe(true);

        const expired = new ApiError(409, "BOOKING_EXPIRED", "");
        expect(formatBookingApiError(expired, "fallback")).toContain("deadline");
        expect(shouldRefreshBookingAfterError(expired)).toBe(true);

        const invalidState = new ApiError(409, "INVALID_STATE", "");
        expect(shouldRefreshBookingAfterError(invalidState)).toBe(true);

        expect(shouldRefreshBookingAfterError(new TypeError("offline"))).toBe(
            true
        );

        const validation = new ApiError(400, "VALIDATION_ERROR", "bad");
        expect(shouldRefreshBookingAfterError(validation)).toBe(false);
    });
});
