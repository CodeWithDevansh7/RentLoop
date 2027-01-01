import { z } from "zod";

import {
    paginationShape,
} from "../../utils/pagination.js";

export const createReviewSchema = z.strictObject({
    rating: z.number()
        .int()
        .min(1)
        .max(5),

    comment: z.string()
        .trim()
        .max(1000)
        .refine(value => !value.includes("\0"))
        .nullish()
        .transform(value => value || null),
});

export type CreateReviewInput =
    z.infer<typeof createReviewSchema>;

export const listingReviewsQuerySchema = z.strictObject({
    ...paginationShape,
});

export type ListingReviewsQuery =
    z.infer<typeof listingReviewsQuerySchema>;