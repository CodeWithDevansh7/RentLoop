import {
    describe,
    expect,
    it,
    vi,
} from "vitest";

import {
    createBrevoEmailProvider,
} from "../../../src/modules/email/email.service.js";

const config = {
    apiKey: "test-api-key",
    from: "sender@example.test",
};

const message = {
    to: "recipient@example.test",
    subject: "RentLoop — Test",
    text: "Test notification",
    idempotencyKey: "f68407c0-7257-4a51-a1ce-53d67e04c391",
};

describe("Brevo email provider", () => {
    it("sends a configured email with an idempotency key", async () => {
        const fetcher = vi.fn<typeof fetch>();

        fetcher.mockResolvedValue(
            new Response(
                JSON.stringify({ messageId: "test-message" }),
                { status: 201 }
            )
        );

        const provider = createBrevoEmailProvider(
            config,
            fetcher
        );

        const result = await provider.send(message);

        expect(result).toEqual({
            status: "accepted",
        });

        expect(fetcher).toHaveBeenCalledTimes(1);

        const [url, options] = fetcher.mock.calls[0]!;

        expect(url).toBe(
            "https://api.brevo.com/v3/smtp/email"
        );

        expect(JSON.parse(String(options?.body))).toMatchObject({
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
        });

        expect(options?.signal).toBeInstanceOf(AbortSignal);
    });

    it.each([
        [429, "retryable"],
        [401, "permanent"],
        [403, "permanent"],
        [500, "uncertain"],
        [503, "uncertain"],
    ] as const)(
        "classifies HTTP %i as %s",
        async (httpStatus, expectedStatus) => {
            const fetcher = vi.fn<typeof fetch>();

            fetcher.mockResolvedValue(
                new Response(null, {
                    status: httpStatus,
                })
            );

            const provider = createBrevoEmailProvider(
                config,
                fetcher
            );

            const result = await provider.send(message);

            expect(result.status).toBe(expectedStatus);
            expect(fetcher).toHaveBeenCalledTimes(1);
        }
    );

    it("treats network failures as uncertain", async () => {
        const fetcher = vi.fn<typeof fetch>();

        fetcher.mockRejectedValue(
            new Error("Connection interrupted")
        );

        const provider = createBrevoEmailProvider(
            config,
            fetcher
        );

        expect(await provider.send(message)).toEqual({
            status: "uncertain",
            reason: "PROVIDER_TRANSPORT_ERROR",
        });
    });

    it("treats invalid parameters as permanent failures", async () => {
        const fetcher = vi.fn<typeof fetch>();

        fetcher.mockResolvedValue(
            new Response(
                JSON.stringify({
                    code: "invalid_parameter",
                }),
                { status: 400 }
            )
        );

        const provider = createBrevoEmailProvider(
            config,
            fetcher
        );

        expect((await provider.send(message)).status)
            .toBe("permanent");
    });

    it("does not retry duplicate provider requests", async () => {
        const fetcher = vi.fn<typeof fetch>();

        fetcher.mockResolvedValue(
            new Response(
                JSON.stringify({
                    code: "duplicate_parameter",
                }),
                { status: 400 }
            )
        );

        const provider = createBrevoEmailProvider(
            config,
            fetcher
        );

        expect((await provider.send(message)).status)
            .toBe("uncertain");

        expect(fetcher).toHaveBeenCalledTimes(1);
    });
});