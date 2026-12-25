import { Buffer } from "node:buffer";

import { env } from "../../config/env.js";

import {
    createAccessTokenService,
} from "./utils/access-token.js";

import {
    createCsrfTokenService,
} from "./utils/csrf-token.js";

import {
    createAuthCookieService,
} from "./utils/auth-cookies.js";

import {
    createOAuthFlowService,
} from "./utils/oauth-flow.js";

import {
    createGoogleProvider,
} from "./providers/google.provider.js";

export const accessTokenService =
    createAccessTokenService(
        Buffer.from(env.ACCESS_TOKEN_SECRET, "hex")
    );

export const csrfTokenService =
    createCsrfTokenService(
        Buffer.from(env.CSRF_SECRET, "hex")
    );

export const oauthFlowService =
    createOAuthFlowService(
        Buffer.from(env.OAUTH_FLOW_SECRET, "hex")
    );

export const authCookieService =
    createAuthCookieService(
        env.APP_ORIGIN.startsWith("https://")
    );

const googleProvider =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? createGoogleProvider({
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
          })
        : undefined;

export async function getGoogleConfiguration() {
    if (!googleProvider) {
        throw new Error(
            "Google OAuth provider is not configured"
        );
    }

    return googleProvider.getConfiguration();
}