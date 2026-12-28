import type { Prisma } from "../../generated/prisma/client.js";

import { AppError } from "../../utils/app-error.js";

import {
    success,
    failure,
    type MutationOutcome,
} from "../listings/listing.transaction.js";

import {
    findVerificationChallenge,
    saveVerificationChallenge,
    updateVerificationChallenge,
} from "../bookings/booking.repository.js";

import {
    VERIFICATION_POLICY,
    generateVerificationCode,
    createVerificationHmac,
    matchesVerificationCode,
    getVerificationBudget,
} from "./verification-code.js";

import type {
    VerificationOperation,
    GeneratedVerificationCodeDto,
} from "../bookings/booking.types.js";


interface VerificationContext {
    bookingId: string;
    operation: VerificationOperation;
    now: Date;
    secret: Uint8Array;
}


// ====================
// Verification errors
// ====================

function invalidCodeError(): AppError {
    return new AppError(
        400,
        "INVALID_CODE",
        "Incorrect or unavailable verification code"
    );
}

function budgetExhaustedError(
    windowStartedAt: Date,
    now: Date,
): AppError {
    const resetsAt =
        windowStartedAt.getTime() +
        VERIFICATION_POLICY.BUDGET_WINDOW_MS;

    return new AppError(
        429,
        "CODE_ATTEMPTS_EXHAUSTED",
        "Verification attempt budget exhausted",
        {
            retryAfterSeconds: Math.max(
                1,
                Math.ceil(
                    (resetsAt - now.getTime()) / 1000
                )
            ),
        }
    );
}

function generationExhaustedError(): AppError {
    return new AppError(
        429,
        "CODE_ATTEMPTS_EXHAUSTED",
        "Maximum attempts reached. Generate a new code"
    );
}


// ====================
// Generate challenge
// ====================

export async function generateLockedVerificationCode(
    tx: Prisma.TransactionClient,
    context: VerificationContext,
): Promise<MutationOutcome<GeneratedVerificationCodeDto>> {
    const {
        bookingId,
        operation,
        now,
        secret,
    } = context;

    const current = await findVerificationChallenge(
        tx,
        bookingId,
        operation
    );

    if (current?.consumedAt) {
        return failure(
            new AppError(
                409,
                "CODE_ALREADY_USED",
                "Verification code has already been consumed"
            )
        );
    }

    const budget = getVerificationBudget(current, now);

    if (
        budget.budgetFailedAttempts >=
        VERIFICATION_POLICY.MAX_BUDGET_FAILED_ATTEMPTS
    ) {
        return failure(
            budgetExhaustedError(
                budget.budgetWindowStartedAt,
                now
            )
        );
    }

    if (current) {
        const cooldownEndsAt =
            current.generatedAt.getTime() +
            VERIFICATION_POLICY.COOLDOWN_MS;

        if (now.getTime() < cooldownEndsAt) {
            return failure(
                new AppError(
                    429,
                    "CODE_COOLDOWN",
                    "Please wait before generating another code",
                    {
                        retryAfterSeconds: Math.ceil(
                            (cooldownEndsAt - now.getTime()) / 1000
                        ),
                    }
                )
            );
        }
    }

    const generation = (current?.generation ?? 0) + 1;

    const handoverChallenge = operation === "RETURN"
        ? await findVerificationChallenge(
            tx,
            bookingId,
            "HANDOVER"
        )
        : null;

    let code: string;

    // Avoid repeating the immediately previous code or
    // issuing the handover code again during return.
    do {
        code = generateVerificationCode();
    } while (
        (
            current !== null &&
            matchesVerificationCode(
                secret,
                {
                    bookingId,
                    operation,
                    generation: current.generation,
                },
                code,
                current.verifierHmac
            )
        ) ||
        (
            handoverChallenge !== null &&
            matchesVerificationCode(
                secret,
                {
                    bookingId,
                    operation: "HANDOVER",
                    generation: handoverChallenge.generation,
                },
                code,
                handoverChallenge.verifierHmac
            )
        )
    );

    const expiresAt = new Date(
        now.getTime() + VERIFICATION_POLICY.EXPIRY_MS
    );

    const verifierHmac = createVerificationHmac(
        secret,
        {
            bookingId,
            operation,
            generation,
        },
        code
    );

    await saveVerificationChallenge(tx, {
        bookingId,
        operation,
        generation,

        verifierHmac: new Uint8Array(verifierHmac),

        generatedAt: now,
        expiresAt,

        ...budget,
    });

    return success({
        operation,
        code,
        expiresAt: expiresAt.toISOString(),
    });
}


// ====================
// Verify and consume
// ====================

export async function verifyAndConsumeLockedCode(
    tx: Prisma.TransactionClient,
    context: VerificationContext,
    code: string,
): Promise<MutationOutcome<void>> {
    const {
        bookingId,
        operation,
        now,
        secret,
    } = context;

    const current = await findVerificationChallenge(
        tx,
        bookingId,
        operation
    );

    if (!current) {
        return failure(invalidCodeError());
    }

    if (current.consumedAt) {
        return failure(
            new AppError(
                409,
                "CODE_ALREADY_USED",
                "Verification code has already been consumed"
            )
        );
    }

    // Expiry is exclusive.
    if (now.getTime() >= current.expiresAt.getTime()) {
        return failure(
            new AppError(
                409,
                "CODE_EXPIRED",
                "Verification code has expired"
            )
        );
    }

    const budget = getVerificationBudget(current, now);

    if (
        budget.budgetFailedAttempts >=
        VERIFICATION_POLICY.MAX_BUDGET_FAILED_ATTEMPTS
    ) {
        return failure(
            budgetExhaustedError(
                budget.budgetWindowStartedAt,
                now
            )
        );
    }

    if (
        current.failedAttempts >=
        VERIFICATION_POLICY.MAX_FAILED_ATTEMPTS
    ) {
        return failure(generationExhaustedError());
    }

    const matches = matchesVerificationCode(
        secret,
        {
            bookingId,
            operation,
            generation: current.generation,
        },
        code,
        current.verifierHmac
    );

    if (!matches) {
        const failedAttempts =
            current.failedAttempts + 1;

        const budgetFailedAttempts =
            budget.budgetFailedAttempts + 1;

        await updateVerificationChallenge(
            tx,
            bookingId,
            operation,
            current.generation,
            {
                failedAttempts,
                budgetFailedAttempts,
                budgetWindowStartedAt:
                    budget.budgetWindowStartedAt,
            }
        );

        // Return a failure outcome instead of throwing.
        // The failed attempt must commit.

        if (
            budgetFailedAttempts >=
            VERIFICATION_POLICY.MAX_BUDGET_FAILED_ATTEMPTS
        ) {
            return failure(
                budgetExhaustedError(
                    budget.budgetWindowStartedAt,
                    now
                )
            );
        }

        if (
            failedAttempts >=
            VERIFICATION_POLICY.MAX_FAILED_ATTEMPTS
        ) {
            return failure(generationExhaustedError());
        }

        return failure(invalidCodeError());
    }

    await updateVerificationChallenge(
        tx,
        bookingId,
        operation,
        current.generation,
        {
            ...budget,
            consumedAt: now,
        }
    );

    return success(undefined);
}