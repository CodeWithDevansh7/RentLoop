import { Buffer } from "node:buffer";
import {
    randomBytes,
    createHmac,
    timingSafeEqual,
} from "node:crypto";

import { AUTH_CONSTANTS } from "../auth.constants.js";

function encodeField(value: Uint8Array): Buffer {
    const length = Buffer.alloc(4);

    length.writeUInt32BE(value.byteLength);

    return Buffer.concat([length, value]);
}

function decodeComponent(value: string): Buffer | null {
    if (!/^[A-Za-z0-9_-]{43}$/.test(value)) {
        return null;
    }

    const decoded = Buffer.from(value, "base64url");

    if (
        decoded.length !== 32 ||
        decoded.toString("base64url") !== value
    ) {
        return null;
    }

    return decoded;
}

export function createCsrfTokenService(secretKey: Uint8Array) {
    if (secretKey.byteLength !== 32) {
        throw new Error("CSRF secret key must be 256 bits");
    }

    const key = Uint8Array.from(secretKey);

    function computeMac(
        sessionId: string,
        nonce: Uint8Array
    ): Buffer {
        return createHmac("sha256", key)
            .update(encodeField(
                Buffer.from(sessionId, "utf8")
            ))
            .update(encodeField(nonce))
            .digest();
    }

    function generateCsrfToken(sessionId: string): string {
        const nonce = randomBytes(
            AUTH_CONSTANTS.CSRF_NONCE_BYTES
        );

        const mac = computeMac(sessionId, nonce);

        return [
            nonce.toString("base64url"),
            mac.toString("base64url"),
        ].join(".");
    }

    function verifyCsrfToken(
        sessionId: string,
        cookieToken: unknown,
        headerToken: unknown
    ): boolean {
        if (
            typeof cookieToken !== "string" ||
            typeof headerToken !== "string"
        ) {
            return false;
        }

        if (
            cookieToken.length !== 87 ||
            headerToken.length !== 87
        ) {
            return false;
        }

        const [noncePart, macPart, ...extraParts] =
            cookieToken.split(".");

        if (
            !noncePart ||
            !macPart ||
            extraParts.length !== 0
        ) {
            return false;
        }

        const nonce = decodeComponent(noncePart);
        const submittedMac = decodeComponent(macPart);

        if (!nonce || !submittedMac) {
            return false;
        }

        const cookieBytes = Buffer.from(cookieToken, "utf8");
        const headerBytes = Buffer.from(headerToken, "utf8");

        if (
            cookieBytes.length !== headerBytes.length ||
            !timingSafeEqual(cookieBytes, headerBytes)
        ) {
            return false;
        }

        const expectedMac = computeMac(sessionId, nonce);

        return timingSafeEqual(submittedMac, expectedMac);
    }

    return {
        generateCsrfToken,
        verifyCsrfToken,
    };
}