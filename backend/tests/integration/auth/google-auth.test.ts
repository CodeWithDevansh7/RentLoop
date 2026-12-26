import * as oidc from "openid-client";
import request from "supertest";

import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

vi.mock(
    "../../../src/modules/auth/auth.dependencies.js",
    async importOriginal => {
        const actual = await importOriginal<
            typeof import(
                "../../../src/modules/auth/auth.dependencies.js"
            )
        >();

        return {
            ...actual,
            getGoogleConfiguration: vi.fn(),
        };
    }
);

import app from "../../../src/app.js";
import { env } from "../../../src/config/env.js";

import {
    getGoogleConfiguration,
    oauthFlowService,
} from "../../../src/modules/auth/auth.dependencies.js";

const googleConfig = new oidc.Configuration(
    {
        issuer: "https://accounts.google.com",

        authorization_endpoint:
            "https://accounts.google.com/o/oauth2/v2/auth",
    },

    "test-google-client-id"
);

describe("Google authentication initiation", () => {
    beforeEach(() => {
        vi.mocked(getGoogleConfiguration)
            .mockReset()
            .mockResolvedValue(googleConfig);
    });

    it("redirects to Google with required OAuth parameters", async () => {
        const response = await request(app)
            .get("/api/v1/auth/google");

        expect(response.status).toBe(302);

        const location =
            new URL(response.headers.location);

        expect(location.origin).toBe(
            "https://accounts.google.com"
        );

        expect(
            location.searchParams.get("response_type")
        ).toBe("code");

        expect(
            location.searchParams.get("scope")
        ).toBe("openid email profile");

        expect(
            location.searchParams.get("redirect_uri")
        ).toBe(env.GOOGLE_REDIRECT_URI);

        expect(
            location.searchParams.get("code_challenge_method")
        ).toBe("S256");

        expect(
            location.searchParams.get("access_type")
        ).toBe("online");

        expect(location.searchParams.get("state"))
            .toBeTruthy();

        expect(location.searchParams.get("nonce"))
            .toBeTruthy();

        expect(location.searchParams.get("code_challenge"))
            .toBeTruthy();

        expect(location.searchParams.has("client_secret"))
            .toBe(false);

        expect(location.searchParams.has("code_verifier"))
            .toBe(false);

        expect(response.headers["cache-control"])
            .toBe("no-store");
    });

    it("sets encrypted flow state matching the authorization URL", async () => {
        const response = await request(app)
            .get("/api/v1/auth/google");

        expect(response.status).toBe(302);

        const cookies: unknown =
            response.headers["set-cookie"];

        if (
            !Array.isArray(cookies) ||
            !cookies.every(c => typeof c === "string")
        ) {
            throw new Error("Expected Set-Cookie headers");
        }

        const flowCookie = cookies.find(
            c => c.startsWith("rl_oauth_flow=")
        );

        if (!flowCookie) {
            throw new Error("Expected OAuth flow cookie");
        }

        expect(flowCookie).toContain("HttpOnly");

        expect(flowCookie).toContain(
            "Path=/api/v1/auth/google;"
        );

        const cookieValue = flowCookie
            .slice("rl_oauth_flow=".length)
            .split(";")[0];

        if (!cookieValue) {
            throw new Error("Expected OAuth flow value");
        }

        const claims = await oauthFlowService.readFlow(
            decodeURIComponent(cookieValue)
        );

        if (!claims) {
            throw new Error("Could not decrypt OAuth flow");
        }

        const location =
            new URL(response.headers.location);

        expect(claims.state).toBe(
            location.searchParams.get("state")
        );

        expect(claims.nonce).toBe(
            location.searchParams.get("nonce")
        );

        const challenge =
            await oidc.calculatePKCECodeChallenge(
                claims.codeVerifier
            );

        expect(challenge).toBe(
            location.searchParams.get("code_challenge")
        );
    });

    it("rejects unexpected redirect parameters", async () => {
        const response = await request(app)
            .get("/api/v1/auth/google")
            .query({
                redirect: "https://example.com",
            });

        expect(response.status).toBe(400);

        expect(
            getGoogleConfiguration
        ).not.toHaveBeenCalled();

        expect(response.headers["set-cookie"])
            .toBeUndefined();
    });

    it("handles unavailable Google provider configuration", async () => {
        vi.mocked(getGoogleConfiguration)
            .mockRejectedValueOnce(
                new Error("Test provider failure")
            );

        const response = await request(app)
            .get("/api/v1/auth/google");

        expect(response.status).toBe(503);

        expect(response.body.error.code).toBe(
            "TEMPORARILY_UNAVAILABLE"
        );

        expect(response.headers["set-cookie"])
            .toBeUndefined();
    });
});