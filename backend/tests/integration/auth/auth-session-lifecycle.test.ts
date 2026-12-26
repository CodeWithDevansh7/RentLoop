import { randomUUID } from "node:crypto";
import request from "supertest";

import {
    afterEach,
    describe,
    expect,
    it,
} from "vitest";

import app from "../../../src/app.js";
import { env } from "../../../src/config/env.js";
import  prisma  from "../../../src/db/prisma.js";

import {
    createLoginSession,
} from "../../../src/modules/auth/auth.service.js";

import {
    authenticateAccessToken,
} from "../../../src/modules/auth/session.service.js";

import {
    authCookieService,
    accessTokenService,
} from "../../../src/modules/auth/auth.dependencies.js";

import {
    hashRefreshToken,
} from "../../../src/modules/auth/utils/refresh-token.js";

const subjects: string[] = [];

const names = authCookieService.names;

async function createTestLogin() {
    const googleSub = `test-${randomUUID()}`;

    subjects.push(googleSub);

    const login = await createLoginSession({
        googleSub,
        email: `${googleSub}@example.com`,
        name: "Session Lifecycle Test",
        avatarUrl: null,
    });

    const token =
        await prisma.refreshToken.findUniqueOrThrow({
            where: {
                tokenHash: Uint8Array.from(
                    hashRefreshToken(login.refreshToken)
                ),
            },
        });

    return {
        ...login,
        sessionId: token.sessionId,
    };
}

type TestLogin = Awaited<
    ReturnType<typeof createTestLogin>
>;

function accessCookie(login: TestLogin): string {
    return `${names.access}=${login.accessToken}`;
}

function refreshCookie(login: TestLogin): string {
    return `${names.refresh}=${login.refreshToken}`;
}

function csrfCookie(login: TestLogin): string {
    return `${names.csrf}=${login.csrfToken}`;
}

function logoutRequest(
    login: TestLogin,
    authenticationCookies: string[]
) {
    return request(app)
        .post("/api/v1/auth/logout")
        .set("Origin", env.APP_ORIGIN)
        .set("X-CSRF-Token", login.csrfToken)
        .set(
            "Cookie",
            [
                ...authenticationCookies,
                csrfCookie(login),
            ].join("; ")
        );
}

async function consumeInitialToken(login: TestLogin) {
    return request(app)
        .post("/api/v1/auth/refresh")
        .set("Origin", env.APP_ORIGIN)
        .set("X-CSRF-Token", login.csrfToken)
        .set(
            "Cookie",
            [
                refreshCookie(login),
                csrfCookie(login),
            ].join("; ")
        );
}

afterEach(async () => {
    const users = await prisma.user.findMany({
        where: {
            googleSub: {
                in: subjects,
            },
        },

        select: {
            id: true,
        },
    });

    const userIds = users.map(user => user.id);

    await prisma.authSession.deleteMany({
        where: {
            userId: {
                in: userIds,
            },
        },
    });

    await prisma.user.deleteMany({
        where: {
            id: {
                in: userIds,
            },
        },
    });

    subjects.length = 0;
});

