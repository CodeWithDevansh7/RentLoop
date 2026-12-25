import * as oidc from "openid-client";
import { EncryptJWT, jwtDecrypt, errors } from "jose";
import { z } from "zod";

import { AUTH_CONSTANTS } from "../auth.constants.js";

const oauthFlowSchema = z.strictObject({
    purpose: z.literal("google-oauth-flow"),

    state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),

    nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/),

    codeVerifier: z
        .string()
        .regex(/^[A-Za-z0-9._~-]{43,128}$/),

    iat: z.number().int().nonnegative(),
    exp: z.number().int().positive(),
});

export type OAuthFlowClaims = z.infer<
    typeof oauthFlowSchema
>;

export function createOAuthFlowService(secretKey: Uint8Array) {
    if (secretKey.byteLength !== 32) {
        throw new Error(
            "OAuth flow encryption key must be 256 bits"
        );
    }

    const key = Uint8Array.from(secretKey);

    async function createFlow(now: Date = new Date()) {
        const issuedAt = Math.floor(now.getTime() / 1000);

        const expiresAt =
            issuedAt + AUTH_CONSTANTS.OAUTH_FLOW_TTL_SECONDS;

        const claims = oauthFlowSchema.parse({
            purpose: "google-oauth-flow",

            state: oidc.randomState(),
            nonce: oidc.randomNonce(),
            codeVerifier: oidc.randomPKCECodeVerifier(),

            iat: issuedAt,
            exp: expiresAt,
        });

        const encryptedFlow = await new EncryptJWT(claims)
            .setProtectedHeader({
                alg: "dir",
                enc: "A256GCM",
                typ: "oauth-flow+jwt",
            })
            .encrypt(key);

        const codeChallenge =
            await oidc.calculatePKCECodeChallenge(
                claims.codeVerifier
            );

        return {
            state: claims.state,
            nonce: claims.nonce,
            codeChallenge,
            encryptedFlow,
            flowExpiresAt: new Date(expiresAt * 1000),
        };
    }

    async function readFlow(
        encryptedFlow: unknown,
        now: Date = new Date()
    ): Promise<OAuthFlowClaims | null> {
        if (
            typeof encryptedFlow !== "string" ||
            encryptedFlow.length === 0
        ) {
            return null;
        }

        try {
            const { payload } = await jwtDecrypt(
                encryptedFlow,
                key,
                {
                    keyManagementAlgorithms: ["dir"],
                    contentEncryptionAlgorithms: ["A256GCM"],

                    typ: "oauth-flow+jwt",
                    requiredClaims: ["iat", "exp"],

                    currentDate: now,
                    clockTolerance: 0,
                }
            );

            const parsed = oauthFlowSchema.safeParse(payload);

            if (!parsed.success) {
                return null;
            }

            const claims = parsed.data;
            const nowSeconds = Math.floor(now.getTime() / 1000);

            if (
                claims.iat > nowSeconds ||
                claims.exp <= claims.iat ||
                claims.exp - claims.iat >
                    AUTH_CONSTANTS.OAUTH_FLOW_TTL_SECONDS
            ) {
                return null;
            }

            return claims;
        } catch (error) {
            if (error instanceof errors.JOSEError) {
                return null;
            }

            throw error;
        }
    }

    return {
        createFlow,
        readFlow,
    };
}