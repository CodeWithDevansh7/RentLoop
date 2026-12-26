import { z } from "zod";

import {
    LISTING_IMAGE_LIMITS,
} from "./listing.media.constants.js";

const existingImageSchema = z.strictObject({
    imageId: z.uuid().transform(
        (value) => value.toLowerCase(),
    ),
});

const newImageSchema = z.strictObject({
    uploadIndex: z.number()
        .int()
        .min(0)
        .max(LISTING_IMAGE_LIMITS.MAX_IMAGES - 1),
});

const galleryOrderItemSchema = z.union([
    existingImageSchema,
    newImageSchema,
]);

export const galleryReplacementSchema = z
    .strictObject({
        order: z.array(galleryOrderItemSchema)
            .min(LISTING_IMAGE_LIMITS.MIN_IMAGES)
            .max(LISTING_IMAGE_LIMITS.MAX_IMAGES),
    })
    .refine(
        ({ order }) => {
            const existingIds = order
                .filter((item) => "imageId" in item)
                .map((item) => item.imageId);

            return new Set(existingIds).size === existingIds.length;
        },
        {
            path: ["order"],
            message: "Existing image IDs must not be duplicated",
        },
    )
    .refine(
        ({ order }) => {
            const indexes = order
                .filter((item) => "uploadIndex" in item)
                .map((item) => item.uploadIndex);

            return new Set(indexes).size === indexes.length;
        },
        {
            path: ["order"],
            message: "Each new image must be referenced exactly once",
        },
    );

export function galleryReplacementSchemaFor(
    uploadCount: number,
) {
    return galleryReplacementSchema.refine(
        ({ order }) => {
            const indexes = order
                .filter((item) => "uploadIndex" in item)
                .map((item) => item.uploadIndex);

            return (
                indexes.length === uploadCount &&
                indexes.every(
                    (index) => index >= 0 && index < uploadCount,
                )
            );
        },
        {
            path: ["order"],
            message:
                "Every uploaded image must be referenced exactly once using a valid upload index",
        },
    );
}

export type GalleryOrderItem = z.infer<
    typeof galleryOrderItemSchema
>;

export type GalleryReplacementInput = z.infer<
    typeof galleryReplacementSchema
>;