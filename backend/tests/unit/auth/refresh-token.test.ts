import { describe, expect, it } from "vitest";
import { Buffer } from "node:buffer";

import {
    generateRefreshToken,
    hashRefreshToken,
    isValidRefreshToken,
} from "../../../src/modules/auth/utils/refresh-token.js";

describe("Refresh token utilities", () => {
    it("generates a valid 256-bit refresh token", () => {
        const token = generateRefreshToken();

        expect(token).toHaveLength(43);
        expect(isValidRefreshToken(token)).toBe(true);

        expect(
            Buffer.from(token, "base64url")
        ).toHaveLength(32);
    });

    it("generates different tokens", () => {
        const first = generateRefreshToken();
        const second = generateRefreshToken();

        expect(first).not.toBe(second);
    });

    it("rejects malformed refresh tokens", () => {
        const invalidTokens = [
            undefined,
            null,
            123,
            "",
            "invalid-token",
            "a".repeat(42),
            "a".repeat(44),
            "+".repeat(43),
            "a".repeat(43) + "=",
        ];

        for (const token of invalidTokens) {
            expect(isValidRefreshToken(token)).toBe(false);
        }
    });

    it("rejects non-canonical Base64URL encoding", () => {
        const token = "A".repeat(42) + "B";

        expect(isValidRefreshToken(token)).toBe(false);
    });

    it("generates a 32-byte SHA-256 hash", () => {
        const token = generateRefreshToken();

        expect(hashRefreshToken(token)).toHaveLength(32);
    });

    it("produces the same hash for the same token", () => {
        const token = generateRefreshToken();

        expect(hashRefreshToken(token)).toEqual(
            hashRefreshToken(token)
        );
    });

    it("produces different hashes for different tokens", () => {
        const first = generateRefreshToken();
        const second = generateRefreshToken();

        expect(hashRefreshToken(first)).not.toEqual(
            hashRefreshToken(second)
        );
    });

    it("matches a known SHA-256 test vector", () => {
        const hash = hashRefreshToken("abc");

        expect(Buffer.from(hash).toString("hex")).toBe(
            "ba7816bf8f01cfea414140de5dae2223b" +
            "00361a396177a9cb410ff61f20015ad"
        );
    });
});