import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from "vitest";

import { ApiError } from "../../src/features/auth/auth-client";
import {
    generateHandoverCode,
    verifyHandoverCode,
    generateReturnCode,
    verifyReturnCode,
} from "../../src/features/bookings/bookings-api";
import {
    canDisplaySharedContact,
    formatBookingApiError,
    formatRetryAfterSeconds,
    getVerificationCodeRemainingSeconds,
    getVisibleBookingActions,
    isValidVerificationCode,
    isVerificationCodeExpired,
    shouldRefreshBookingAfterError,
    validateVerificationCode,
} from "../../src/features/bookings/booking-utils";

const CSRF = `${"a".repeat(43)}.${"b".repeat(43)}`;
const BOOKING_ID = "550e8400-e29b-41d4-a716-446655440010";

const fetchMock = vi.fn<typeof fetch>();

function jsonSuccess(data: unknown, status = 200) {
    return Response.json({ success: true, data }, { status });
}

describe("Rental lifecycle verification API", () => {
    beforeEach(() => {
        fetchMock.mockReset();
        vi.stubGlobal("document", { cookie: `rl_csrf=${CSRF}` });
        vi.stubGlobal("navigator", {});
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("sends POST handover/code with empty JSON body and preserves leading zeroes", async () => {
        const dto = {
            operation: "HANDOVER" as const,
            code: "004219",
            expiresAt: "2026-12-28T12:00:00.000Z",
        };

        fetchMock.mockResolvedValueOnce(jsonSuccess(dto));

        const result = await generateHandoverCode(BOOKING_ID);

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/bookings/${BOOKING_ID}/handover/code`);
        expect(options?.method).toBe("POST");
        expect(options?.credentials).toBe("same-origin");
        expect(options?.body).toBe("{}");

        const headers = new Headers(options?.headers);
        expect(headers.get("Content-Type")).toBe("application/json");
        expect(headers.get("X-CSRF-Token")).toBe(CSRF);

        expect(result.data).toEqual(dto);
        expect(result.data.code).toBe("004219");
        expect(typeof result.data.code).toBe("string");
    });

    it("sends POST handover/verify preserving leading zeroes and returns BookingDetail", async () => {
        const booking = {
            id: BOOKING_ID,
            status: "ACTIVE",
            allowedActions: ["GENERATE_RETURN"],
        };

        fetchMock.mockResolvedValueOnce(jsonSuccess(booking));

        const result = await verifyHandoverCode(BOOKING_ID, { code: "000123" });

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/bookings/${BOOKING_ID}/handover/verify`);
        expect(options?.method).toBe("POST");
        expect(options?.body).toBe('{"code":"000123"}');
        expect(new Headers(options?.headers).get("X-CSRF-Token")).toBe(CSRF);
        expect(result.data.status).toBe("ACTIVE");
    });

    it("sends POST return/code with empty JSON body", async () => {
        const dto = {
            operation: "RETURN" as const,
            code: "000000",
            expiresAt: "2026-12-28T13:00:00.000Z",
        };

        fetchMock.mockResolvedValueOnce(jsonSuccess(dto));

        const result = await generateReturnCode(BOOKING_ID);

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/bookings/${BOOKING_ID}/return/code`);
        expect(options?.method).toBe("POST");
        expect(options?.body).toBe("{}");
        expect(new Headers(options?.headers).get("X-CSRF-Token")).toBe(CSRF);
        expect(result.data.code).toBe("000000");
    });

    it("sends POST return/verify preserving leading zeroes and returns BookingDetail", async () => {
        const booking = {
            id: BOOKING_ID,
            status: "COMPLETED",
            allowedActions: ["REVIEW"],
        };

        fetchMock.mockResolvedValueOnce(jsonSuccess(booking));

        const result = await verifyReturnCode(BOOKING_ID, { code: "090807" });

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/bookings/${BOOKING_ID}/return/verify`);
        expect(options?.method).toBe("POST");
        expect(options?.body).toBe('{"code":"090807"}');
        expect(new Headers(options?.headers).get("X-CSRF-Token")).toBe(CSRF);
        expect(result.data.status).toBe("COMPLETED");
    });

    it("exposes retryAfterSeconds from error details without replaying mutation", async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json(
                {
                    success: false,
                    error: {
                        code: "CODE_COOLDOWN",
                        message: "Please wait before generating another code.",
                        details: { retryAfterSeconds: 45 },
                    },
                },
                { status: 429 }
            )
        );

        let caught: unknown;
        try {
            await generateHandoverCode(BOOKING_ID);
        } catch (error) {
            caught = error;
        }

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(caught).toBeInstanceOf(ApiError);
        expect(caught).toMatchObject({
            status: 429,
            code: "CODE_COOLDOWN",
            retryAfterSeconds: 45,
        });
        expect(formatBookingApiError(caught, "fallback")).toContain(
            "45 seconds"
        );
    });

    it("exposes retryAfterSeconds from the Retry-After header", async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json(
                {
                    success: false,
                    error: {
                        code: "CODE_ATTEMPTS_EXHAUSTED",
                        message: "Too many failed attempts.",
                    },
                },
                {
                    status: 429,
                    headers: { "Retry-After": "90" },
                }
            )
        );

        let caught: unknown;
        try {
            await verifyHandoverCode(BOOKING_ID, { code: "123456" });
        } catch (error) {
            caught = error;
        }

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(caught).toBeInstanceOf(ApiError);
        expect(caught).toMatchObject({
            status: 429,
            code: "CODE_ATTEMPTS_EXHAUSTED",
            retryAfterSeconds: 90,
        });
        expect(formatBookingApiError(caught, "fallback")).toContain(
            "1 minute 30 seconds"
        );
    });

    it("does not replay ambiguous 503 or network failures on verification calls", async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json(
                {
                    success: false,
                    error: {
                        code: "TEMPORARILY_UNAVAILABLE",
                        message: "Unavailable",
                    },
                },
                { status: 503 }
            )
        );

        await expect(
            verifyReturnCode(BOOKING_ID, { code: "004219" })
        ).rejects.toMatchObject({
            status: 503,
            code: "TEMPORARILY_UNAVAILABLE",
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);

        fetchMock.mockRejectedValueOnce(new TypeError("Network error"));

        await expect(generateReturnCode(BOOKING_ID)).rejects.toBeInstanceOf(
            TypeError
        );
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});

