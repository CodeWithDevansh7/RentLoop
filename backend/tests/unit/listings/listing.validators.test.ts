import { describe, expect, it } from "vitest";

import {
    createListingSchema,
    updateListingSchema,
    moneySchema,
    dateOnlySchema,
    browseListingsQuerySchema,
    listingParamsSchema,
    myListingsQuerySchema,
    updateListingStatusSchema,
} from "../../../src/modules/listings/listing.validators.js";

const validListing = {
    title: "Scientific Calculator",
    description: "Functional calculator with case",
    categorySlug: "calculators-instruments",
    condition: "GOOD",
    dailyPrice: "35.50",
    preferredPickupLocation: "College library",
};

describe("createListingSchema", () => {
    it("accepts a valid listing and applies default duration", () => {
        const result = createListingSchema.parse(validListing);

        expect(result.maxRentalDays).toBe(30);
    });

    it("trims text fields", () => {
        const result = createListingSchema.parse({
            ...validListing,
            title: "  Calculator  ",
        });

        expect(result.title).toBe("Calculator");
    });

    it.each([
        { title: "   " },
        { title: "a".repeat(121) },
        { description: "" },
        { condition: "EXCELLENT" },
        { maxRentalDays: 0 },
        { maxRentalDays: 31 },
        { maxRentalDays: 2.5 },
        { maxRentalDays: "7" },
        { dailyPrice: 35.5 },
        { usageInstructions: "a".repeat(1001) },
        { ownerId: "untrusted-owner" },
        { collegeId: "untrusted-college" },
        { status: "PUBLISHED" },
    ])("rejects invalid input: %j", (invalidFields) => {
        const result = createListingSchema.safeParse({
            ...validListing,
            ...invalidFields,
        });

        expect(result.success).toBe(false);
    });
});

describe("moneySchema", () => {
    it.each([
        "0.00",
        "0.01",
        "35.50",
        "99999999.99",
    ])("accepts %s", (value) => {
        expect(moneySchema.safeParse(value).success).toBe(true);
    });

    it.each([
        "-1.00",
        "35",
        "35.5",
        "35.500",
        "100000000.00",
        "1e5",
        "NaN",
        "",
        35.5,
    ])("rejects %s", (value) => {
        expect(moneySchema.safeParse(value).success).toBe(false);
    });
});

describe("updateListingSchema", () => {
    it("rejects an empty PATCH", () => {
        expect(
            updateListingSchema.safeParse({}).success,
        ).toBe(false);
    });

    it("does not apply creation defaults", () => {
        const result = updateListingSchema.parse({
            title: "Updated calculator",
        });

        expect(result).toEqual({
            title: "Updated calculator",
        });
    });

    it("accepts null to clear usage instructions", () => {
        expect(
            updateListingSchema.safeParse({
                usageInstructions: null,
            }).success,
        ).toBe(true);
    });

    it("accepts explicit profile college relocation", () => {
        expect(
            updateListingSchema.safeParse({
                useProfileCollege: true,
            }).success,
        ).toBe(true);
    });

    it("rejects false profile college relocation", () => {
        expect(
            updateListingSchema.safeParse({
                useProfileCollege: false,
            }).success,
        ).toBe(false);
    });

    it("rejects status changes through metadata PATCH", () => {
        expect(
            updateListingSchema.safeParse({
                status: "ARCHIVED",
            }).success,
        ).toBe(false);
    });
});

describe("dateOnlySchema", () => {
    it.each([
        "2026-12-26",
        "2028-02-29",
        "2000-02-29",
    ])("accepts valid date %s", (date) => {
        expect(dateOnlySchema.safeParse(date).success).toBe(true);
    });

    it.each([
        "2026-02-29",
        "2026-04-31",
        "1900-02-29",
        "2026-13-01",
        "2026-1-1",
        "2026-12-26T00:00:00Z",
        "0000-01-01",
    ])("rejects invalid date %s", (date) => {
        expect(dateOnlySchema.safeParse(date).success).toBe(false);
    });
});

describe("browseListingsQuerySchema", () => {
    it("applies default pagination and sorting", () => {
        expect(browseListingsQuerySchema.parse({})).toEqual({
            page: 1,
            limit: 20,
            sort: "newest",
        });
    });

    it("converts valid query strings into numbers", () => {
        const result = browseListingsQuerySchema.parse({
            page: "2",
            limit: "10",
        });

        expect(result.page).toBe(2);
        expect(result.limit).toBe(10);
    });

    it.each([
        { page: "0" },
        { page: "1001" },
        { limit: "51" },
        { limit: "" },
        { limit: "1e1" },
        { page: ["1", "2"] },
        { sort: "invalid" },
        { q: "   " },
        { ownerId: "unknown-filter" },
        { minPrice: "50.00", maxPrice: "20.00" },
        { minPrice: "invalid", maxPrice: "20.00" },
        { startDate: "2026-12-26" },
        {
            startDate: "2026-12-27",
            endDate: "2026-12-26",
        },
        {
            startDate: "2026-12-26",
            endDate: "2027-01-25",
        },
    ])("rejects invalid query %j", (query) => {
        expect(
            browseListingsQuerySchema.safeParse(query).success,
        ).toBe(false);
    });

    it("accepts a same-day rental interval", () => {
        expect(
            browseListingsQuerySchema.safeParse({
                startDate: "2026-12-26",
                endDate: "2026-12-26",
            }).success,
        ).toBe(true);
    });

    it("accepts exactly 30 inclusive days", () => {
        expect(
            browseListingsQuerySchema.safeParse({
                startDate: "2026-12-26",
                endDate: "2027-01-24",
            }).success,
        ).toBe(true);
    });

    it("accepts equal minimum and maximum prices", () => {
        expect(
            browseListingsQuerySchema.safeParse({
                minPrice: "35.50",
                maxPrice: "35.50",
            }).success,
        ).toBe(true);
    });
});

describe("listingParamsSchema", () => {
    it("accepts a valid listing UUID", () => {
        expect(
            listingParamsSchema.safeParse({
                listingId: "550e8400-e29b-41d4-a716-446655440000",
            }).success,
        ).toBe(true);
    });

    it("rejects invalid UUID", () => {
        expect(
            listingParamsSchema.safeParse({
                listingId: "123",
            }).success,
        ).toBe(false);
    });
});

describe("listing status validation", () => {
    it.each(["PUBLISHED", "PAUSED", "ARCHIVED"])(
        "accepts %s",
        (status) => {
            expect(
                updateListingStatusSchema.safeParse({ status }).success,
            ).toBe(true);
        },
    );

    it("rejects unknown status", () => {
        expect(
            updateListingStatusSchema.safeParse({
                status: "DELETED",
            }).success,
        ).toBe(false);
    });

    it("accepts owner filtering by archived status", () => {
        expect(
            myListingsQuerySchema.safeParse({
                status: "ARCHIVED",
            }).success,
        ).toBe(true);
    });
});