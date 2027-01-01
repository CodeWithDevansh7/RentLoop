import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from "vitest";

import { getListingReviews } from "../../src/features/listings/listings-api";
import { parsePaginationValue } from "../../src/features/listings/listing-utils";

const LISTING_ID = "550e8400-e29b-41d4-a716-446655440000";

const fetchMock = vi.fn<typeof fetch>();

describe("Listing reviews API and pagination utilities", () => {
    beforeEach(() => {
        fetchMock.mockReset();
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("fetches paginated listing reviews via public API", async () => {
        const review = {
            bookingId: "550e8400-e29b-41d4-a716-446655440011",
            author: {
                id: "550e8400-e29b-41d4-a716-446655440022",
                name: "Rohan Verma",
                avatarUrl: null,
            },
            rating: 4,
            comment: "Worked well.",
            createdAt: "2027-01-01T09:00:00.000Z",
        };

        fetchMock.mockResolvedValueOnce(
            Response.json({
                success: true,
                data: [review],
                meta: { page: 2, limit: 10, hasNext: true },
            })
        );

        const result = await getListingReviews(LISTING_ID, {
            page: 2,
            limit: 10,
        });

        const [url, options] = fetchMock.mock.calls[0];
        const parsed = new URL(String(url), "http://localhost");
        expect(parsed.pathname).toBe(`/api/v1/listings/${LISTING_ID}/reviews`);
        expect(parsed.searchParams.get("page")).toBe("2");
        expect(parsed.searchParams.get("limit")).toBe("10");
        expect(options?.method).toBe("GET");
        expect(options?.credentials).toBe("same-origin");
        expect(result.data).toEqual([review]);
        expect(result.meta).toEqual({ page: 2, limit: 10, hasNext: true });
    });

    it("bounds pagination query parameters safely", () => {
        expect(parsePaginationValue("1", 1, 1000)).toBe(1);
        expect(parsePaginationValue("5", 1, 1000)).toBe(5);
        expect(parsePaginationValue("1000", 1, 1000)).toBe(1000);
        expect(parsePaginationValue("1001", 1, 1000)).toBe(1);
        expect(parsePaginationValue("0", 1, 1000)).toBe(1);
        expect(parsePaginationValue("-2", 1, 1000)).toBe(1);
        expect(parsePaginationValue("abc", 20, 50)).toBe(20);
        expect(parsePaginationValue("50", 20, 50)).toBe(50);
        expect(parsePaginationValue("51", 20, 50)).toBe(20);
        expect(parsePaginationValue(null, 20, 50)).toBe(20);
    });
});
