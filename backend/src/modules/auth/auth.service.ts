import * as oidc from "openid-client";

import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";

import  prisma  from "../../db/prisma.js";

import { AUTH_CONSTANTS } from "./auth.constants.js";

import {
    upsertGoogleUser,
    getDatabaseTime,
    createAuthSession,
    createRefreshTokenRecord,
} from "./auth.repository.js";

import {
    generateRefreshToken,
    hashRefreshToken,
} from "./utils/refresh-token.js";

import {
    accessTokenService,
    csrfTokenService,
} from "./auth.dependencies.js";

import {
    getGoogleConfiguration,
    oauthFlowService,
} from "./auth.dependencies.js";

import {
    parseGoogleIdentity,
    type GoogleIdentity,
} from "./validators/google-identity.validator.js";

import {
    parseOAuthCallbackUrl,
} from "./validators/oauth-callback.validator.js";

import {
    TRANSACTION_OPTIONS,
    configureTransaction
} from "../../utils/transaction.js";


export async function createLoginSession(
    identity: GoogleIdentity
) {
    const refreshToken = generateRefreshToken();

    const tokenHash = hashRefreshToken(refreshToken);

    return prisma.$transaction(
        async tx => {
            await configureTransaction(tx);

            const user = await upsertGoogleUser(
                tx,
                identity
            );

            const now = await getDatabaseTime(tx);

            const sessionExpiresAt = new Date(
                now.getTime() +
                AUTH_CONSTANTS.SESSION_TTL_SECONDS * 1000
            );

            const session = await createAuthSession(tx, {
                userId: user.id,
                createdAt: now,
                expiresAt: sessionExpiresAt,
            });

            await createRefreshTokenRecord(tx, {
                sessionId: session.id,
                tokenHash,
                generation: 1,
                createdAt: now,
                expiresAt: session.expiresAt,
            });

            const { token, accessExpiresAt } =
                await accessTokenService.signAccessToken(
                    {
                        userId: user.id,
                        sessionId: session.id,
                        sessionExpiresAt: session.expiresAt,
                    },
                    now
                );

            const csrfToken =
                csrfTokenService.generateCsrfToken(
                    session.id
                );

            return {
                accessToken: token,
                refreshToken,
                csrfToken,
                accessExpiresAt,
                sessionExpiresAt: session.expiresAt,

                onboarded: user.collegeId !== null,
            };
        },
        TRANSACTION_OPTIONS,
    );
}


export async function beginGoogleSignIn() {
    let configuration: oidc.Configuration;

    try {
        configuration = await getGoogleConfiguration();
    } catch {
        throw new AppError(
            503,
            "TEMPORARILY_UNAVAILABLE",
            "Google sign-in is temporarily unavailable"
        );
    }

    const flow = await oauthFlowService.createFlow();

    const authorizationUrl = oidc.buildAuthorizationUrl(
        configuration,
        {
            redirect_uri: env.GOOGLE_REDIRECT_URI,

            scope: "openid email profile",

            state: flow.state,
            nonce: flow.nonce,

            code_challenge: flow.codeChallenge,
            code_challenge_method: "S256",

            access_type: "online",
        }
    );

    return {
        authorizationUrl: authorizationUrl.toString(),
        encryptedFlow: flow.encryptedFlow,
        flowExpiresAt: flow.flowExpiresAt,
    };
}


export async function completeGoogleIdentity(
    rawQuery: string,
    encryptedFlow: unknown
): Promise<GoogleIdentity | null> {
    const callbackUrl = parseOAuthCallbackUrl(
        rawQuery,
        env.GOOGLE_REDIRECT_URI
    );

    if (!callbackUrl) {
        return null;
    }

    const flow = await oauthFlowService.readFlow(
        encryptedFlow
    );

    if (!flow) {
        return null;
    }

    const returnedState =
        callbackUrl.searchParams.get("state");

    if (returnedState !== flow.state) {
        return null;
    }

    if (callbackUrl.searchParams.has("error")) {
        return null;
    }

    try {
        const configuration =
            await getGoogleConfiguration();

        const tokens = await oidc.authorizationCodeGrant(
            configuration,
            callbackUrl,
            {
                pkceCodeVerifier: flow.codeVerifier,
                expectedState: flow.state,
                expectedNonce: flow.nonce,
                idTokenExpected: true,
            }
        );

        const claims = tokens.claims();

        return parseGoogleIdentity(claims);
    } catch {
        // Never expose or log raw provider errors or tokens.
        return null;
    }
}