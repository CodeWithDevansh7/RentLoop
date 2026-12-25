import { randomBytes } from "node:crypto";
import * as oidc from "openid-client";
import { describe, expect, it } from "vitest";

import {
    createOAuthFlowService,
} from "../../../src/modules/auth/utils/oauth-flow.js";

const service = createOAuthFlowService(randomBytes(32));

const now = new Date("2026-12-25T10:00:00.000Z");

describe("OAuth flow utilities", () => {
    it("creates and decrypts valid OAuth flow state", async () => {
        const flow = await service.createFlow(now);

        const claims = await service.readFlow(
            flow.encryptedFlow,
            now
        );

        expect(claims).toMatchObject({
            purpose: "google-oauth-flow",
            state: flow.state,
            nonce: flow.nonce,
        });

        expect(claims?.codeVerifier).toBeDefined();
    });

    it("generates a matching S256 PKCE challenge", async () => {
        const flow = await service.createFlow(now);

        const claims = await service.readFlow(
            flow.encryptedFlow,
            now
        );

        if (!claims) {
            throw new Error("Expected valid OAuth flow");
        }

        const expectedChallenge =
            await oidc.calculatePKCECodeChallenge(
                claims.codeVerifier
            );

        expect(flow.codeChallenge).toBe(
            expectedChallenge
        );
    });

    it("creates independent authorization flows", async () => {
        const first = await service.createFlow(now);
        const second = await service.createFlow(now);

        expect(first.state).not.toBe(second.state);
        expect(first.nonce).not.toBe(second.nonce);

        expect(first.codeChallenge).not.toBe(
            second.codeChallenge
        );
    });

    it("rejects expired OAuth flows", async () => {
        const flow = await service.createFlow(now);

        expect(flow.flowExpiresAt.getTime()).toBe(
            now.getTime() + 600_000
        );

        const claims = await service.readFlow(
            flow.encryptedFlow,
            flow.flowExpiresAt
        );

        expect(claims).toBeNull();
    });

    it("rejects flows encrypted with another key", async () => {
        const otherService =
            createOAuthFlowService(randomBytes(32));

        const flow = await otherService.createFlow(now);

        expect(
            await service.readFlow(
                flow.encryptedFlow,
                now
            )
        ).toBeNull();
    });

    it("rejects tampered encrypted OAuth flows", async () => {
        const flow = await service.createFlow(now);

        const parts = flow.encryptedFlow.split(".");

        const ciphertext = parts[3];

        if (!ciphertext) {
            throw new Error("Expected JWE ciphertext");
        }

        const replacement =
            ciphertext.startsWith("A") ? "B" : "A";

        parts[3] = replacement + ciphertext.slice(1);

        expect(
            await service.readFlow(
                parts.join("."),
                now
            )
        ).toBeNull();
    });

    it("rejects malformed and missing OAuth flows", async () => {
        expect(
            await service.readFlow(undefined, now)
        ).toBeNull();

        expect(
            await service.readFlow("invalid-flow", now)
        ).toBeNull();
    });

    it("rejects invalid encryption key lengths", () => {
        expect(() =>
            createOAuthFlowService(randomBytes(16))
        ).toThrow();
    });
});