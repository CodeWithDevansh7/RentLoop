import  prisma  from "../../db/prisma.js";
import { AppError } from "../../utils/app-error.js";

import {
    accessTokenService,
    csrfTokenService,
} from "./auth.dependencies.js";

import {
    findAuthSession,
    findRefreshTokenByHash,
    getDatabaseTime,
    lockAuthSession,
    revokeAuthSession,
} from "./auth.repository.js";

import {
    hashRefreshToken,
    isValidRefreshToken,
} from "./utils/refresh-token.js";

import {
    TRANSACTION_OPTIONS,
    configureTransaction
} from "../../utils/transaction.js";

interface CredentialInput {
    accessToken: unknown;
    refreshToken: unknown;
}

interface LogoutInput extends CredentialInput {
    csrfCookie: unknown;
    csrfHeader: unknown;
}

export interface AuthContext {
    userId: string;
    sessionId: string;
    collegeId: string | null;
}

type AuthSession = NonNullable<
    Awaited<ReturnType<typeof findAuthSession>>
>;

type RefreshRecord = Awaited<
    ReturnType<typeof findRefreshTokenByHash>
>;

function authRequired(): AppError {
    return new AppError(
        401,
        "AUTH_REQUIRED",
        "Authentication required"
    );
}

function invalidSession(): AppError {
    return new AppError(
        401,
        "INVALID_SESSION",
        "Invalid authentication session"
    );
}

function accessExpired(): AppError {
    return new AppError(
        401,
        "ACCESS_TOKEN_EXPIRED",
        "Access token has expired"
    );
}

function isActiveSession(
    session: AuthSession | null,
    now: Date
): session is AuthSession {
    return (
        session !== null &&
        session.revokedAt === null &&
        session.expiresAt > now
    );
}

function isCurrentRefreshToken(
    token: RefreshRecord,
    session: AuthSession,
    now: Date
): boolean {
    return (
        token !== null &&
        token.sessionId === session.id &&
        token.consumedAt === null &&
        token.expiresAt > now &&
        token.expiresAt.getTime() ===
            session.expiresAt.getTime()
    );
}

export async function authenticateAccessToken(
    token: unknown
): Promise<AuthContext> {
    if (token === undefined) {
        throw authRequired();
    }

    const verification =
        await accessTokenService.verifyAccessToken(token);

    if (verification.status === "INVALID") {
        throw invalidSession();
    }

    if (verification.status === "EXPIRED") {
        throw accessExpired();
    }

    const claims = verification.claims;

    const session = await findAuthSession(
        prisma,
        claims.sid
    );

    const now = await getDatabaseTime(prisma);

    if (
        !isActiveSession(session, now) ||
        session.userId !== claims.sub
    ) {
        throw invalidSession();
    }

    if (claims.exp * 1000 <= now.getTime()) {
        throw accessExpired();
    }

    const user = await prisma.user.findUnique({
        where: {
            id: session.userId,
        },

        select: {
            id: true,
            collegeId: true,
        },
    });

    if (!user) {
        throw invalidSession();
    }

    return {
        userId: user.id,
        sessionId: session.id,
        collegeId: user.collegeId,
    };
}

async function resolveCredentials(
    input: CredentialInput
) {
    const hasAccess = input.accessToken !== undefined;
    const hasRefresh = input.refreshToken !== undefined;

    const access = hasAccess
        ? await accessTokenService.verifyAccessToken(
            input.accessToken
        )
        : null;

    const accessClaims =
        access && access.status !== "INVALID"
            ? access.claims
            : null;

    const refreshHash =
        isValidRefreshToken(input.refreshToken)
            ? hashRefreshToken(input.refreshToken)
            : null;

    const refresh = refreshHash
        ? await findRefreshTokenByHash(
            prisma,
            refreshHash
        )
        : null;

    if (
        accessClaims &&
        refresh &&
        accessClaims.sid !== refresh.sessionId
    ) {
        throw invalidSession();
    }

    return {
        hasAccess,
        hasRefresh,

        accessClaims,

        accessWasValid:
            access?.status === "VALID",

        refresh,
        refreshHash,

        sessionId:
            accessClaims?.sid ??
            refresh?.sessionId ??
            null,
    };
}

type ResolvedCredentials = Awaited<
    ReturnType<typeof resolveCredentials>
>;

