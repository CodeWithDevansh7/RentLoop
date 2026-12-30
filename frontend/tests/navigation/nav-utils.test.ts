import { describe, it, expect } from "vitest";

import {
    getUserInitials,
    isNavItemActive,
} from "../../src/components/nav-utils";

describe("Navigation helpers", () => {
    it("highlights Marketplace for listing browse and detail routes only", () => {
        expect(isNavItemActive("/marketplace", "marketplace")).toBe(true);
        expect(isNavItemActive("/marketplace/", "marketplace")).toBe(true);
        expect(isNavItemActive("/listings/abc-123", "marketplace")).toBe(true);

        expect(isNavItemActive("/listings/new", "marketplace")).toBe(false);
        expect(isNavItemActive("/listings/abc-123/edit", "marketplace")).toBe(false);
        expect(isNavItemActive("/bookings", "marketplace")).toBe(false);
    });

    it("highlights Bookings for list and detail routes", () => {
        expect(isNavItemActive("/bookings", "bookings")).toBe(true);
        expect(isNavItemActive("/bookings/booking-1", "bookings")).toBe(true);
        expect(isNavItemActive("/my-listings", "bookings")).toBe(false);
    });

    it("highlights My Listings for owner management, create, and edit routes", () => {
        expect(isNavItemActive("/my-listings", "my-listings")).toBe(true);
        expect(isNavItemActive("/listings/new", "my-listings")).toBe(true);
        expect(isNavItemActive("/listings/abc-123/edit", "my-listings")).toBe(true);
        expect(isNavItemActive("/listings/abc-123", "my-listings")).toBe(false);
    });

    it("highlights Dashboard and Onboarding accurately", () => {
        expect(isNavItemActive("/dashboard", "dashboard")).toBe(true);
        expect(isNavItemActive("/onboarding", "onboarding")).toBe(true);
        expect(isNavItemActive("/dashboard", "onboarding")).toBe(false);
    });

    it("formats user initials cleanly with fallback", () => {
        expect(getUserInitials("Mohit Sharma")).toBe("MS");
        expect(getUserInitials("Aarav")).toBe("A");
        expect(getUserInitials("  First Middle Last  ")).toBe("FL");
        expect(getUserInitials("   ")).toBe("U");
    });
});
