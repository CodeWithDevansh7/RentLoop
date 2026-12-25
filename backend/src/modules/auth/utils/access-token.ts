import { SignJWT, jwtVerify, errors } from "jose";
import { z } from "zod";
import { AUTH_CONSTANTS } from "../auth.constants.js";

const accessTokenClaimsSchema = z.strictObject({
    sub: z.uuid(),
    sid: z.uuid(),

    iss: z.literal(AUTH_CONSTANTS.JWT_ISSUER),
    aud: z.literal(AUTH_CONSTANTS.JWT_AUDIENCE),

    iat: z.number().int().nonnegative(),
    exp: z.number().int().positive(),
});

export type AccessTokenClaims = z.infer<
    typeof accessTokenClaimsSchema
>;

interface AccessTokenInput {
    userId: string;
    sessionId: string;
    sessionExpiresAt: Date;
}

export type AccessTokenResult =
    | {
          status: "VALID";
          claims: AccessTokenClaims;
      }
    | {
          status: "EXPIRED";
          claims: AccessTokenClaims;
      }
    | {
          status: "INVALID";
      };

export function createAccessTokenService(secretKey: Uint8Array) {
    if (secretKey.byteLength !== 32) {
        throw new Error(
            "Access token signing key must be 256 bits"
        );
    }

    const key = Uint8Array.from(secretKey);

    async function signAccessToken(
        input: AccessTokenInput,
        now: Date = new Date()
    ) {
        const issuedAt = Math.floor(now.getTime() / 1000);

        const sessionExpiresAt = Math.floor(
            input.sessionExpiresAt.getTime() / 1000
        );

        const expiresAt = Math.min(
            issuedAt + AUTH_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS,
            sessionExpiresAt
        );

        if (
            !Number.isFinite(expiresAt) ||
            !Number.isFinite(issuedAt) ||
            expiresAt <= issuedAt
        ) {
            throw new Error(
                "Cannot issue access token for an expired or invalid session"
            );
        }

        const claims = accessTokenClaimsSchema.parse({
            sub: input.userId,
            sid: input.sessionId,
            iss: AUTH_CONSTANTS.JWT_ISSUER,
            aud: AUTH_CONSTANTS.JWT_AUDIENCE,
            iat: issuedAt,
            exp: expiresAt,
        });

        const token = await new SignJWT(claims)
            .setProtectedHeader({
                alg: AUTH_CONSTANTS.JWT_ALGORITHM,
                typ: "JWT",
            })
            .sign(key);

        return {
            token,
            accessExpiresAt: new Date(expiresAt * 1000),
        };
    }

    async function verifyAccessToken(
        token: unknown,
        now: Date = new Date()
    ): Promise<AccessTokenResult> {
        if (typeof token !== "string" || token.length === 0) {
            return { status: "INVALID" };
        }

        const nowSeconds = Math.floor(now.getTime() / 1000);

        if (!Number.isFinite(nowSeconds)) {
            throw new Error("Invalid verification timestamp");
        }

        function validateClaims(payload: unknown) {
            const parsed = accessTokenClaimsSchema.safeParse(payload);

            if (!parsed.success) {
                return null;
            }

            const claims = parsed.data;

            if (
                claims.iat > nowSeconds ||
                claims.exp <= claims.iat ||
                claims.exp - claims.iat >
                    AUTH_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS
            ) {
                return null;
            }

            return claims;
        }

        try {
            const { payload } = await jwtVerify(token, key, {
                algorithms: [AUTH_CONSTANTS.JWT_ALGORITHM],
                issuer: AUTH_CONSTANTS.JWT_ISSUER,
                audience: AUTH_CONSTANTS.JWT_AUDIENCE,

                typ: "JWT",
                requiredClaims: ["sub", "sid", "iat", "exp"],

                clockTolerance: 0,
                currentDate: now,
            });

            const claims = validateClaims(payload);

            if (!claims) {
                return { status: "INVALID" };
            }

            return {
                status: "VALID",
                claims,
            };
        } catch (error) {
            if (
                error instanceof errors.JWTExpired &&
                error.claim === "exp"
            ) {
                const claims = validateClaims(error.payload);

                if (!claims) {
                    return { status: "INVALID" };
                }

                return {
                    status: "EXPIRED",
                    claims,
                };
            }

            if (error instanceof errors.JOSEError) {
                return { status: "INVALID" };
            }

            throw error;
        }
    }

    return {
        signAccessToken,
        verifyAccessToken,
    };
}