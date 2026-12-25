import * as oidc from "openid-client";

import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";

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