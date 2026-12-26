import { randomUUID } from "node:crypto";

import request from "supertest";

import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import app from "../../../src/app.js";
import { env } from "../../../src/config/env.js";
import  prisma  from "../../../src/db/prisma.js";

import {
    createLoginSession,
} from "../../../src/modules/auth/auth.service.js";

import {
    accessTokenService,
    authCookieService,
} from "../../../src/modules/auth/auth.dependencies.js";

import {
    generateRefreshToken,
    hashRefreshToken,
} from "../../../src/modules/auth/utils/refresh-token.js";

const route = "/api/v1/auth/refresh";

const subjects: string[] = [];

const csrfCookieName =
    authCookieService.names.csrf;

type LoginResult = Awaited<
    ReturnType<typeof createLoginSession>
>;

async function createTestLogin() {
    const googleSub = `test-${randomUUID()}`;

    subjects.push(googleSub);

    const login = await createLoginSession({
        googleSub,
        email: `${googleSub}@example.com`,
        name: "Refresh Test User",
        avatarUrl: null,
    });

    const token = await prisma.refreshToken.findUniqueOrThrow({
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

function sendRefresh(
    login: LoginResult,
    options: {
        origin?: string;
        accessToken?: string;
        refreshToken?: string;
        csrfHeader?: string;
    } = {}
) {
    const cookies = [
        `rl_refresh=${
            options.refreshToken ?? login.refreshToken
        }`,

        `${csrfCookieName}=${login.csrfToken}`,
    ];

    if (options.accessToken !== undefined) {
        cookies.push(
            `rl_access=${options.accessToken}`
        );
    }

    return request(app)
        .post(route)
        .set(
            "Origin",
            options.origin ?? env.APP_ORIGIN
        )
        .set("Cookie", cookies.join("; "))
        .set(
            "X-CSRF-Token",
            options.csrfHeader ?? login.csrfToken
        );
}

function getCookie(
    response: request.Response,
    name: string
): string {
    const cookies: unknown =
        response.headers["set-cookie"];

    if (
        !Array.isArray(cookies) ||
        !cookies.every(c => typeof c === "string")
    ) {
        throw new Error("Expected Set-Cookie headers");
    }

    const cookie = cookies.find(
        c => c.startsWith(`${name}=`)
    );

    if (!cookie) {
        throw new Error(`Expected ${name} cookie`);
    }

    const value = cookie
        .slice(name.length + 1)
        .split(";")[0];

    if (!value) {
        throw new Error("Expected cookie value");
    }

    return decodeURIComponent(value);
}

afterEach(async () => {
    vi.restoreAllMocks();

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

describe("Refresh-token rotation", () => {
    it("rotates the refresh token and preserves session expiry", async () => {
        const login = await createTestLogin();

        const response = await sendRefresh(login);

        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);

        expect(
            response.body.data.sessionExpiresAt
        ).toBe(
            login.sessionExpiresAt.toISOString()
        );

        expect(response.body.data.accessToken)
            .toBeUndefined();

        expect(response.body.data.refreshToken)
            .toBeUndefined();

        const nextToken = getCookie(
            response,
            "rl_refresh"
        );

        expect(nextToken).not.toBe(
            login.refreshToken
        );

        const records =
            await prisma.refreshToken.findMany({
                where: {
                    sessionId: login.sessionId,
                },

                orderBy: {
                    generation: "asc",
                },
            });

        expect(records).toHaveLength(2);

        expect(records[0]?.generation).toBe(1);
        expect(records[0]?.consumedAt).not.toBeNull();

        expect(records[1]?.generation).toBe(2);
        expect(records[1]?.consumedAt).toBeNull();

        expect(records[1]?.expiresAt).toEqual(
            login.sessionExpiresAt
        );

        expect(
            Array.from(records[1]!.tokenHash)
        ).toEqual(
            Array.from(hashRefreshToken(nextToken))
        );

        const headers =
            response.headers["set-cookie"];

        expect(JSON.stringify(headers))
            .not.toContain(`${csrfCookieName}=`);
    });

    it("supports successive refresh-token generations", async () => {
        const login = await createTestLogin();

        const first = await sendRefresh(login);

        expect(first.status).toBe(200);

        const nextToken = getCookie(
            first,
            "rl_refresh"
        );

        const second = await sendRefresh(login, {
            refreshToken: nextToken,
        });

        expect(second.status).toBe(200);

        const tokens =
            await prisma.refreshToken.findMany({
                where: {
                    sessionId: login.sessionId,
                },

                orderBy: {
                    generation: "asc",
                },
            });

        expect(tokens).toHaveLength(3);

        expect(
            tokens.filter(t => t.consumedAt === null)
        ).toHaveLength(1);

        expect(tokens[2]?.generation).toBe(3);
    });

    it("commits session revocation when a consumed token is reused", async () => {
        const login = await createTestLogin();

        expect(
            (await sendRefresh(login)).status
        ).toBe(200);

        const replay = await sendRefresh(login);

        expect(replay.status).toBe(401);

        expect(replay.body.error.code).toBe(
            "REFRESH_REUSE_DETECTED"
        );

        const session =
            await prisma.authSession.findUniqueOrThrow({
                where: {
                    id: login.sessionId,
                },
            });

        expect(session.revokedAt).not.toBeNull();

        expect(session.revokeReason).toBe(
            "TOKEN_REUSE"
        );

        const cookies =
            JSON.stringify(
                replay.headers["set-cookie"]
            );

        expect(cookies).toContain("rl_access=;");
        expect(cookies).toContain("rl_refresh=;");
        expect(cookies).toContain(`${csrfCookieName}=;`);
    });

    it("handles two concurrent refresh requests safely", async () => {
        const login = await createTestLogin();

        const responses = await Promise.all([
            sendRefresh(login),
            sendRefresh(login),
        ]);

        expect(
            responses.map(r => r.status).sort()
        ).toEqual([200, 401]);

        const failed = responses.find(
            r => r.status === 401
        );

        expect(failed?.body.error.code).toBe(
            "REFRESH_REUSE_DETECTED"
        );

        const session =
            await prisma.authSession.findUniqueOrThrow({
                where: {
                    id: login.sessionId,
                },
            });

        expect(session.revokedAt).not.toBeNull();
        expect(session.revokeReason).toBe("TOKEN_REUSE");

        const tokens =
            await prisma.refreshToken.findMany({
                where: {
                    sessionId: login.sessionId,
                },
            });

        expect(tokens).toHaveLength(2);

        expect(
            tokens.filter(t => t.consumedAt === null)
        ).toHaveLength(1);

        const successful = responses.find(
            r => r.status === 200
        );

        const rotatedToken = getCookie(
            successful!,
            "rl_refresh"
        );

        const afterRevocation =
            await sendRefresh(login, {
                refreshToken: rotatedToken,
            });

        expect(afterRevocation.status).toBe(401);

        expect(afterRevocation.body.error.code).toBe(
            "INVALID_SESSION"
        );
    });

    it("rejects unknown refresh tokens without revoking sessions", async () => {
        const login = await createTestLogin();

        const response = await sendRefresh(login, {
            refreshToken: generateRefreshToken(),
        });

        expect(response.status).toBe(401);

        expect(response.body.error.code).toBe(
            "REFRESH_INVALID"
        );

        const session =
            await prisma.authSession.findUniqueOrThrow({
                where: {
                    id: login.sessionId,
                },
            });

        expect(session.revokedAt).toBeNull();
    });

    it("rejects requests from an untrusted origin", async () => {
        const login = await createTestLogin();

        const response = await sendRefresh(login, {
            origin: "https://example.com",
        });

        expect(response.status).toBe(403);

        expect(response.body.error.code).toBe(
            "ORIGIN_FORBIDDEN"
        );

        expect(response.headers["set-cookie"])
            .toBeUndefined();

        const tokens =
            await prisma.refreshToken.findMany({
                where: {
                    sessionId: login.sessionId,
                },
            });

        expect(tokens).toHaveLength(1);
        expect(tokens[0]?.consumedAt).toBeNull();
    });

    it("rejects invalid CSRF without changing the session", async () => {
        const login = await createTestLogin();

        const response = await sendRefresh(login, {
            csrfHeader: "invalid-csrf",
        });

        expect(response.status).toBe(403);

        expect(response.body.error.code).toBe(
            "CSRF_INVALID"
        );

        const session =
            await prisma.authSession.findUniqueOrThrow({
                where: {
                    id: login.sessionId,
                },
            });

        expect(session.revokedAt).toBeNull();

        expect(
            await prisma.refreshToken.count({
                where: {
                    sessionId: login.sessionId,
                },
            })
        ).toBe(1);
    });

    it("rejects access and refresh tokens from different sessions", async () => {
        const first = await createTestLogin();
        const second = await createTestLogin();

        const response = await sendRefresh(first, {
            accessToken: second.accessToken,
        });

        expect(response.status).toBe(401);

        expect(response.body.error.code).toBe(
            "INVALID_SESSION"
        );
    });

    it("rejects revoked sessions", async () => {
        const login = await createTestLogin();

        await prisma.authSession.update({
            where: {
                id: login.sessionId,
            },

            data: {
                revokedAt: new Date(),
                revokeReason: "LOGOUT",
            },
        });

        const response = await sendRefresh(login);

        expect(response.status).toBe(401);

        expect(response.body.error.code).toBe(
            "INVALID_SESSION"
        );
    });

    it("rolls back rotation if access token signing fails", async () => {
        const login = await createTestLogin();

        vi.spyOn(
            accessTokenService,
            "signAccessToken"
        ).mockRejectedValueOnce(
            new Error("Simulated signing failure")
        );

        const response = await sendRefresh(login);

        expect(response.status).toBe(500);

        const tokens =
            await prisma.refreshToken.findMany({
                where: {
                    sessionId: login.sessionId,
                },
            });

        expect(tokens).toHaveLength(1);
        expect(tokens[0]?.consumedAt).toBeNull();

        expect(response.headers["set-cookie"])
            .toBeUndefined();
    });

    it("rejects an unexpected request body", async () => {
        const login = await createTestLogin();

        const response = await sendRefresh(login)
            .send({
                sessionId: login.sessionId,
            });

        expect(response.status).toBe(400);
    });

    it("rejects duplicate refresh cookies", async () => {
        const login = await createTestLogin();

        const response = await request(app)
            .post(route)
            .set("Origin", env.APP_ORIGIN)
            .set("X-CSRF-Token", login.csrfToken)
            .set(
                "Cookie",
                [
                    `rl_refresh=${login.refreshToken}`,
                    `rl_refresh=${generateRefreshToken()}`,
                    `${csrfCookieName}=${login.csrfToken}`,
                ].join("; ")
            );

        expect(response.status).toBe(400);
    });
});