function assertSessionBinding(
    credentials: ResolvedCredentials,
    session: AuthSession
): void {
    if (
        credentials.hasAccess &&
        credentials.accessClaims === null
    ) {
        throw invalidSession();
    }

    if (
        credentials.hasRefresh &&
        credentials.refresh === null
    ) {
        throw invalidSession();
    }

    if (
        credentials.accessClaims &&
        (
            credentials.accessClaims.sub !== session.userId ||
            credentials.accessClaims.sid !== session.id
        )
    ) {
        throw invalidSession();
    }

    if (
        credentials.refresh &&
        (
            credentials.refresh.sessionId !== session.id ||
            credentials.refresh.expiresAt.getTime() !==
                session.expiresAt.getTime()
        )
    ) {
        throw invalidSession();
    }
}

function hasValidAccess(
    credentials: ResolvedCredentials,
    now: Date
): boolean {
    return (
        credentials.accessWasValid &&
        credentials.accessClaims !== null &&
        credentials.accessClaims.exp * 1000 >
            now.getTime()
    );
}


export async function probeSession(
    input: CredentialInput
) {
    const credentials =
        await resolveCredentials(input);

    if (
        !credentials.hasAccess &&
        !credentials.hasRefresh
    ) {
        throw authRequired();
    }

    if (!credentials.sessionId) {
        throw invalidSession();
    }

    const session = await findAuthSession(
        prisma,
        credentials.sessionId
    );

    const now = await getDatabaseTime(prisma);

    if (!isActiveSession(session, now)) {
        throw invalidSession();
    }

    assertSessionBinding(credentials, session);

    const user = await prisma.user.findUnique({
        where: {
            id: session.userId,
        },

        select: {
            collegeId: true,
        },
    });

    if (!user) {
        throw invalidSession();
    }

    const common = {
        sessionExpiresAt:
            session.expiresAt.toISOString(),

        onboarded: user.collegeId !== null,
    };

    if (
        hasValidAccess(credentials, now) &&
        credentials.accessClaims
    ) {
        return {
            state: "AUTHENTICATED" as const,

            accessExpiresAt: new Date(
                credentials.accessClaims.exp * 1000
            ).toISOString(),

            ...common,
        };
    }

    if (
        isCurrentRefreshToken(
            credentials.refresh,
            session,
            now
        )
    ) {
        return {
            state: "REFRESH_REQUIRED" as const,
            accessExpiresAt: null,

            ...common,
        };
    }

    throw invalidSession();
}


export type PreparedLogout =
    ResolvedCredentials & {
        sessionId: string;
    };

export async function prepareLogout(
    input: LogoutInput
): Promise<PreparedLogout | null> {
    const credentials =
        await resolveCredentials(input);

    // Missing or unknown session.
    if (!credentials.sessionId) {
        return null;
    }

    const session = await findAuthSession(
        prisma,
        credentials.sessionId
    );

    const now = await getDatabaseTime(prisma);

    // Already expired, deleted or revoked sessions
    // require cookie clearing only.
    if (!isActiveSession(session, now)) {
        return null;
    }

    assertSessionBinding(credentials, session);

    const csrfValid = csrfTokenService.verifyCsrfToken(
        session.id,
        input.csrfCookie,
        input.csrfHeader
    );

    if (!csrfValid) {
        throw new AppError(
            403,
            "CSRF_INVALID",
            "CSRF validation failed"
        );
    }

    const authorized =
        hasValidAccess(credentials, now) ||
        isCurrentRefreshToken(
            credentials.refresh,
            session,
            now
        );

    if (!authorized) {
        throw invalidSession();
    }

    return {
        ...credentials,
        sessionId: session.id,
    };
}

export async function logoutSession(
    context: PreparedLogout
): Promise<void> {
    await prisma.$transaction(
        async tx => {
            await configureTransaction(tx);

            const locked = await lockAuthSession(
                tx,
                context.sessionId
            );

            if (!locked) {
                return;
            }

            // Fresh reads after obtaining the same
            // session lock used by refresh rotation.

            const session = await findAuthSession(
                tx,
                context.sessionId
            );

            const refresh = context.refreshHash
                ? await findRefreshTokenByHash(
                    tx,
                    context.refreshHash
                )
                : null;

            const now = await getDatabaseTime(tx);

            if (!isActiveSession(session, now)) {
                return;
            }

            const freshCredentials = {
                ...context,
                refresh,
            };

            assertSessionBinding(
                freshCredentials,
                session
            );

            const authorized =
                hasValidAccess(freshCredentials, now) ||
                isCurrentRefreshToken(
                    refresh,
                    session,
                    now
                );

            if (!authorized) {
                throw invalidSession();
            }

            await revokeAuthSession(
                tx,
                session.id,
                "LOGOUT",
                now
            );
        },
        TRANSACTION_OPTIONS
    );
}