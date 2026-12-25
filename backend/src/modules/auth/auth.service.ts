import * as oidc from "openid-client";

import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";

import {
    getGoogleConfiguration,
    oauthFlowService,
} from "./auth.dependencies.js";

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