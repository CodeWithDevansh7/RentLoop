import {
    createHmac,
    randomInt,
    timingSafeEqual,
} from "node:crypto";

import type {
    VerificationOperation
} from "../bookings/booking.types.js";

export const VERIFICATION_POLICY = {
    CODE_LENGTH: 6,
    EXPIRY_MS: 10 * 60 * 1000,
    COOLDOWN_MS: 60 * 1000,
    MAX_FAILED_ATTEMPTS: 5,
    MAX_BUDGET_FAILED_ATTEMPTS: 15,
    BUDGET_WINDOW_MS: 24 * 60 * 60 * 1000,
} as const;

export interface VerificationScope {
    bookingId: string;
    operation: VerificationOperation;
    generation: number;
}

export function generateVerificationCode(): string {
    return randomInt(1_000_000)
        .toString()
        .padStart(VERIFICATION_POLICY.CODE_LENGTH, "0");
}

export function createVerificationHmac(
    secret: Uint8Array,
    scope: VerificationScope,
    code: string,
): Buffer {
    const payload = JSON.stringify([
        "rentloop-verification-v1",
        scope.bookingId,
        scope.operation,
        scope.generation,
        code,
    ]);

    return createHmac("sha256", secret)
        .update(payload, "utf8")
        .digest();
}

export function matchesVerificationCode(
    secret: Uint8Array,
    scope: VerificationScope,
    code: string,
    storedHmac: Uint8Array,
): boolean {
    const candidateHmac = createVerificationHmac(
        secret,
        scope,
        code,
    );

    return (
        candidateHmac.byteLength === storedHmac.byteLength &&
        timingSafeEqual(candidateHmac, storedHmac)
    );
}

interface VerificationBudget {
    budgetWindowStartedAt: Date;
    budgetFailedAttempts: number;
}

export function getVerificationBudget(
    current: VerificationBudget | null,
    now: Date,
): VerificationBudget {
    if (
        !current ||
        now.getTime() >=
            current.budgetWindowStartedAt.getTime() +
            VERIFICATION_POLICY.BUDGET_WINDOW_MS
    ) {
        return {
            budgetWindowStartedAt: now,
            budgetFailedAttempts: 0,
        };
    }

    return {
        budgetWindowStartedAt: current.budgetWindowStartedAt,
        budgetFailedAttempts: current.budgetFailedAttempts,
    };
}