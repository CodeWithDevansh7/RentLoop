import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from "vitest";

import {
    createBooking,
    getBookings,
    getBookingDetail,
    approveBooking,
    rejectBooking,
    cancelBooking,
} from "../../src/features/bookings/bookings-api";

const CSRF = `${"a".repeat(43)}.${"b".repeat(43)}`;
const BOOKING_ID = "550e8400-e29b-41d4-a716-446655440010";
const LISTING_ID = "550e8400-e29b-41d4-a716-446655440000";

const fetchMock = vi.fn<typeof fetch>();

function requestUrl(): URL {
    return new URL(String(fetchMock.mock.calls[0][0]), "http://localhost");
}

function jsonSuccess(data: unknown, status = 200) {
    return Response.json({ success: true, data }, { status });
}

describe("Bookings API client", () => {
    beforeEach(() => {
        fetchMock.mockReset();
        vi.stubGlobal("document", { cookie: `rl_csrf=${CSRF}` });
        vi.stubGlobal("navigator", {});
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("sends POST /bookings with exact JSON payload and CSRF header", async () => {
        fetchMock.mockResolvedValueOnce(
            jsonSuccess({ id: BOOKING_ID, status: "PENDING" }, 201)
        );

        const payload = {
            listingId: LISTING_ID,
            startDate: "2026-12-28",
            endDate: "2026-12-30",
            contactMethods: ["EMAIL", "PHONE"] as ("EMAIL" | "PHONE")[],
        };

        const result = await createBooking(payload);

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe("/api/v1/bookings");
        expect(options?.method).toBe("POST");
        expect(options?.credentials).toBe("same-origin");
        expect(JSON.parse(String(options?.body))).toEqual(payload);

        const headers = new Headers(options?.headers);
        expect(headers.get("Content-Type")).toBe("application/json");
        expect(headers.get("X-CSRF-Token")).toBe(CSRF);
        expect(result.data.id).toBe(BOOKING_ID);
    });

    it("retrieves bookings without query string when params are omitted", async () => {
        fetchMock.mockResolvedValueOnce(
            jsonSuccess([], 200)
        );

        await getBookings();

        expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/bookings");
        expect(fetchMock.mock.calls[0][1]?.method).toBe("GET");
    });

    it("serializes booking query parameters accurately", async () => {
        fetchMock.mockResolvedValueOnce(jsonSuccess([]));

        await getBookings({
            role: "borrower",
            status: "ACTIVE",
            overdue: true,
            history: false,
            page: 2,
            limit: 15,
        });

        const url = requestUrl();
        expect(url.pathname).toBe("/api/v1/bookings");
        expect(Object.fromEntries(url.searchParams)).toEqual({
            role: "borrower",
            status: "ACTIVE",
            overdue: "true",
            history: "false",
            page: "2",
            limit: "15",
        });
    });

    it("retrieves booking detail by ID", async () => {
        fetchMock.mockResolvedValueOnce(jsonSuccess({ id: BOOKING_ID }));

        await getBookingDetail(BOOKING_ID);

        expect(fetchMock.mock.calls[0][0]).toBe(
            `/api/v1/bookings/${BOOKING_ID}`
        );
        expect(fetchMock.mock.calls[0][1]?.method).toBe("GET");
    });

    it("sends POST approve with selected contact methods", async () => {
        fetchMock.mockResolvedValueOnce(jsonSuccess({ id: BOOKING_ID }));

        await approveBooking(BOOKING_ID, { contactMethods: ["EMAIL"] });

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/bookings/${BOOKING_ID}/approve`);
        expect(options?.method).toBe("POST");
        expect(JSON.parse(String(options?.body))).toEqual({
            contactMethods: ["EMAIL"],
        });
        expect(new Headers(options?.headers).get("X-CSRF-Token")).toBe(CSRF);
    });

    it("sends POST reject with optional reason", async () => {
        fetchMock.mockResolvedValueOnce(jsonSuccess({ id: BOOKING_ID }));

        await rejectBooking(BOOKING_ID, { reason: "Unavailable" });

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/bookings/${BOOKING_ID}/reject`);
        expect(options?.method).toBe("POST");
        expect(JSON.parse(String(options?.body))).toEqual({
            reason: "Unavailable",
        });
        expect(new Headers(options?.headers).get("X-CSRF-Token")).toBe(CSRF);
    });

    it("sends POST cancel with optional reason", async () => {
        fetchMock.mockResolvedValueOnce(jsonSuccess({ id: BOOKING_ID }));

        await cancelBooking(BOOKING_ID, { reason: "Schedule conflict" });

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/bookings/${BOOKING_ID}/cancel`);
        expect(options?.method).toBe("POST");
        expect(JSON.parse(String(options?.body))).toEqual({
            reason: "Schedule conflict",
        });
        expect(new Headers(options?.headers).get("X-CSRF-Token")).toBe(CSRF);
    });

    it.each([
        [400, "VALIDATION_ERROR"],
        [403, "FORBIDDEN"],
        [409, "BOOKING_CONFLICT"],
        [409, "DUPLICATE_PENDING_REQUEST"],
        [409, "LISTING_UNAVAILABLE"],
        [409, "CONTACT_UNAVAILABLE"],
        [429, "RATE_LIMITED"],
        [503, "TEMPORARILY_UNAVAILABLE"],
    ])("propagates %i %s without retrying createBooking", async (status, code) => {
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
            createBooking({
                listingId: LISTING_ID,
                startDate: "2026-12-28",
                endDate: "2026-12-29",
                contactMethods: ["EMAIL"],
            })
        ).rejects.toMatchObject({ status, code });

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each([
        [409, "BOOKING_CONFLICT"],
        [409, "BOOKING_EXPIRED"],
        [409, "INVALID_STATE"],
        [409, "CONTACT_CHANGED"],
        [409, "CONTACT_UNAVAILABLE"],
        [409, "LISTING_UNAVAILABLE"],
        [503, "TEMPORARILY_UNAVAILABLE"],
    ])("propagates %i %s without retrying approveBooking", async (status, code) => {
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
            approveBooking(BOOKING_ID, { contactMethods: ["EMAIL"] })
        ).rejects.toMatchObject({ status, code });

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});
