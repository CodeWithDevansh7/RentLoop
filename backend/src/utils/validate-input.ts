import type { z } from "zod";
import { AppError } from "./app-error.js";

export function validateInput<T>(
    schema: z.ZodType<T>,
    input: unknown,
    location: "body" | "query" | "params"
): T {
    const result = schema.safeParse(input);

    if (!result.success) {
        throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request validation failed",

            result.error.issues.map(issue => ({
                field: [
                    location,
                    ...issue.path.map(String),
                ].join("."),

                message:
                    issue.code === "unrecognized_keys"
                        ? "Unexpected fields are not allowed"
                        : issue.message,
            }))
        );
    }

    return result.data;
}