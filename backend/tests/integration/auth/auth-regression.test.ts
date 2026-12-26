import { randomUUID } from "node:crypto";

import {
    describe,
    it,
    expect,
    beforeEach,
    afterEach,
} from "vitest";

import request from "supertest";

import app from "../../../src/app.js";
import prisma from "../../../src/db/prisma.js";

import { env } from "../../../src/config/env.js";

import {
    createLoginSession,
} from "../../../src/modules/auth/auth.service.js";

import {
    prepareRefresh,
    rotateRefreshToken,
} from "../../../src/modules/auth/refresh.service.js";

import {
    findRefreshTokenByHash,
} from "../../../src/modules/auth/auth.repository.js";

import {
    hashRefreshToken,
} from "../../../src/modules/auth/utils/refresh-token.js";

type Login = Awaited<ReturnType<typeof createLoginSession>>;

describe("Authentication security regression", () => {
    let googleSub: string;

    beforeEach(() => {
        googleSub = `auth-regression-${randomUUID()}`;
    });

    afterEach(async () => {
        await prisma.$transaction(async (tx) => {
            await tx.$executeRaw`
                DELETE FROM auth_sessions
                WHERE user_id IN (
                    SELECT id
                    FROM users
                    WHERE google_sub = ${googleSub}
                )
            `;

            await tx.$executeRaw`
                DELETE FROM users
                WHERE google_sub = ${googleSub}
            `;
        });
    });

    async function login(): Promise<Login> {
        return createLoginSession({
            googleSub,
            email: `${googleSub}@example.com`,
            name: "Regression Test User",
            avatarUrl: null,
        });
    }

    async function getSessionId(loginResult: Login) {
        const token = await findRefreshTokenByHash(
            prisma,
            hashRefreshToken(loginResult.refreshToken)
        );

        if (!token) {
            throw new Error("Missing refresh-token record");
        }

        return token.sessionId;
    }

    async function rotate(loginResult: Login) {
        const context = await prepareRefresh({
            refreshToken: loginResult.refreshToken,
            accessToken: undefined,
            csrfCookie: loginResult.csrfToken,
            csrfHeader: loginResult.csrfToken,
        });

        const result = await rotateRefreshToken(context);

        if (result.status !== "ROTATED") {
            throw new Error("Expected successful token rotation");
        }

        return result;
    }

    function refreshRequest(loginResult: Login) {
        return request(app)
            .post("/api/v1/auth/refresh")
            .set("Origin", env.APP_ORIGIN)
            .set(
                "Cookie",
                [
                    `rl_refresh=${loginResult.refreshToken}`,
                    `rl_csrf=${loginResult.csrfToken}`,
                ].join("; ")
            );
    }

    it("stores only refresh hashes and preserves absolute expiry after rotation", async () => {
        const initial = await login();

        const sessionId = await getSessionId(initial);

        const rotated = await rotate(initial);

        expect(rotated.refreshToken).not.toBe(
            initial.refreshToken
        );

        expect(rotated.sessionExpiresAt).toEqual(
            initial.sessionExpiresAt
        );

        const records = await prisma.$queryRaw<
            Array<{
                generation: number;
                token_hash: Uint8Array;
                consumed_at: Date | null;
                expires_at: Date;
            }>
        >`
            SELECT
                generation,
                token_hash,
                consumed_at,
                expires_at
            FROM refresh_tokens
            WHERE session_id = ${sessionId}::uuid
            ORDER BY generation
        `;

        expect(records).toHaveLength(2);

        expect(records[0].generation).toBe(1);
        expect(records[0].consumed_at).not.toBeNull();

        expect(records[1].generation).toBe(2);
        expect(records[1].consumed_at).toBeNull();

        expect(Array.from(records[0].token_hash)).toEqual(
            Array.from(
                hashRefreshToken(initial.refreshToken)
            )
        );

        expect(Array.from(records[1].token_hash)).toEqual(
            Array.from(
                hashRefreshToken(rotated.refreshToken)
            )
        );

        for (const record of records) {
            expect(record.token_hash.byteLength).toBe(32);

            expect(record.expires_at).toEqual(
                initial.sessionExpiresAt
            );
        }
    });

    it("does not revoke a session when a consumed token is presented with invalid CSRF or during a probe", async () => {
        const initial = await login();

        const rotated = await rotate(initial);

        const invalidCsrf = await refreshRequest(initial)
            .set("X-CSRF-Token", "invalid-token");

        expect(invalidCsrf.status).toBe(403);

        expect(invalidCsrf.body.error.code).toBe(
            "CSRF_INVALID"
        );

        const probe = await request(app)
            .get("/api/v1/auth/session")
            .set(
                "Cookie",
                `rl_refresh=${initial.refreshToken}`
            );

        expect(probe.status).toBe(401);

        const activeSession = await request(app)
            .get("/api/v1/users/me")
            .set(
                "Cookie",
                `rl_access=${rotated.accessToken}`
            );

        expect(activeSession.status).toBe(200);
    });

    it("revokes only the affected session family after valid reuse", async () => {
        const firstDevice = await login();
        const secondDevice = await login();

        const rotated = await rotate(firstDevice);

        const replay = await refreshRequest(firstDevice)
            .set("X-CSRF-Token", firstDevice.csrfToken);

        expect(replay.status).toBe(401);

        expect(replay.body.error.code).toBe(
            "REFRESH_REUSE_DETECTED"
        );

        const revokedSession = await request(app)
            .get("/api/v1/users/me")
            .set(
                "Cookie",
                `rl_access=${rotated.accessToken}`
            );

        expect(revokedSession.status).toBe(401);

        expect(revokedSession.body.error.code).toBe(
            "INVALID_SESSION"
        );

        const unaffectedSession = await request(app)
            .get("/api/v1/users/me")
            .set(
                "Cookie",
                `rl_access=${secondDevice.accessToken}`
            );

        expect(unaffectedSession.status).toBe(200);
    });

    it("rejects refresh after absolute session expiry", async () => {
        const initial = await login();

        const sessionId = await getSessionId(initial);

        const expiredAt = new Date(
            Date.now() - 60_000
        );

        const createdAt = new Date(
            expiredAt.getTime() - 7 * 24 * 60 * 60 * 1000
        );

        // Simulate an expired session without weakening
        // PostgreSQL's native lifetime constraints.

        await prisma.$transaction(async (tx) => {
            await tx.$executeRaw`
                UPDATE auth_sessions
                SET
                    created_at = ${createdAt},
                    expires_at = ${expiredAt}
                WHERE id = ${sessionId}::uuid
            `;

            await tx.$executeRaw`
                UPDATE refresh_tokens
                SET
                    created_at = ${createdAt},
                    expires_at = ${expiredAt}
                WHERE session_id = ${sessionId}::uuid
            `;
        });

        const response = await refreshRequest(initial)
            .set("X-CSRF-Token", initial.csrfToken);

        expect(response.status).toBe(401);

        expect(response.body.error.code).toBe(
            "INVALID_SESSION"
        );

        const records = await prisma.$queryRaw<
            Array<{
                generation: number;
                consumed_at: Date | null;
            }>
        >`
            SELECT generation, consumed_at
            FROM refresh_tokens
            WHERE session_id = ${sessionId}::uuid
        `;

        expect(records).toHaveLength(1);
        expect(records[0].generation).toBe(1);
        expect(records[0].consumed_at).toBeNull();
    });
});