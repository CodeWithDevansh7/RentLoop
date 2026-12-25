import { z } from "zod";

export const updateProfileSchema = z.strictObject({
    collegeId: z.uuid().optional(),

    collegeName: z.string()
        .trim()
        .min(1)
        .max(160)
        .optional(),

    phone: z.string()
        .trim()
        .regex(/^\+[1-9][0-9]{6,14}$/)
        .nullable()
        .optional(),

    bio: z.string()
        .trim()
        .max(500)
        .nullable()
        .optional(),

    department: z.string()
        .trim()
        .max(100)
        .nullable()
        .optional(),

    graduationYear: z.number()
        .int()
        .min(1900)
        .max(2200)
        .nullable()
        .optional(),
})
.refine(
    data => Object.keys(data).length > 0,
    {
        message: "At least one profile field is required",
    }
)
.refine(
    data =>
        !(
            data.collegeId !== undefined &&
            data.collegeName !== undefined
        ),

    {
        message: "Provide collegeId or collegeName, not both",
        path: ["collegeId"],
    }
);

export type UpdateProfileInput = z.infer<
    typeof updateProfileSchema
>;