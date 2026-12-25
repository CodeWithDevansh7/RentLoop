import { z } from "zod";

const positiveIntegerQuery = (maximum: number) =>
    z.string()
        .regex(/^[1-9][0-9]*$/)
        .transform(Number)
        .pipe(
            z.number()
                .int()
                .min(1)
                .max(maximum)
        );

export const collegeSearchSchema = z.strictObject({
    q: z.string()
        .trim()
        .min(1)
        .max(100)
        .optional(),

    page: positiveIntegerQuery(1000)
        .default(1),

    limit: positiveIntegerQuery(50)
        .default(20),
});

export type CollegeSearchInput = z.infer<
    typeof collegeSearchSchema
>;