describe("Session probe and logout", () => {
    it("returns AUTHENTICATED for valid access", async () => {
        const login = await createTestLogin();

        const response = await request(app)
            .get("/api/v1/auth/session")
            .set("Cookie", accessCookie(login));

        expect(response.status).toBe(200);

        expect(response.body.data).toMatchObject({
            state: "AUTHENTICATED",
            onboarded: false,

            accessExpiresAt:
                login.accessExpiresAt.toISOString(),

            sessionExpiresAt:
                login.sessionExpiresAt.toISOString(),
        });

        expect(response.headers["set-cookie"])
            .toBeUndefined();
    });

    it("returns REFRESH_REQUIRED without an access token", async () => {
        const login = await createTestLogin();

        const response = await request(app)
            .get("/api/v1/auth/session")
            .set("Cookie", refreshCookie(login));

        expect(response.status).toBe(200);

        expect(response.body.data).toMatchObject({
            state: "REFRESH_REQUIRED",
            accessExpiresAt: null,
            onboarded: false,
        });

        expect(response.headers["set-cookie"])
            .toBeUndefined();
    });

    it("rejects consumed refresh tokens without revocation", async () => {
        const login = await createTestLogin();

        expect(
            (await consumeInitialToken(login)).status
        ).toBe(200);

        const response = await request(app)
            .get("/api/v1/auth/session")
            .set("Cookie", refreshCookie(login));

        expect(response.status).toBe(401);

        expect(response.body.error.code).toBe(
            "INVALID_SESSION"
        );

        const session =
            await prisma.authSession.findUniqueOrThrow({
                where: {
                    id: login.sessionId,
                },
            });

        expect(session.revokedAt).toBeNull();
    });

    it("rejects mismatched session credentials", async () => {
        const first = await createTestLogin();
        const second = await createTestLogin();

        const response = await request(app)
            .get("/api/v1/auth/session")
            .set(
                "Cookie",
                [
                    accessCookie(first),
                    refreshCookie(second),
                ].join("; ")
            );

        expect(response.status).toBe(401);

        expect(response.body.error.code).toBe(
            "INVALID_SESSION"
        );
    });

    it("requires authentication for missing credentials", async () => {
        const response = await request(app)
            .get("/api/v1/auth/session");

        expect(response.status).toBe(401);

        expect(response.body.error.code).toBe(
            "AUTH_REQUIRED"
        );
    });

    it("logs out using a valid access token", async () => {
        const login = await createTestLogin();

        const response = await logoutRequest(
            login,
            [accessCookie(login)]
        );

        expect(response.status).toBe(204);

        expect(response.text).toBe("");

        const session =
            await prisma.authSession.findUniqueOrThrow({
                where: {
                    id: login.sessionId,
                },
            });

        expect(session.revokedAt).not.toBeNull();
        expect(session.revokeReason).toBe("LOGOUT");

        const cookies = JSON.stringify(
            response.headers["set-cookie"]
        );

        expect(cookies).toContain("rl_access=;");
        expect(cookies).toContain("rl_refresh=;");
        expect(cookies).toContain(`${names.csrf}=;`);
    });

    it("logs out with only a current refresh token", async () => {
        const login = await createTestLogin();

        const response = await logoutRequest(
            login,
            [refreshCookie(login)]
        );

        expect(response.status).toBe(204);

        const session =
            await prisma.authSession.findUniqueOrThrow({
                where: {
                    id: login.sessionId,
                },
            });

        expect(session.revokeReason).toBe("LOGOUT");
    });

    it("rejects logout with invalid CSRF", async () => {
        const login = await createTestLogin();

        const response = await logoutRequest(
            login,
            [accessCookie(login)]
        ).set("X-CSRF-Token", "invalid");

        expect(response.status).toBe(403);

        expect(response.body.error.code).toBe(
            "CSRF_INVALID"
        );

        expect(response.headers["set-cookie"])
            .toBeUndefined();

        const session =
            await prisma.authSession.findUniqueOrThrow({
                where: {
                    id: login.sessionId,
                },
            });

        expect(session.revokedAt).toBeNull();
    });

    it("rejects logout from an untrusted origin", async () => {
        const login = await createTestLogin();

        const response = await logoutRequest(
            login,
            [accessCookie(login)]
        ).set("Origin", "https://example.com");

        expect(response.status).toBe(403);

        expect(response.body.error.code).toBe(
            "ORIGIN_FORBIDDEN"
        );

        expect(response.headers["set-cookie"])
            .toBeUndefined();
    });

    it("rejects logout using only a consumed refresh token", async () => {
        const login = await createTestLogin();

        expect(
            (await consumeInitialToken(login)).status
        ).toBe(200);

        const response = await logoutRequest(
            login,
            [refreshCookie(login)]
        );

        expect(response.status).toBe(401);

        expect(response.body.error.code).toBe(
            "INVALID_SESSION"
        );

        const session =
            await prisma.authSession.findUniqueOrThrow({
                where: {
                    id: login.sessionId,
                },
            });

        expect(session.revokedAt).toBeNull();
    });

    it("permits repeated logout without credentials", async () => {
        const response = await request(app)
            .post("/api/v1/auth/logout")
            .set("Origin", env.APP_ORIGIN);

        expect(response.status).toBe(204);
        expect(response.text).toBe("");
    });

    it("rejects an otherwise valid access JWT after logout", async () => {
        const login = await createTestLogin();

        const beforeLogout =
            await authenticateAccessToken(
                login.accessToken
            );

        expect(beforeLogout.sessionId).toBe(
            login.sessionId
        );

        expect(
            (
                await logoutRequest(
                    login,
                    [accessCookie(login)]
                )
            ).status
        ).toBe(204);

        // The JWT signature is still valid.

        const verification =
            await accessTokenService.verifyAccessToken(
                login.accessToken
            );

        expect(verification.status).toBe("VALID");

        // But the application session is revoked.

        await expect(
            authenticateAccessToken(login.accessToken)
        ).rejects.toMatchObject({
            statusCode: 401,
            code: "INVALID_SESSION",
        });
    });
});