import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
    createCsrfTokenService,
} from "../../../src/modules/auth/utils/csrf-token.js";

const service = createCsrfTokenService(randomBytes(32));

const sessionId = randomUUID();

describe("CSRF token service", () => {
    it("generates and verifies a valid CSRF token", () => {
        const token = service.generateCsrfToken(sessionId);

        expect(token).toHaveLength(87);

        expect(
            service.verifyCsrfToken(sessionId, token, token)
        ).toBe(true);
    });

    it("generates different tokens", () => {
        const first = service.generateCsrfToken(sessionId);
        const second = service.generateCsrfToken(sessionId);

        expect(first).not.toBe(second);
    });

    it("rejects a token belonging to another session", () => {
        const token = service.generateCsrfToken(sessionId);

        expect(
            service.verifyCsrfToken(
                randomUUID(),
                token,
                token
            )
        ).toBe(false);
    });

    it("rejects a missing CSRF header", () => {
        const token = service.generateCsrfToken(sessionId);

        expect(
            service.verifyCsrfToken(
                sessionId,
                token,
                undefined
            )
        ).toBe(false);
    });

    it("rejects mismatched cookie and header tokens", () => {
        const first = service.generateCsrfToken(sessionId);
        const second = service.generateCsrfToken(sessionId);

        expect(
            service.verifyCsrfToken(
                sessionId,
                first,
                second
            )
        ).toBe(false);
    });

    it("rejects tampering even when cookie and header match", () => {
        const token = service.generateCsrfToken(sessionId);

        const replacement = token.startsWith("A") ? "B" : "A";

        const tamperedToken = replacement + token.slice(1);

        expect(
            service.verifyCsrfToken(
                sessionId,
                tamperedToken,
                tamperedToken
            )
        ).toBe(false);
    });

    it("rejects tokens generated using another secret", () => {
        const otherService =
            createCsrfTokenService(randomBytes(32));

        const token =
            otherService.generateCsrfToken(sessionId);

        expect(
            service.verifyCsrfToken(sessionId, token, token)
        ).toBe(false);
    });

    it("rejects malformed or missing tokens", () => {
        const invalidTokens = [
            undefined,
            null,
            123,
            "",
            "invalid-token",
            "a".repeat(87),
            "a".repeat(43) + "." + "b".repeat(42),
        ];

        for (const token of invalidTokens) {
            expect(
                service.verifyCsrfToken(
                    sessionId,
                    token,
                    token
                )
            ).toBe(false);
        }
    });

    it("rejects invalid secret key lengths", () => {
        expect(() =>
            createCsrfTokenService(randomBytes(16))
        ).toThrow();
    });
});