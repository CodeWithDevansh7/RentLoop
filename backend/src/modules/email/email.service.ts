import { env } from "../../config/env.js";

import type {
    EmailProvider,
    EmailMessage,
    EmailDeliveryResult,
} from "./email.types.js";

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

const EMAIL_TIMEOUT_MS = 10_000;

interface BrevoConfig {
    apiKey: string;
    from: string;
}

export function createBrevoEmailProvider(
    config: BrevoConfig,
    fetcher: typeof fetch = fetch,
): EmailProvider {
    return {
        async send(
            message: EmailMessage
        ): Promise<EmailDeliveryResult> {
            try {
                const response = await fetcher(BREVO_URL, {
                    method: "POST",

                    headers: {
                        "api-key": config.apiKey,
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                    },

                    body: JSON.stringify({
                        sender: {
                            name: "RentLoop",
                            email: config.from,
                        },

                        to: [
                            { email: message.to },
                        ],

                        subject: message.subject,
                        textContent: message.text,

                        headers: {
                            idempotencyKey: message.idempotencyKey,
                        },
                    }),

                    signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
                    redirect: "error",
                });

                if (response.status === 201) {
                    await response.body?.cancel()
                        .catch(() => undefined);

                    return { status: "accepted" };
                }

                const body: unknown = await response.json()
                    .catch(() => null);

                const code =
                    body !== null &&
                    typeof body === "object" &&
                    "code" in body
                        ? body.code
                        : undefined;

                if (
                    code === "duplicate_parameter" ||
                    code === "duplicate_request"
                ) {
                    return {
                        status: "uncertain",
                        reason: "PROVIDER_DUPLICATE_REQUEST",
                    };
                }

                if (response.status === 429) {
                    return {
                        status: "retryable",
                        reason: "PROVIDER_RATE_LIMITED",
                    };
                }

                if (
                    [401, 402, 403, 404, 405, 406, 422]
                        .includes(response.status)
                    ||
                    (
                        response.status === 400 &&
                        (
                            code === "invalid_parameter" ||
                            code === "missing_parameter" ||
                            code === "out_of_range"
                        )
                    )
                ) {
                    return {
                        status: "permanent",
                        reason: `PROVIDER_HTTP_${response.status}`,
                    };
                }

                return {
                    status: "uncertain",
                    reason: `PROVIDER_HTTP_${response.status}`,
                };

            } catch {
                return {
                    status: "uncertain",
                    reason: "PROVIDER_TRANSPORT_ERROR",
                };
            }
        },
    };
}

export function createConfiguredEmailProvider(): EmailProvider {
    if (env.NODE_ENV === "test") {
        throw new Error(
            "Live email provider is disabled in tests"
        );
    }

    if (!env.MAIL_API_KEY || !env.MAIL_FROM) {
        throw new Error(
            "Email provider is not configured"
        );
    }

    return createBrevoEmailProvider({
        apiKey: env.MAIL_API_KEY,
        from: env.MAIL_FROM,
    });
}