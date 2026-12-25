import * as oidc from "openid-client";

interface GoogleProviderOptions {
    clientId: string;
    clientSecret: string;
}

export function createGoogleProvider(
    options: GoogleProviderOptions
) {
    let configurationPromise:
        Promise<oidc.Configuration> | undefined;

    async function discoverProvider(): Promise<oidc.Configuration> {
        return oidc.discovery(
            new URL("https://accounts.google.com"),

            options.clientId,

            {
                id_token_signed_response_alg: "RS256",
            },

            oidc.ClientSecretPost(options.clientSecret),

            {
                timeout: 10,
                execute: [
                    oidc.enableNonRepudiationChecks,
                ],
            }
        );
    }

    function getConfiguration(): Promise<oidc.Configuration> {
        configurationPromise ??= discoverProvider().catch(
            (error: unknown) => {
                configurationPromise = undefined;
                throw error;
            }
        );

        return configurationPromise;
    }

    return {
        getConfiguration,
    };
}