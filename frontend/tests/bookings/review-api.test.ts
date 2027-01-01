import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from "vitest";

import { ApiError } from "../../src/features/auth/auth-client";
import { createReview } from "../../src/features/bookings/bookings-api";
import {
    MAX_REVIEW_COMMENT_LENGTH,
    buildCreateReviewPayload,
    canSubmitReview,
    formatBookingApiError,
    validateReviewInput,
} from "../../src/features/bookings/booking-utils";

const CSRF = `${"a".repeat(43)}.${"b".repeat(43)}`;
const BOOKING_ID = "550e8400-e29b-41d4-a716-446655440010";

const fetchMock = vi.fn<typeof fetch>();

describe("Review submission API and utilities", () => {
    beforeEach(() => {
        fetchMock.mockReset();
        vi.stubGlobal("document", { cookie: `rl_csrf=${CSRF}` });
        vi.stubGlobal("navigator", {});
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("shows review action only when REVIEW is allowed and reviewed is false", () => {
        expect(
            canSubmitReview({ allowedActions: ["REVIEW"], reviewed: false })
        ).toBe(true);
        expect(
            canSubmitReview({ allowedActions: ["REVIEW"], reviewed: true })
        ).toBe(false);
        expect(
            canSubmitReview({ allowedActions: [], reviewed: false })
        ).toBe(false);
        expect(
            canSubmitReview({ allowedActions: ["CANCEL"], reviewed: false })
        ).toBe(false);
    });

    it("validates star rating and optional comment length", () => {
        expect(validateReviewInput(null, "")).toContain("1 to 5");
        expect(validateReviewInput(0, "")).toContain("1 to 5");
        expect(validateReviewInput(6, "")).toContain("1 to 5");
        expect(validateReviewInput(4.5, "")).toContain("1 to 5");
        expect(validateReviewInput(5, "")).toBeNull();
        expect(
            validateReviewInput(4, "a".repeat(MAX_REVIEW_COMMENT_LENGTH))
        ).toBeNull();
        expect(
            validateReviewInput(4, "a".repeat(MAX_REVIEW_COMMENT_LENGTH + 1))
        ).toContain("1000");
        expect(validateReviewInput(4, "bad\0comment")).toContain("invalid");
    });

    it("builds strict payloads omitting blank comments", () => {
        expect(buildCreateReviewPayload(5, "")).toEqual({ rating: 5 });
        expect(buildCreateReviewPayload(5, "   ")).toEqual({ rating: 5 });
        expect(buildCreateReviewPayload(4, "  Great condition  ")).toEqual({
            rating: 4,
            comment: "Great condition",
        });
    });

    it("posts review with JSON body and CSRF header", async () => {
        const createdReview = {
            bookingId: BOOKING_ID,
            author: {
                id: "550e8400-e29b-41d4-a716-446655440099",
                name: "Asha Rao",
                avatarUrl: null,
            },
            rating: 5,
            comment: "Smooth handover.",
            createdAt: "2027-01-01T10:00:00.000Z",
        };

        fetchMock.mockResolvedValueOnce(
            Response.json({ success: true, data: createdReview }, { status: 201 })
        );

        const result = await createReview(BOOKING_ID, {
            rating: 5,
            comment: "Smooth handover.",
        });

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/bookings/${BOOKING_ID}/review`);
        expect(options?.method).toBe("POST");
        expect(options?.credentials).toBe("same-origin");
        expect(JSON.parse(String(options?.body))).toEqual({
            rating: 5,
            comment: "Smooth handover.",
        });

        const headers = new Headers(options?.headers);
        expect(headers.get("Content-Type")).toBe("application/json");
        expect(headers.get("X-CSRF-Token")).toBe(CSRF);
        expect(result.data).toEqual(createdReview);
    });

    it("formats DUPLICATE_REVIEW error clearly", () => {
        const err = new ApiError(409, "DUPLICATE_REVIEW", "duplicate");
        expect(formatBookingApiError(err, "fallback")).toBe(
            "This rental has already been reviewed."
        );
    });
});
