import { describe, expect, it } from "vitest";

import {
    calculatePendingExpiry,
    getEffectiveBookingState,
    getBookingRole,
    getOtherPartyContact,
    getAllowedBookingActions,
} from "../../../src/modules/bookings/booking.utils.js"

import {
    inclusiveDays,
    istMidnightAfter,
} from "../../../src/utils/calendar-date.js";

describe("Booking date utilities", () => {
    it("calculates inclusive rental duration", () => {
        expect(
            inclusiveDays("2026-12-28", "2026-12-28")
        ).toBe(1);

        expect(
            inclusiveDays("2026-12-28", "2026-12-30")
        ).toBe(3);

        expect(
            inclusiveDays("2026-12-28", "2027-01-02")
        ).toBe(6);
    });

    it("calculates the next IST midnight", () => {
        expect(
            istMidnightAfter("2026-12-28").toISOString()
        ).toBe("2026-12-28T18:30:00.000Z");
    });

    it("uses 48 hours for a distant pickup date", () => {
        const now = new Date("2026-12-27T10:00:00Z");

        expect(
            calculatePendingExpiry(
                now,
                "2027-01-05"
            ).toISOString()
        ).toBe("2026-12-29T10:00:00.000Z");
    });

    it("caps pending expiry at pickup-day midnight", () => {
        const now = new Date("2026-12-27T10:00:00Z");

        expect(
            calculatePendingExpiry(
                now,
                "2026-12-27"
            ).toISOString()
        ).toBe("2026-12-27T18:30:00.000Z");
    });
});

describe("Effective booking state", () => {
    const booking = {
        status: "PENDING" as const,

        endDate: new Date("2026-12-28T00:00:00Z"),

        pendingExpiresAt:
            new Date("2026-12-27T12:00:00Z"),

        closedAt: null,
        closedReason: null,
    };

    it("preserves pending before its deadline", () => {
        const result = getEffectiveBookingState(
            booking,
            {
                now: new Date("2026-12-27T11:59:59Z"),
                today: "2026-12-27",
            }
        );

        expect(result.status).toBe("PENDING");
    });

    it("expires pending exactly at its deadline", () => {
        const result = getEffectiveBookingState(
            booking,
            {
                now: new Date("2026-12-27T12:00:00Z"),
                today: "2026-12-27",
            }
        );

        expect(result.status).toBe("EXPIRED");
        expect(result.closedReason).toBe("PENDING_EXPIRED");
        expect(result.closedAt).toEqual(
            booking.pendingExpiresAt
        );
    });

    it("expires confirmed booking at no-show deadline", () => {
        const result = getEffectiveBookingState(
            {
                ...booking,
                status: "CONFIRMED",
            },
            {
                now: new Date("2026-12-28T18:30:00Z"),
                today: "2026-12-29",
            }
        );

        expect(result.status).toBe("EXPIRED");
        expect(result.closedReason).toBe("NO_SHOW");
    });

    it("keeps overdue rentals ACTIVE", () => {
        const result = getEffectiveBookingState(
            {
                ...booking,
                status: "ACTIVE",
            },
            {
                now: new Date("2026-12-29T10:00:00Z"),
                today: "2026-12-29",
            }
        );

        expect(result.status).toBe("ACTIVE");
        expect(result.overdue).toBe(true);
    });
});

describe("Booking authorization", () => {
    it("identifies lender and borrower", () => {
        expect(
            getBookingRole("lender", "lender", "borrower")
        ).toBe("LENDER");

        expect(
            getBookingRole("borrower", "lender", "borrower")
        ).toBe("BORROWER");
    });

    it("rejects unrelated users", () => {
        expect(() =>
            getBookingRole(
                "stranger",
                "lender",
                "borrower"
            )
        ).toThrow("Booking not found");
    });
});

describe("Booking contact privacy", () => {
    const booking = {
        borrowerContactEmail: "borrower@example.com",
        borrowerContactPhone: null,

        lenderContactEmail: "lender@example.com",
        lenderContactPhone: null,
    };

    it.each([
        "PENDING",
        "REJECTED",
        "CANCELLED",
        "EXPIRED",
        "COMPLETED",
    ] as const)("hides contacts for %s", status => {
        expect(
            getOtherPartyContact(
                booking,
                "LENDER",
                status
            )
        ).toBeNull();

        expect(
            getOtherPartyContact(
                booking,
                "BORROWER",
                status
            )
        ).toBeNull();
    });

    it("shows only the other participant's snapshot", () => {
        expect(
            getOtherPartyContact(
                booking,
                "LENDER",
                "CONFIRMED"
            )
        ).toEqual({
            email: "borrower@example.com",
            phone: null,
        });

        expect(
            getOtherPartyContact(
                booking,
                "BORROWER",
                "ACTIVE"
            )
        ).toEqual({
            email: "lender@example.com",
            phone: null,
        });
    });
});

describe("Allowed booking actions", () => {
    it("allows pending borrower cancellation", () => {
        expect(
            getAllowedBookingActions(
                "PENDING",
                "BORROWER",
                true
            )
        ).toEqual(["CANCEL"]);
    });

    it("allows lender approval and rejection", () => {
        expect(
            getAllowedBookingActions(
                "PENDING",
                "LENDER",
                true
            )
        ).toEqual(["APPROVE", "REJECT"]);
    });

    it("hides approval when unavailable", () => {
        expect(
            getAllowedBookingActions(
                "PENDING",
                "LENDER",
                false
            )
        ).toEqual(["REJECT"]);
    });

    it("prevents cancellation of active rentals but allows return", () => {
        expect(
            getAllowedBookingActions(
                "ACTIVE",
                "BORROWER",
                false
            )
        ).toEqual(["VERIFY_RETURN"]);

        expect(
            getAllowedBookingActions(
                "ACTIVE",
                "LENDER",
                false
            )
        ).toEqual(["GENERATE_RETURN"]);
    });

    it("allows no actions on expired bookings", () => {
        expect(
            getAllowedBookingActions(
                "EXPIRED",
                "LENDER",
                false
            )
        ).toEqual([]);
    });
});

describe("Rental lifecycle allowed actions", () => {

    it("allows borrower to generate handover code", () => {
        expect(
            getAllowedBookingActions(
                "CONFIRMED",
                "BORROWER",
                false,
                true
            )
        ).toEqual(["CANCEL", "GENERATE_HANDOVER"]);
    });

    it("allows lender to verify handover", () => {
        expect(
            getAllowedBookingActions(
                "CONFIRMED",
                "LENDER",
                false,
                true
            )
        ).toEqual(["CANCEL", "VERIFY_HANDOVER"]);
    });

    it("hides unavailable handover actions", () => {
        expect(
            getAllowedBookingActions(
                "CONFIRMED",
                "BORROWER",
                false,
                false
            )
        ).toEqual(["CANCEL"]);
    });

    it("allows lender to generate return code", () => {
        expect(
            getAllowedBookingActions(
                "ACTIVE",
                "LENDER",
                false
            )
        ).toEqual(["GENERATE_RETURN"]);
    });

    it("allows borrower to verify return", () => {
        expect(
            getAllowedBookingActions(
                "ACTIVE",
                "BORROWER",
                false
            )
        ).toEqual(["VERIFY_RETURN"]);
    });

    it("does not allow actions after completion", () => {
        expect(
            getAllowedBookingActions(
                "COMPLETED",
                "BORROWER",
                true,
                true
            )
        ).toEqual([]);
    });
});