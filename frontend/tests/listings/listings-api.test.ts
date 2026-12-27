import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from "vitest";

import {
    getCategories,
    getColleges,
    getListings,
    getListingDetail,
    getListingAvailability,
    getMyListings,
    updateListingStatus,
    blockListingDates,
    unblockListingDates,
} from "../../src/features/listings/listings-api";

const CSRF = `${"a".repeat(43)}.${"b".repeat(43)}`;
const LISTING_ID = "550e8400-e29b-41d4-a716-446655440000";
const COLLEGE_ID = "550e8400-e29b-41d4-a716-446655440001";

const fetchMock = vi.fn<typeof fetch>();

function requestUrl(): URL {
    return new URL(
        String(fetchMock.mock.calls[0][0]),
        "http://localhost"
    );
}

describe("Listings API client", () => {
    beforeEach(() => {
        fetchMock.mockReset();
        vi.stubGlobal("fetch", fetchMock);

        fetchMock.mockResolvedValue(
            Response.json({
                success: true,
                data: [],
            })
        );
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("retrieves categories through the public API", async () => {
        const categories = [
            {
                id: 1,
                slug: "books-study",
                name: "Books & Study Materials",
            },
        ];

        fetchMock.mockResolvedValueOnce(
            Response.json({
                success: true,
                data: categories,
            })
        );

        const result = await getCategories();

        expect(result.data).toEqual(categories);

        expect(fetchMock).toHaveBeenCalledWith(
            "/api/v1/categories",
            expect.objectContaining({
                method: "GET",
                credentials: "same-origin",
                cache: "no-store",
            })
        );
    });

    it("uses default college pagination", async () => {
        await getColleges({});

        const url = requestUrl();

        expect(url.pathname).toBe("/api/v1/colleges");
        expect(url.searchParams.get("page")).toBe("1");
        expect(url.searchParams.get("limit")).toBe("20");
        expect(url.searchParams.has("q")).toBe(false);
    });

    it("sends college search and pagination parameters", async () => {
        await getColleges({
            q: "Delhi Technological University",
            page: 2,
            limit: 5,
        });

        const params = requestUrl().searchParams;

        expect(params.get("q")).toBe(
            "Delhi Technological University"
        );

        expect(params.get("page")).toBe("2");
        expect(params.get("limit")).toBe("5");
    });

    it("retrieves listings without unnecessary query parameters", async () => {
        await getListings({});

        expect(fetchMock.mock.calls[0][0]).toBe(
            "/api/v1/listings"
        );
    });

    it("sends all marketplace filters correctly", async () => {
        await getListings({
            q: "Scientific Calculator",
            category: "calculators-instruments",
            collegeId: COLLEGE_ID,
            minPrice: "0.00",
            maxPrice: "100.00",
            startDate: "2026-12-28",
            endDate: "2026-12-30",
            sort: "price_asc",
            page: 2,
            limit: 5,
        });

        const url = requestUrl();

        expect(url.pathname).toBe("/api/v1/listings");

        expect(
            Object.fromEntries(url.searchParams)
        ).toEqual({
            q: "Scientific Calculator",
            category: "calculators-instruments",
            collegeId: COLLEGE_ID,
            minPrice: "0.00",
            maxPrice: "100.00",
            startDate: "2026-12-28",
            endDate: "2026-12-30",
            sort: "price_asc",
            page: "2",
            limit: "5",
        });
    });

    it.each([
        "newest",
        "price_asc",
        "price_desc",
    ] as const)("sends the %s sort option", async (sort) => {
        await getListings({ sort });

        expect(
            requestUrl().searchParams.get("sort")
        ).toBe(sort);
    });

    it("preserves backend pagination metadata", async () => {
        const response = {
            success: true,
            data: [],
            meta: {
                page: 2,
                limit: 5,
                hasNext: false,
            },
        };

        fetchMock.mockResolvedValueOnce(
            Response.json(response)
        );

        const result = await getListings({
            page: 2,
            limit: 5,
        });

        expect(result).toEqual(response);
    });

    it("retrieves listing details", async () => {
        await getListingDetail(LISTING_ID);

        expect(fetchMock.mock.calls[0][0]).toBe(
            `/api/v1/listings/${LISTING_ID}`
        );
    });

    it("retrieves availability for the requested date range", async () => {
        const availability = {
            listingId: LISTING_ID,
            startDate: "2026-12-27",
            endDate: "2026-12-29",
            today: "2026-12-27",
            timeZone: "Asia/Kolkata",
            listingStatus: "PUBLISHED",
            currentlyOverdue: false,
            days: [
                {
                    date: "2026-12-27",
                    state: "AVAILABLE",
                },
                {
                    date: "2026-12-28",
                    state: "RESERVED",
                },
                {
                    date: "2026-12-29",
                    state: "BLOCKED",
                },
            ],
        };

        fetchMock.mockResolvedValueOnce(
            Response.json({
                success: true,
                data: availability,
            })
        );

        const result = await getListingAvailability(
            LISTING_ID,
            "2026-12-27",
            "2026-12-29"
        );

        const url = requestUrl();

        expect(url.pathname).toBe(
            `/api/v1/listings/${LISTING_ID}/availability`
        );

        expect(url.searchParams.get("startDate")).toBe(
            "2026-12-27"
        );

        expect(url.searchParams.get("endDate")).toBe(
            "2026-12-29"
        );

        expect(result.data).toEqual(availability);
    });

    it("forwards the cancellation signal", async () => {
        const controller = new AbortController();

        await getListings({}, controller.signal);

        expect(fetchMock).toHaveBeenCalledWith(
            "/api/v1/listings",
            expect.objectContaining({
                signal: controller.signal,
            })
        );
    });

    it("propagates listing not found errors", async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json(
                {
                    success: false,
                    error: {
                        code: "NOT_FOUND",
                        message: "Listing not found",
                    },
                },
                { status: 404 }
            )
        );

        await expect(
            getListingDetail(LISTING_ID)
        ).rejects.toMatchObject({
            status: 404,
            code: "NOT_FOUND",
        });
    });

    it("does not trigger authentication refresh for public requests", async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json(
                {
                    success: false,
                    error: {
                        code: "ACCESS_TOKEN_EXPIRED",
                        message: "Access token expired",
                    },
                },
                { status: 401 }
            )
        );

        await expect(
            getListings({})
        ).rejects.toMatchObject({
            status: 401,
            code: "ACCESS_TOKEN_EXPIRED",
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});

describe("Owner listing management and availability API", () => {
    beforeEach(() => {
        fetchMock.mockReset();
        vi.stubGlobal("document", {
            cookie: `rl_csrf=${CSRF}`,
        });
        vi.stubGlobal("navigator", {});
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("retrieves authenticated owner listings with status filter and pagination", async () => {
        const response = {
            success: true,
            data: [],
            meta: {
                page: 2,
                limit: 10,
                hasNext: true,
            },
        };

        fetchMock.mockResolvedValueOnce(Response.json(response));

        const result = await getMyListings({
            status: "PAUSED",
            page: 2,
            limit: 10,
        });

        const url = requestUrl();
        expect(url.pathname).toBe("/api/v1/users/me/listings");
        expect(url.searchParams.get("status")).toBe("PAUSED");
        expect(url.searchParams.get("page")).toBe("2");
        expect(url.searchParams.get("limit")).toBe("10");
        expect(fetchMock.mock.calls[0][1]?.credentials).toBe("same-origin");
        expect(result).toEqual(response);
    });

    it("retrieves all owner listings without status param when omitted", async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json({
                success: true,
                data: [],
                meta: { page: 1, limit: 20, hasNext: false },
            })
        );

        await getMyListings();

        expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/users/me/listings");
    });

    it("sends PATCH status request with CSRF header and returns rejectedPendingCount", async () => {
        const responseData = {
            listing: { id: LISTING_ID, status: "PAUSED" },
            rejectedPendingCount: 3,
        };

        fetchMock.mockResolvedValueOnce(
            Response.json({
                success: true,
                data: responseData,
            })
        );

        const result = await updateListingStatus(LISTING_ID, "PAUSED");

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/listings/${LISTING_ID}/status`);
        expect(options?.method).toBe("PATCH");
        expect(JSON.parse(String(options?.body))).toEqual({ status: "PAUSED" });

        const headers = new Headers(options?.headers);
        expect(headers.get("Content-Type")).toBe("application/json");
        expect(headers.get("X-CSRF-Token")).toBe(CSRF);

        expect(result.data).toEqual(responseData);
    });

    it("sends PUT manual block request with JSON date range", async () => {
        const responseData = {
            listingId: LISTING_ID,
            startDate: "2026-12-28",
            endDate: "2026-12-30",
            addedDays: 3,
            rejectedPendingCount: 1,
        };

        fetchMock.mockResolvedValueOnce(
            Response.json({
                success: true,
                data: responseData,
            })
        );

        const result = await blockListingDates(
            LISTING_ID,
            "2026-12-28",
            "2026-12-30"
        );

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/listings/${LISTING_ID}/blocks`);
        expect(options?.method).toBe("PUT");
        expect(JSON.parse(String(options?.body))).toEqual({
            startDate: "2026-12-28",
            endDate: "2026-12-30",
        });

        const headers = new Headers(options?.headers);
        expect(headers.get("Content-Type")).toBe("application/json");
        expect(headers.get("X-CSRF-Token")).toBe(CSRF);

        expect(result.data).toEqual(responseData);
    });

    it("sends DELETE unblock request with query parameters and no body", async () => {
        const responseData = {
            listingId: LISTING_ID,
            startDate: "2026-12-28",
            endDate: "2026-12-30",
            removedDays: 2,
        };

        fetchMock.mockResolvedValueOnce(
            Response.json({
                success: true,
                data: responseData,
            })
        );

        const result = await unblockListingDates(
            LISTING_ID,
            "2026-12-28",
            "2026-12-30"
        );

        const url = requestUrl();
        const options = fetchMock.mock.calls[0][1];

        expect(url.pathname).toBe(`/api/v1/listings/${LISTING_ID}/blocks`);
        expect(url.searchParams.get("startDate")).toBe("2026-12-28");
        expect(url.searchParams.get("endDate")).toBe("2026-12-30");
        expect(options?.method).toBe("DELETE");
        expect(options?.body).toBeUndefined();

        const headers = new Headers(options?.headers);
        expect(headers.get("X-CSRF-Token")).toBe(CSRF);

        expect(result.data).toEqual(responseData);
    });

    it.each([
        [409, "BOOKING_CONFLICT"],
        [409, "COMMITMENT_EXISTS"],
        [409, "INVALID_STATE"],
        [503, "TEMPORARILY_UNAVAILABLE"],
    ])("propagates %i %s error on owner mutation", async (status, code) => {
        fetchMock.mockResolvedValueOnce(
            Response.json(
                {
                    success: false,
                    error: { code, message: code },
                },
                { status }
            )
        );

        await expect(
            blockListingDates(LISTING_ID, "2026-12-28", "2026-12-29")
        ).rejects.toMatchObject({ status, code });

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});