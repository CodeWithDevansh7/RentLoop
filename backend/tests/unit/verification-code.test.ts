import { describe, expect, it, vi } from "vitest";

const randomIntMock = vi.hoisted(
    () => vi.fn(() => 3815)
);

vi.mock("node:crypto", async importOriginal => {
    const actual =
        await importOriginal<typeof import("node:crypto")>();

    return {
        ...actual,
        randomInt: randomIntMock,
    };
});

import {
    generateVerificationCode,
    createVerificationHmac,
    matchesVerificationCode,
    getVerificationBudget,
    VERIFICATION_POLICY,
} from "../../src/modules/verification/verification-code.js";

import {
    verifyVerificationCodeBodySchema,
    generateVerificationCodeBodySchema,
} from "../../src/modules/bookings/booking.validators.js";

import type {
    VerificationScope
} from "../../src/modules/verification/verification-code.js";

const secret = Buffer.alloc(32, 42);

const scope: VerificationScope = {
    bookingId: "11111111-1111-4111-8111-111111111111",
    operation: "HANDOVER",
    generation: 1,
};

describe("Verification code generation", () => {
    it("preserves leading zeroes", () => {
        randomIntMock.mockReturnValueOnce(3815);

        expect(generateVerificationCode()).toBe("003815");

        expect(randomIntMock).toHaveBeenCalledWith(
            1_000_000
        );
    });

    it("supports six zeroes", () => {
        randomIntMock.mockReturnValueOnce(0);

        expect(generateVerificationCode()).toBe("000000");
    });

    it("supports the maximum six-digit value", () => {
        randomIntMock.mockReturnValueOnce(999999);

        expect(generateVerificationCode()).toBe("999999");
    });
});

describe("Verification HMAC", () => {
    const code = "003815";

    const hmac = createVerificationHmac(
        secret,
        scope,
        code
    );

    it("produces a 32-byte digest", () => {
        expect(hmac.byteLength).toBe(32);
    });

    it("accepts the correct code", () => {
        expect(
            matchesVerificationCode(
                secret,
                scope,
                code,
                hmac
            )
        ).toBe(true);
    });

    it("rejects an incorrect code", () => {
        expect(
            matchesVerificationCode(
                secret,
                scope,
                "123456",
                hmac
            )
        ).toBe(false);
    });

    it("isolates operations", () => {
        expect(
            matchesVerificationCode(
                secret,
                {
                    ...scope,
                    operation: "RETURN",
                },
                code,
                hmac
            )
        ).toBe(false);
    });

    it("isolates generations", () => {
        expect(
            matchesVerificationCode(
                secret,
                {
                    ...scope,
                    generation: 2,
                },
                code,
                hmac
            )
        ).toBe(false);
    });

    it("isolates bookings", () => {
        expect(
            matchesVerificationCode(
                secret,
                {
                    ...scope,
                    bookingId:
                        "22222222-2222-4222-8222-222222222222",
                },
                code,
                hmac
            )
        ).toBe(false);
    });

    it("rejects a different secret", () => {
        expect(
            matchesVerificationCode(
                Buffer.alloc(32, 43),
                scope,
                code,
                hmac
            )
        ).toBe(false);
    });

    it("rejects an invalid digest length", () => {
        expect(
            matchesVerificationCode(
                secret,
                scope,
                code,
                Buffer.alloc(16)
            )
        ).toBe(false);
    });
});

describe("Verification attempt budget", () => {
    const start = new Date("2026-12-28T08:00:00.000Z");

    const current = {
        budgetWindowStartedAt: start,
        budgetFailedAttempts: 15,
    };

    it("initializes the first budget window", () => {
        expect(
            getVerificationBudget(null, start)
        ).toEqual({
            budgetWindowStartedAt: start,
            budgetFailedAttempts: 0,
        });
    });

    it("preserves budget before the window expires", () => {
        const now = new Date(
            start.getTime() +
            VERIFICATION_POLICY.BUDGET_WINDOW_MS - 1
        );

        expect(
            getVerificationBudget(current, now)
        ).toEqual(current);
    });

    it("resets budget exactly at the 24-hour boundary", () => {
        const now = new Date(
            start.getTime() +
            VERIFICATION_POLICY.BUDGET_WINDOW_MS
        );

        expect(
            getVerificationBudget(current, now)
        ).toEqual({
            budgetWindowStartedAt: now,
            budgetFailedAttempts: 0,
        });
    });
});

describe("Verification request validation", () => {
    it("accepts codes containing leading zeroes", () => {
        expect(
            verifyVerificationCodeBodySchema.safeParse({
                code: "003815",
            }).success
        ).toBe(true);
    });

    it.each([
        123456,
        "12345",
        "1234567",
        "12AB56",
        " 123456",
        "123456 ",
        "123456\n",
        null,
        undefined,
    ])("rejects malformed code: %s", code => {
        expect(
            verifyVerificationCodeBodySchema.safeParse({
                code,
            }).success
        ).toBe(false);
    });

    it("rejects unknown verification fields", () => {
        expect(
            verifyVerificationCodeBodySchema.safeParse({
                code: "123456",
                generation: 1,
            }).success
        ).toBe(false);
    });

    it("accepts an omitted generation body", () => {
        expect(
            generateVerificationCodeBodySchema.safeParse(
                undefined
            ).success
        ).toBe(true);
    });

    it("accepts an empty generation body", () => {
        expect(
            generateVerificationCodeBodySchema.safeParse(
                {}
            ).success
        ).toBe(true);
    });

    it("rejects client-supplied generation fields", () => {
        expect(
            generateVerificationCodeBodySchema.safeParse({
                code: "123456",
            }).success
        ).toBe(false);
    });
});