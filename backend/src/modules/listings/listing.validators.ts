import { z } from "zod";

import { paginationShape } from "../../utils/pagination.js";

// ====================
// Shared field schemas
// ====================

export const listingConditionSchema = z.enum([
    "LIKE_NEW",
    "GOOD",
    "FAIR",
    "POOR",
]);

export const listingStatusSchema = z.enum([
    "PUBLISHED",
    "PAUSED",
    "ARCHIVED",
]);

export const listingSortSchema = z.enum([
    "newest",
    "price_asc",
    "price_desc",
]);

export const moneySchema = z.string().regex(
    /^[0-9]{1,8}\.[0-9]{2}$/,
    "Price must be a decimal string between 0.00 and 99999999.99",
);

export const categorySlugSchema = z
    .string()
    .max(60)
    .regex(
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        "Invalid category slug",
    );

export const dateOnlySchema = z.iso.date().refine(
    (value) => {
        const timestamp = Date.parse(`${value}T00:00:00.000Z`);

        return (
            !value.startsWith("0000") &&
            Number.isFinite(timestamp) &&
            new Date(timestamp).toISOString().slice(0, 10) === value
        );
    },
    "Invalid calendar date",
);

// ====================
// Listing fields
// ====================

const listingFieldsSchema = z.strictObject({
    title: z.string().trim().min(1).max(120),

    description: z.string().trim().min(1).max(2000),

    categorySlug: categorySlugSchema,

    condition: listingConditionSchema,

    dailyPrice: moneySchema,

    preferredPickupLocation: z.string().trim().min(1).max(250),

    usageInstructions: z
        .string()
        .trim()
        .max(1000)
        .nullable()
        .optional(),

    maxRentalDays: z.number().int().min(1).max(30),
});

// ====================
// Create listing
// ====================

export const createListingSchema = listingFieldsSchema.extend({
    maxRentalDays: listingFieldsSchema.shape.maxRentalDays.default(30),
});

// ====================
// Update listing
// ====================

export const updateListingSchema = listingFieldsSchema
    .partial()
    .extend({
        useProfileCollege: z.literal(true).optional(),
    })
    .refine(
        (data) => Object.values(data).some(
            (value) => value !== undefined,
        ),
        "At least one listing field must be provided",
    );

// ====================
// Listing path parameters
// ====================

export const listingParamsSchema = z.strictObject({
    listingId: z.uuid(),
});

// ====================
// Listing status update
// ====================

export const updateListingStatusSchema = z.strictObject({
    status: listingStatusSchema,
});

// ====================
// Marketplace discovery
// ====================

const MILLISECONDS_PER_DAY = 86_400_000;

function inclusiveDays(
    startDate: string,
    endDate: string,
): number {
    const start = Date.parse(`${startDate}T00:00:00.000Z`);
    const end = Date.parse(`${endDate}T00:00:00.000Z`);

    return (end - start) / MILLISECONDS_PER_DAY + 1;
}

function toPaise(value: string): bigint {
    return BigInt(value.replace(".", ""));
}

export const browseListingsQuerySchema = z
    .strictObject({
        q: z.string()
            .trim()
            .min(1)
            .max(100)
            .refine(value => !value.includes("\0"))
            .optional(),

        category: categorySlugSchema.optional(),

        collegeId: z.uuid().optional(),

        minPrice: moneySchema.optional(),
        maxPrice: moneySchema.optional(),

        startDate: dateOnlySchema.optional(),
        endDate: dateOnlySchema.optional(),

        sort: listingSortSchema.default("newest"),

        ...paginationShape,
    })
    .refine(
        (data) =>
            (data.startDate === undefined) ===
            (data.endDate === undefined),
        {
            path: ["endDate"],
            message: "Both startDate and endDate must be provided",
        },
    )
    .refine(
        (data) => {
            if (!data.startDate || !data.endDate) {
                return true;
            }

            const duration = inclusiveDays(
                data.startDate,
                data.endDate,
            );

            return duration >= 1 && duration <= 30;
        },
        {
            path: ["endDate"],
            message: "Date range must contain 1 to 30 inclusive days",
        },
    )
    .refine(
        (data) => {
            if (
                data.minPrice === undefined ||
                data.maxPrice === undefined
            ) {
                return true;
            }

            // Keep refinements safe if an earlier validation failed.
            if (
                !moneySchema.safeParse(data.minPrice).success ||
                !moneySchema.safeParse(data.maxPrice).success
            ) {
                return true;
            }

            return toPaise(data.minPrice) <= toPaise(data.maxPrice);
        },
        {
            path: ["maxPrice"],
            message: "maxPrice must be greater than or equal to minPrice",
        },
    );



// ====================
// Owner's listing queries
// ====================

export const myListingsQuerySchema = z.strictObject({
    status: listingStatusSchema.optional(),

    ...paginationShape,
});

export const availabilityQuerySchema = z.strictObject({
    startDate: dateOnlySchema,
    endDate: dateOnlySchema,
}).refine(
    ({ startDate, endDate }) => {
        const days = inclusiveDays(startDate, endDate);

        return days >= 1 && days <= 90;
    },
    {
        path: ["endDate"],
        message: "Date range must contain 1 to 90 inclusive days",
    }
);