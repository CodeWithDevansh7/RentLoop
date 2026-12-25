import * as oidc from "openid-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("openid-client", async importOriginal => {
    const actual = await importOriginal<typeof oidc>();

    return {
        ...actual,
        authorizationCodeGrant: vi.fn(),
    };
});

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

import {
    completeGoogleIdentity,
} from "../../../src/modules/auth/auth.service.js";

import {
    getGoogleConfiguration,
    oauthFlowService,
} from "../../../src/modules/auth/auth.dependencies.js";

const configuration = new oidc.Configuration(
    {
        issuer: "https://accounts.google.com",

        authorization_endpoint:
            "https://accounts.google.com/o/oauth2/v2/auth",

        token_endpoint:
            "https://oauth2.googleapis.com/token",
    },

    "test-google-client-id"
);

const claims = {
    sub: "123456789",
    email: "student@example.com",
    email_verified: true,
    name: "Student Name",

    picture:
        "https://lh3.googleusercontent.com/test-picture",

    iss: "https://accounts.google.com",
    aud: "test-google-client-id",

    iat: 1798182000,
    exp: 1798185600,
};

function mockGoogleTokens(
    overrides: Record<string, unknown> = {}
) {
    const mockResponse = {
        access_token: "test-google-access-token",
        token_type: "bearer",
        id_token: "test-google-id-token",

        claims: () => ({
            ...claims,
            ...overrides,
        }),

        expiresIn: () => 3600,
    };

    vi.mocked(oidc.authorizationCodeGrant)
        .mockResolvedValue(
            mockResponse as unknown as Awaited<
                ReturnType<typeof oidc.authorizationCodeGrant>
            >
        );
}

async function createCallback() {
    const flow = await oauthFlowService.createFlow();

    const query = new URLSearchParams({
        code: "test-authorization-code",
        state: flow.state,
    });

    return {
        flow,
        query,
    };
}

describe("Google OAuth callback", () => {
    beforeEach(() => {
        vi.resetAllMocks();

        vi.mocked(getGoogleConfiguration)
            .mockResolvedValue(configuration);

        mockGoogleTokens();
    });

    it("returns only verified Google identity fields", async () => {
        const { flow, query } = await createCallback();

        const identity = await completeGoogleIdentity(
            query.toString(),
            flow.encryptedFlow
        );

        expect(identity).toEqual({
            googleSub: claims.sub,
            email: claims.email,
            name: claims.name,
            avatarUrl: claims.picture,
        });

        const decodedFlow =
            await oauthFlowService.readFlow(
                flow.encryptedFlow
            );

        expect(
            oidc.authorizationCodeGrant
        ).toHaveBeenCalledWith(
            configuration,
            expect.any(URL),
            {
                pkceCodeVerifier: decodedFlow?.codeVerifier,
                expectedState: flow.state,
                expectedNonce: flow.nonce,
                idTokenExpected: true,
            }
        );
    });

    it("rejects a missing OAuth flow cookie", async () => {
        const { query } = await createCallback();

        expect(
            await completeGoogleIdentity(
                query.toString(),
                undefined
            )
        ).toBeNull();

        expect(
            oidc.authorizationCodeGrant
        ).not.toHaveBeenCalled();
    });

    it("rejects mismatched state before token exchange", async () => {
        const { flow, query } = await createCallback();

        query.set("state", oidc.randomState());

        expect(
            await completeGoogleIdentity(
                query.toString(),
                flow.encryptedFlow
            )
        ).toBeNull();

        expect(
            oidc.authorizationCodeGrant
        ).not.toHaveBeenCalled();
    });

    it("rejects duplicated callback parameters", async () => {
        const { flow, query } = await createCallback();

        query.append("code", "another-code");

        expect(
            await completeGoogleIdentity(
                query.toString(),
                flow.encryptedFlow
            )
        ).toBeNull();

        expect(
            oidc.authorizationCodeGrant
        ).not.toHaveBeenCalled();
    });

    it("rejects denied Google authorization", async () => {
        const { flow, query } = await createCallback();

        query.delete("code");
        query.set("error", "access_denied");

        expect(
            await completeGoogleIdentity(
                query.toString(),
                flow.encryptedFlow
            )
        ).toBeNull();

        expect(
            oidc.authorizationCodeGrant
        ).not.toHaveBeenCalled();
    });

    it("rejects unknown callback parameters", async () => {
        const { flow, query } = await createCallback();

        query.set("redirect", "https://example.com");

        expect(
            await completeGoogleIdentity(
                query.toString(),
                flow.encryptedFlow
            )
        ).toBeNull();

        expect(
            oidc.authorizationCodeGrant
        ).not.toHaveBeenCalled();
    });

    it("rejects failed authorization code exchanges", async () => {
        const { flow, query } = await createCallback();

        vi.mocked(oidc.authorizationCodeGrant)
            .mockRejectedValueOnce(
                new Error("Test exchange failure")
            );

        expect(
            await completeGoogleIdentity(
                query.toString(),
                flow.encryptedFlow
            )
        ).toBeNull();
    });

    it("rejects unverified Google email addresses", async () => {
        const { flow, query } = await createCallback();

        mockGoogleTokens({
            email_verified: false,
        });

        expect(
            await completeGoogleIdentity(
                query.toString(),
                flow.encryptedFlow
            )
        ).toBeNull();
    });

    it("ignores unsafe optional avatar URLs", async () => {
        const { flow, query } = await createCallback();

        mockGoogleTokens({
            picture: "javascript:alert(1)",
        });

        const identity = await completeGoogleIdentity(
            query.toString(),
            flow.encryptedFlow
        );

        expect(identity).not.toBeNull();
        expect(identity?.avatarUrl).toBeNull();
    });
});