import { z } from "zod";

import { paginationShape } from "../../utils/pagination.js";

export const collegeSearchSchema = z.strictObject({
    q: z.string()
        .trim()
        .min(1)
        .max(100)
        .optional(),

    ...paginationShape,
});

export type CollegeSearchInput = z.infer<
    typeof collegeSearchSchema
>;