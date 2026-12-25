import prisma from "../../db/prisma.js";
import { AppError } from "../../utils/app-error.js";

import {
    accessTokenService,
    csrfTokenService,
} from "./auth.dependencies.js";

import {
    findRefreshTokenByHash,
    lockAuthSession,
    findAuthSession,
    consumeRefreshToken,
    createRefreshTokenRecord,
    revokeAuthSession,
    getDatabaseTime,
} from "./auth.repository.js";

import {
    generateRefreshToken,
    hashRefreshToken,
    isValidRefreshToken,
} from "./utils/refresh-token.js";

import type {
    AccessTokenClaims,
} from "./utils/access-token.js";

import {
    TRANSACTION_OPTIONS,
    configureTransaction
} from "../../utils/transaction.js";

interface RefreshInput {
    refreshToken: unknown;
    accessToken: unknown;
    csrfCookie: unknown;
    csrfHeader: unknown;
}

export interface PreparedRefresh {
    sessionId: string;
    tokenHash: Uint8Array;
    accessClaims: AccessTokenClaims | null;
}

export type RefreshResult =
    | {
          status: "ROTATED";

          accessToken: string;
          refreshToken: string;

          accessExpiresAt: Date;
          sessionExpiresAt: Date;
      }
    | {
          status: "REUSE_DETECTED";
      };

function invalidRefresh(): AppError {
    return new AppError(
        401,
        "REFRESH_INVALID",
        "Invalid refresh credential"
    );
}

function invalidSession(): AppError {
    return new AppError(
        401,
        "INVALID_SESSION",
        "The authentication session is no longer valid"
    );
}

export async function prepareRefresh(
    input: RefreshInput
): Promise<PreparedRefresh> {
    if (!isValidRefreshToken(input.refreshToken)) {
        throw invalidRefresh();
    }

    const tokenHash = hashRefreshToken(input.refreshToken);

    const token = await findRefreshTokenByHash(
        prisma,
        tokenHash
    );

    if (!token) {
        throw invalidRefresh();
    }

    const csrfValid = csrfTokenService.verifyCsrfToken(
        token.sessionId,
        input.csrfCookie,
        input.csrfHeader
    );

    if (!csrfValid) {
        throw new AppError(
            403,
            "CSRF_INVALID",
            "CSRF validation failed"
        );
    }

    let accessClaims: AccessTokenClaims | null = null;

    if (input.accessToken !== undefined) {
        const verification =
            await accessTokenService.verifyAccessToken(
                input.accessToken
            );

        if (verification.status === "INVALID") {
            throw invalidSession();
        }

        if (verification.claims.sid !== token.sessionId) {
            throw invalidSession();
        }

        accessClaims = verification.claims;
    }

    return {
        sessionId: token.sessionId,
        tokenHash,
        accessClaims,
    };
}

export async function rotateRefreshToken(
    context: PreparedRefresh
): Promise<RefreshResult> {
    const nextRefreshToken = generateRefreshToken();

    const nextTokenHash =
        hashRefreshToken(nextRefreshToken);

    return prisma.$transaction(
        async tx => {
            await configureTransaction(tx);

            const locked = await lockAuthSession(
                tx,
                context.sessionId
            );

            if (!locked) {
                throw invalidSession();
            }

            // Fresh reads AFTER obtaining the session lock.

            const session = await findAuthSession(
                tx,
                context.sessionId
            );

            const token = await findRefreshTokenByHash(
                tx,
                context.tokenHash
            );

            const now = await getDatabaseTime(tx);

            if (
                !session ||
                !token ||
                token.sessionId !== session.id
            ) {
                throw invalidSession();
            }

            if (
                session.revokedAt !== null ||
                session.expiresAt <= now
            ) {
                throw invalidSession();
            }

            if (
                context.accessClaims &&
                context.accessClaims.sub !== session.userId
            ) {
                throw invalidSession();
            }

            // Reuse detection must commit revocation.

            if (token.consumedAt !== null) {
                await revokeAuthSession(
                    tx,
                    session.id,
                    "TOKEN_REUSE",
                    now
                );

                return {
                    status: "REUSE_DETECTED",
                } as const;
            }

            if (
                token.expiresAt <= now ||
                token.expiresAt.getTime() !==
                    session.expiresAt.getTime()
            ) {
                throw invalidSession();
            }

            // Avoid issuing unusable sub-second credentials.

            if (
                session.expiresAt.getTime() -
                    now.getTime() < 1000
            ) {
                throw invalidSession();
            }

            await consumeRefreshToken(
                tx,
                token.id,
                now
            );

            await createRefreshTokenRecord(tx, {
                sessionId: session.id,
                tokenHash: nextTokenHash,
                generation: token.generation + 1,
                createdAt: now,

                // Never extend the original session.
                expiresAt: session.expiresAt,
            });

            const {
                token: accessToken,
                accessExpiresAt,
            } = await accessTokenService.signAccessToken(
                {
                    userId: session.userId,
                    sessionId: session.id,
                    sessionExpiresAt: session.expiresAt,
                },
                now
            );

            return {
                status: "ROTATED",

                accessToken,
                refreshToken: nextRefreshToken,

                accessExpiresAt,
                sessionExpiresAt: session.expiresAt,
            } as const;
        },
        TRANSACTION_OPTIONS,
    );
}