import type {
    Prisma,
} from "../../generated/prisma/client.js";

import type {
    UpdateProfileInput,
} from "./user.validator.js";

const meSelect = {
    id: true,
    name: true,
    email: true,
    avatarUrl: true,

    college: {
        select: {
            id: true,
            name: true,
        },
    },

    phone: true,
    bio: true,
    department: true,
    graduationYear: true,

    createdAt: true,
    updatedAt: true,
} satisfies Prisma.UserSelect;

type MeRecord = Prisma.UserGetPayload<{
    select: typeof meSelect;
}>;

function toMeDto(user: MeRecord) {
    return {
        ...user,
        onboarded: user.college !== null,
    };
}

export async function findUserProfile(
    db: Prisma.TransactionClient,
    userId: string
) {
    const user = await db.user.findUnique({
        where: {
            id: userId,
        },

        select: meSelect,
    });

    return user ? toMeDto(user) : null;
}

export async function lockUser(
    tx: Prisma.TransactionClient,
    userId: string
): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id
        FROM users
        WHERE id = ${userId}::uuid
        FOR UPDATE
    `;

    return rows.length === 1;
}

export async function updateUserProfile(
    tx: Prisma.TransactionClient,
    userId: string,
    input: UpdateProfileInput,
    collegeId: string | undefined
) {
    const data: Prisma.UserUncheckedUpdateInput = {
        updatedAt: new Date(),
    };

    if (collegeId !== undefined) {
        data.collegeId = collegeId;
    }

    if (input.phone !== undefined) {
        data.phone = input.phone;
    }

    if (input.bio !== undefined) {
        data.bio = input.bio;
    }

    if (input.department !== undefined) {
        data.department = input.department;
    }

    if (input.graduationYear !== undefined) {
        data.graduationYear = input.graduationYear;
    }

    const user = await tx.user.update({
        where: {
            id: userId,
        },

        data,

        select: meSelect,
    });

    return toMeDto(user);
}