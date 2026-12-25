import { randomBytes, createHash } from "node:crypto";
import { AUTH_CONSTANTS } from "../auth.constants.js";

export function generateRefreshToken(): string {
    return randomBytes(
        AUTH_CONSTANTS.REFRESH_TOKEN_BYTES
    ).toString("base64url");
}

export function isValidRefreshToken(
    token: unknown
): token is string {
    if (
        typeof token !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(token)
    ) {
        return false;
    }

    const decoded = Buffer.from(token, "base64url");

    return (
        decoded.length === AUTH_CONSTANTS.REFRESH_TOKEN_BYTES &&
        decoded.toString("base64url") === token
    );
}

export function hashRefreshToken(token: string): Uint8Array {
    const hash = createHash("sha256")
        .update(token, "utf8")
        .digest();

    return Uint8Array.from(hash);
}