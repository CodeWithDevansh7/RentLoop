import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import {
    createAuthCookieService,
} from "../../../src/modules/auth/utils/auth-cookies.js";

function getSetCookies(response: request.Response): string[] {
    const cookies: unknown = response.headers["set-cookie"];

    if (
        !Array.isArray(cookies) ||
        !cookies.every(cookie => typeof cookie === "string")
    ) {
        throw new Error("Expected an array of Set-Cookie headers");
    }

    return cookies;
}

const now = new Date();

const input = {
    accessToken: "test-access-token",
    refreshToken: "test-refresh-token",
    csrfToken: "test-csrf-token",

    accessExpiresAt: new Date(
        now.getTime() + 900_000
    ),

    sessionExpiresAt: new Date(
        now.getTime() + 604_800_000
    ),
};

describe("Authentication cookies", () => {
    it("sets secure production cookies", async () => {
        const app = express();
        const service = createAuthCookieService(true);

        app.get("/", (_, res) => {
            service.setLoginCookies(res, input, now);
            res.sendStatus(200);
        });

        const response = await request(app).get("/");
        const cookies = getSetCookies(response);

        expect(cookies).toHaveLength(3);

        const access = cookies.find(
            c => c.startsWith("rl_access=")
        );

        const refresh = cookies.find(
            c => c.startsWith("rl_refresh=")
        );

        const csrf = cookies.find(
            c => c.startsWith("__Host-rl_csrf=")
        );

        expect(access).toBeDefined();
        expect(refresh).toBeDefined();
        expect(csrf).toBeDefined();

        expect(access).toContain("HttpOnly");
        expect(access).toContain("Secure");
        expect(access).toContain("Path=/api/v1;");
        expect(access).toContain("SameSite=Lax");
        expect(access).toContain("Max-Age=900");

        expect(refresh).toContain("HttpOnly");
        expect(refresh).toContain("Secure");
        expect(refresh).toContain("Path=/api/v1/auth;");
        expect(refresh).toContain("SameSite=Lax");
        expect(refresh).toContain("Max-Age=604800");

        expect(csrf).toContain("Secure");
        expect(csrf).toContain("Path=/;");
        expect(csrf).toContain("SameSite=Lax");
        expect(csrf).not.toContain("HttpOnly");

        for (const cookie of cookies) {
            expect(cookie).not.toContain("Domain=");
        }
    });

    it("uses local development cookie configuration", async () => {
        const app = express();
        const service = createAuthCookieService(false);

        app.get("/", (_, res) => {
            service.setLoginCookies(res, input, now);
            res.sendStatus(200);
        });

        const response = await request(app).get("/");
        const cookies = getSetCookies(response);

        expect(cookies).toHaveLength(3);

        expect(
            cookies.some(c => c.startsWith("rl_csrf="))
        ).toBe(true);

        expect(
            cookies.some(c => c.startsWith("__Host-rl_csrf="))
        ).toBe(false);

        for (const cookie of cookies) {
            expect(cookie).not.toContain("Secure");
        }
    });

    it("does not replace CSRF cookies during refresh", async () => {
        const app = express();
        const service = createAuthCookieService(true);

        app.get("/", (_, res) => {
            service.setAccessAndRefreshCookies(
                res,
                input,
                now
            );

            res.sendStatus(200);
        });

        const response = await request(app).get("/");
        const cookies = getSetCookies(response);

        expect(cookies).toHaveLength(2);

        expect(
            cookies.some(c => c.startsWith("rl_access="))
        ).toBe(true);

        expect(
            cookies.some(c => c.startsWith("rl_refresh="))
        ).toBe(true);

        expect(
            cookies.some(c => c.includes("rl_csrf="))
        ).toBe(false);
    });

    it("caps cookie lifetimes at the session deadline", async () => {
        const app = express();
        const service = createAuthCookieService(true);

        app.get("/", (_, res) => {
            service.setLoginCookies(
                res,
                {
                    ...input,

                    sessionExpiresAt: new Date(
                        now.getTime() + 300_000
                    ),
                },
                now
            );

            res.sendStatus(200);
        });

        const response = await request(app).get("/");
        const cookies = getSetCookies(response);

        expect(cookies).toHaveLength(3);

        for (const cookie of cookies) {
            expect(cookie).toContain("Max-Age=300;");
        }
    });

    it("clears session cookies using their original paths", async () => {
        const app = express();
        const service = createAuthCookieService(true);

        app.get("/", (_, res) => {
            service.clearSessionCookies(res);
            res.sendStatus(204);
        });

        const response = await request(app).get("/");
        const cookies = getSetCookies(response);

        expect(response.status).toBe(204);
        expect(cookies).toHaveLength(3);

        const access = cookies.find(
            c => c.startsWith("rl_access=;")
        );

        const refresh = cookies.find(
            c => c.startsWith("rl_refresh=;")
        );

        const csrf = cookies.find(
            c => c.startsWith("__Host-rl_csrf=;")
        );

        expect(access).toBeDefined();
        expect(refresh).toBeDefined();
        expect(csrf).toBeDefined();

        expect(access).toContain("Path=/api/v1;");
        expect(refresh).toContain("Path=/api/v1/auth;");
        expect(csrf).toContain("Path=/;");

        for (const cookie of cookies) {
            expect(cookie).toContain("Expires=");
        }
    });

    it("sets a short-lived OAuth flow cookie", async () => {
        const app = express();
        const service = createAuthCookieService(true);

        app.get("/", (_, res) => {
            service.setOAuthFlowCookie(
                res,
                "encrypted-flow",
                new Date(now.getTime() + 600_000),
                now
            );

            res.sendStatus(200);
        });

        const response = await request(app).get("/");
        const cookies = getSetCookies(response);

        expect(cookies).toHaveLength(1);

        expect(cookies[0]).toContain("rl_oauth_flow=");
        expect(cookies[0]).toContain("Max-Age=600;");
        expect(cookies[0]).toContain("HttpOnly");
        expect(cookies[0]).toContain("Secure");
        expect(cookies[0]).toContain("SameSite=Lax");

        expect(cookies[0]).toContain(
            "Path=/api/v1/auth/google;"
        );
    });

    it("clears the OAuth flow cookie", async () => {
        const app = express();
        const service = createAuthCookieService(true);

        app.get("/", (_, res) => {
            service.clearOAuthFlowCookie(res);
            res.sendStatus(204);
        });

        const response = await request(app).get("/");
        const cookies = getSetCookies(response);

        expect(response.status).toBe(204);
        expect(cookies).toHaveLength(1);

        expect(cookies[0]).toContain("rl_oauth_flow=;");
        expect(cookies[0]).toContain("Expires=");

        expect(cookies[0]).toContain(
            "Path=/api/v1/auth/google;"
        );
    });
});