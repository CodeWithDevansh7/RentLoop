import { z } from "zod";

const positiveIntegerQuery = (maximum: number) =>
    z.string()
        .regex(/^[1-9][0-9]*$/)
        .transform(Number)
        .pipe(
            z.number()
                .int()
                .min(1)
                .max(maximum),
        );

export const paginationShape = {
    page: positiveIntegerQuery(1000).default(1),
    limit: positiveIntegerQuery(50).default(20),
};

export interface PaginationInput {
    page: number;
    limit: number;
}

export interface PaginationMeta extends PaginationInput {
    hasNext: boolean;
}

export function getPaginationArgs({
    page,
    limit,
}: PaginationInput) {
    return {
        skip: (page - 1) * limit,
        take: limit + 1,
    };
}

export function getPageResult<T>(
    rows: readonly T[],
    { page, limit }: PaginationInput,
) {
    return {
        data: rows.slice(0, limit),
        meta: {
            page,
            limit,
            hasNext: rows.length > limit,
        },
    };
}