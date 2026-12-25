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