describe("Verification code validation and expiry helpers", () => {
    it("accepts only exactly 6 ASCII digits including leading zeroes", () => {
        expect(isValidVerificationCode("000000")).toBe(true);
        expect(isValidVerificationCode("004219")).toBe(true);
        expect(isValidVerificationCode("999999")).toBe(true);
        expect(validateVerificationCode("004219")).toBeNull();

        for (const invalid of [
            "",
            "12345",
            "1234567",
            " 123456",
            "123456 ",
            "12a456",
            "123-456",
            "١٢٣٤٥٦", // Arabic-Indic digits (non-ASCII)
        ]) {
            expect(isValidVerificationCode(invalid)).toBe(false);
            expect(validateVerificationCode(invalid)).toContain("6 digits");
        }
    });

    it("computes remaining seconds and expiry safely", () => {
        const nowMs = Date.parse("2026-12-28T12:00:00.000Z");

        expect(
            getVerificationCodeRemainingSeconds(
                "2026-12-28T12:05:00.000Z",
                nowMs
            )
        ).toBe(300);
        expect(
            isVerificationCodeExpired("2026-12-28T12:05:00.000Z", nowMs)
        ).toBe(false);

        expect(
            getVerificationCodeRemainingSeconds(
                "2026-12-28T11:59:59.000Z",
                nowMs
            )
        ).toBe(0);
        expect(
            isVerificationCodeExpired("2026-12-28T11:59:59.000Z", nowMs)
        ).toBe(true);

        expect(getVerificationCodeRemainingSeconds("invalid-date", nowMs)).toBe(
            0
        );
        expect(isVerificationCodeExpired("invalid-date", nowMs)).toBe(true);
    });

    it("formats retry-after durations cleanly", () => {
        expect(formatRetryAfterSeconds(1)).toBe("1 second");
        expect(formatRetryAfterSeconds(45)).toBe("45 seconds");
        expect(formatRetryAfterSeconds(60)).toBe("1 minute");
        expect(formatRetryAfterSeconds(120)).toBe("2 minutes");
        expect(formatRetryAfterSeconds(90)).toBe("1 minute 30 seconds");
    });

    it("clears verification code at the exclusive expiry boundary and after tab inactivity", () => {
        const expiresAt = "2026-12-28T12:05:00.000Z";
        const expiryMs = Date.parse(expiresAt);

        // 1ms before expiry is still valid (1 second remaining)
        expect(getVerificationCodeRemainingSeconds(expiresAt, expiryMs - 1)).toBe(1);
        expect(isVerificationCodeExpired(expiresAt, expiryMs - 1)).toBe(false);

        // Exact exclusive boundary (now === expiresAt) is expired
        expect(getVerificationCodeRemainingSeconds(expiresAt, expiryMs)).toBe(0);
        expect(isVerificationCodeExpired(expiresAt, expiryMs)).toBe(true);

        // Simulated tab inactivity jumping 10 minutes ahead
        expect(
            getVerificationCodeRemainingSeconds(expiresAt, expiryMs + 600_000)
        ).toBe(0);
        expect(
            isVerificationCodeExpired(expiresAt, expiryMs + 600_000)
        ).toBe(true);
    });

    it("hides verification actions and shared contacts on completed bookings", () => {
        expect(getVisibleBookingActions(["REVIEW"])).toEqual({
            canApprove: false,
            canReject: false,
            canCancel: false,
            canGenerateHandover: false,
            canVerifyHandover: false,
            canGenerateReturn: false,
            canVerifyReturn: false,
        });

        expect(
            canDisplaySharedContact("COMPLETED", {
                email: "hidden@example.com",
                phone: "+919876543210",
            })
        ).toBe(false);
    });

    it("formats verification conflict and expiry errors and flags refresh-required outcomes", () => {
        const cases: [number, string, string, boolean][] = [
            [400, "INVALID_CODE", "incorrect", false],
            [409, "CODE_EXPIRED", "expired", false],
            [409, "CODE_ALREADY_USED", "already been used", false],
            [409, "ACTIVE_RENTAL_EXISTS", "currently active", true],
            [409, "TURNOVER_UNAVAILABLE", "turnover", true],
            [409, "INVALID_STATE", "no longer valid", true],
            [409, "BOOKING_EXPIRED", "deadline", true],
            [429, "RATE_LIMITED", "Too many booking requests", false],
        ];

        for (const [status, code, expectedText, expectedRefresh] of cases) {
            const error = new ApiError(status, code, "");
            expect(formatBookingApiError(error, "fallback")).toContain(
                expectedText
            );
            expect(shouldRefreshBookingAfterError(error)).toBe(expectedRefresh);
        }
    });
});
