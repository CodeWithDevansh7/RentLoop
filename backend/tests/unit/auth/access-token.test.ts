import { randomBytes, randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";

import {
    createAccessTokenService,
} from "../../../src/modules/auth/utils/access-token.js";

import {
    AUTH_CONSTANTS,
} from "../../../src/modules/auth/auth.constants.js";

const key = randomBytes(32);
const service = createAccessTokenService(key);

const now = new Date("2026-12-25T10:00:00.000Z");

const input = {
    userId: randomUUID(),
    sessionId: randomUUID(),
    sessionExpiresAt: new Date(
        now.getTime() + 7 * 24 * 60 * 60 * 1000
    ),
};

describe("Access token service", () => {
    it("signs and verifies a valid access token", async () => {
        const { token, accessExpiresAt } =
            await service.signAccessToken(input, now);

        const result =
            await service.verifyAccessToken(token, now);

        expect(result).toMatchObject({
            status: "VALID",
            claims: {
                sub: input.userId,
                sid: input.sessionId,
            },
        });

        expect(accessExpiresAt.getTime()).toBe(
            now.getTime() + 900_000
        );
    });

    it("caps expiry at the absolute session deadline", async () => {
        const sessionExpiresAt = new Date(
            now.getTime() + 300_000
        );

        const result = await service.signAccessToken(
            { ...input, sessionExpiresAt },
            now
        );

        expect(result.accessExpiresAt).toEqual(
            sessionExpiresAt
        );
    });

    it("rejects issuance for expired sessions", async () => {
        await expect(
            service.signAccessToken(
                { ...input, sessionExpiresAt: now },
                now
            )
        ).rejects.toThrow();
    });

    it("recognizes a genuinely expired token", async () => {
        const { token } =
            await service.signAccessToken(input, now);

        const future = new Date(now.getTime() + 900_000);

        const result =
            await service.verifyAccessToken(token, future);

        expect(result).toMatchObject({
            status: "EXPIRED",
            claims: {
                sub: input.userId,
                sid: input.sessionId,
            },
        });
    });

    it("rejects malformed JWTs", async () => {
        const result = await service.verifyAccessToken(
            "invalid.jwt.token",
            now
        );

        expect(result.status).toBe("INVALID");
    });

    it("rejects tokens signed using a different key", async () => {
        const otherService =
            createAccessTokenService(randomBytes(32));

        const { token } =
            await otherService.signAccessToken(input, now);

        const result =
            await service.verifyAccessToken(token, now);

        expect(result.status).toBe("INVALID");
    });

    it("does not classify a forged expired JWT as expired", async () => {
        const otherService =
            createAccessTokenService(randomBytes(32));

        const { token } =
            await otherService.signAccessToken(input, now);

        const future = new Date(now.getTime() + 900_000);

        const result =
            await service.verifyAccessToken(token, future);

        expect(result.status).toBe("INVALID");
    });

    it.each([
        { iss: "another-application" },
        { aud: "another-api" },
        { sid: "invalid-session-id" },
        { exp: Math.floor(now.getTime() / 1000) + 1800 },
        { iat: Math.floor(now.getTime() / 1000) + 60 },
    ])("rejects invalid claims: %j", async (overrides) => {
        const issuedAt = Math.floor(now.getTime() / 1000);

        const token = await new SignJWT({
            sub: input.userId,
            sid: input.sessionId,
            iss: AUTH_CONSTANTS.JWT_ISSUER,
            aud: AUTH_CONSTANTS.JWT_AUDIENCE,
            iat: issuedAt,
            exp: issuedAt + 900,
            ...overrides,
        })
            .setProtectedHeader({
                alg: "HS256",
                typ: "JWT",
            })
            .sign(key);

        const result =
            await service.verifyAccessToken(token, now);

        expect(result.status).toBe("INVALID");
    });

    it("rejects other signing algorithms", async () => {
        const issuedAt = Math.floor(now.getTime() / 1000);

        const token = await new SignJWT({
            sub: input.userId,
            sid: input.sessionId,
            iss: AUTH_CONSTANTS.JWT_ISSUER,
            aud: AUTH_CONSTANTS.JWT_AUDIENCE,
            iat: issuedAt,
            exp: issuedAt + 900,
        })
            .setProtectedHeader({
                alg: "HS384",
                typ: "JWT",
            })
            .sign(key);

        const result =
            await service.verifyAccessToken(token, now);

        expect(result.status).toBe("INVALID");
    });

    it("rejects insufficient signing keys", () => {
        expect(() =>
            createAccessTokenService(randomBytes(16))
        ).toThrow();
    });
});