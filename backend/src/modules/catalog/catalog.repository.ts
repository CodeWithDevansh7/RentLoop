import  prisma  from "../../db/prisma.js";

import type {
    Prisma,
} from "../../generated/prisma/client.js";

export interface CollegeRecord {
    id: string;
    name: string;
}

export async function findCollegeById(
    db: Prisma.TransactionClient,
    collegeId: string
) {
    return db.college.findUnique({
        where: {
            id: collegeId,
        },

        select: {
            id: true,
            name: true,
        },
    });
}

export async function upsertCollegeByName(
    tx: Prisma.TransactionClient,
    name: string
): Promise<CollegeRecord> {
    const rows = await tx.$queryRaw<CollegeRecord[]>`
        INSERT INTO colleges (name)
        VALUES (${name})

        ON CONFLICT ((lower(btrim(name))))
        DO UPDATE SET name = colleges.name

        RETURNING id, name
    `;

    const college = rows[0];

    if (!college) {
        throw new Error("College upsert failed");
    }

    return college;
}

export async function searchColleges(
    input: {
        q?: string | undefined;
        page: number;
        limit: number;
    }
) {
    // Escape literal LIKE wildcard characters.
    const escapedQuery = (input.q ?? "")
        .replace(/[!%_]/g, character => `!${character}`);

    const pattern = `%${escapedQuery}%`;

    const offset =
        (input.page - 1) * input.limit;

    return prisma.$queryRaw<CollegeRecord[]>`
        SELECT id, name
        FROM colleges

        WHERE lower(btrim(name))
            LIKE lower(${pattern}) ESCAPE '!'

        ORDER BY lower(btrim(name)) ASC, id ASC

        LIMIT ${input.limit + 1}
        OFFSET ${offset}
    `;
}

export async function findCategories() {
    return prisma.category.findMany({
        select: {
            id: true,
            slug: true,
            name: true,
        },

        orderBy: {
            id: "asc",
        },
    });
}