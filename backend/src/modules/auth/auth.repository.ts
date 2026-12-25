import type {
    Prisma,
} from "../../generated/prisma/client.js";

import type {
    GoogleIdentity,
} from "./validators/google-identity.validator.js";

export async function upsertGoogleUser(
    tx: Prisma.TransactionClient,
    identity: GoogleIdentity
) {
    return tx.user.upsert({
        where: {
            googleSub: identity.googleSub,
        },

        create: {
            googleSub: identity.googleSub,
            email: identity.email,
            name: identity.name,
            avatarUrl: identity.avatarUrl,
        },

        update: {
            email: identity.email,
            name: identity.name,
            avatarUrl: identity.avatarUrl,
            updatedAt: new Date(),
        },

        select: {
            id: true,
            collegeId: true,
        },
    });
}

export async function getDatabaseTime(
    tx: Prisma.TransactionClient
): Promise<Date> {
    const result = await tx.$queryRaw<{ now: Date }[]>`
        SELECT date_trunc(
            'milliseconds',
            clock_timestamp()
        ) AS now
    `;

    const row = result[0];

    if (!row) {
        throw new Error("Unable to retrieve database time");
    }

    return row.now;
}

export async function createAuthSession(
    tx: Prisma.TransactionClient,
    input: {
        userId: string;
        createdAt: Date;
        expiresAt: Date;
    }
) {
    return tx.authSession.create({
        data: {
            userId: input.userId,
            createdAt: input.createdAt,
            expiresAt: input.expiresAt,
        },

        select: {
            id: true,
            expiresAt: true,
        },
    });
}

export async function createRefreshTokenRecord(
    tx: Prisma.TransactionClient,
    input: {
        sessionId: string;
        tokenHash: Uint8Array;
        generation: number;
        createdAt: Date;
        expiresAt: Date;
    }
) {
    return tx.refreshToken.create({
        data: {
            sessionId: input.sessionId,
            tokenHash: Uint8Array.from(input.tokenHash),
            generation: input.generation,
            createdAt: input.createdAt,
            expiresAt: input.expiresAt,
        },

        select: {
            id: true,
        },
    });
}


export async function findRefreshTokenByHash(
    db: Prisma.TransactionClient,
    tokenHash: Uint8Array
) {
    return db.refreshToken.findUnique({
        where: {
            tokenHash: Uint8Array.from(tokenHash),
        },

        select: {
            id: true,
            sessionId: true,
            generation: true,
            consumedAt: true,
            expiresAt: true,
        },
    });
}

export async function lockAuthSession(
    tx: Prisma.TransactionClient,
    sessionId: string
): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id
        FROM auth_sessions
        WHERE id = ${sessionId}::uuid
        FOR UPDATE
    `;

    return rows.length === 1;
}

export async function findAuthSession(
    db: Prisma.TransactionClient,
    sessionId: string
) {
    return db.authSession.findUnique({
        where: {
            id: sessionId,
        },

        select: {
            id: true,
            userId: true,
            expiresAt: true,
            revokedAt: true,
        },
    });
}

export async function consumeRefreshToken(
    tx: Prisma.TransactionClient,
    tokenId: string,
    now: Date
) {
    return tx.refreshToken.update({
        where: {
            id: tokenId,
        },

        data: {
            consumedAt: now,
        },

        select: {
            id: true,
        },
    });
}

export async function revokeAuthSession(
    tx: Prisma.TransactionClient,
    sessionId: string,
    reason: "LOGOUT" | "TOKEN_REUSE",
    now: Date
) {
    return tx.authSession.update({
        where: {
            id: sessionId,
        },

        data: {
            revokedAt: now,
            revokeReason: reason,
        },

        select: {
            id: true,
        },
    });
}