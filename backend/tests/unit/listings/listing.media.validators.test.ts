import { describe, expect, it } from "vitest";

import {
    galleryReplacementSchemaFor,
} from "../../../src/modules/listings/listing.media.validators.js";

const imageA = "550e8400-e29b-41d4-a716-446655440001";
const imageB = "550e8400-e29b-41d4-a716-446655440002";

describe("Gallery replacement validation", () => {
    it("accepts a retained-only gallery", () => {
        const result = galleryReplacementSchemaFor(0)
            .safeParse({
                order: [
                    { imageId: imageA },
                    { imageId: imageB },
                ],
            });

        expect(result.success).toBe(true);
    });

    it("accepts retained and newly uploaded images", () => {
        const result = galleryReplacementSchemaFor(1)
            .safeParse({
                order: [
                    { imageId: imageB },
                    { uploadIndex: 0 },
                    { imageId: imageA },
                ],
            });

        expect(result.success).toBe(true);
    });

    it("accepts an entirely new gallery", () => {
        const result = galleryReplacementSchemaFor(2)
            .safeParse({
                order: [
                    { uploadIndex: 1 },
                    { uploadIndex: 0 },
                ],
            });

        expect(result.success).toBe(true);
    });

    it("rejects an empty gallery", () => {
        expect(
            galleryReplacementSchemaFor(0)
                .safeParse({ order: [] }).success,
        ).toBe(false);
    });

    it("rejects more than five images", () => {
        expect(
            galleryReplacementSchemaFor(6)
                .safeParse({
                    order: Array.from(
                        { length: 6 },
                        (_, index) => ({
                            uploadIndex: index,
                        }),
                    ),
                }).success,
        ).toBe(false);
    });

    it("rejects duplicate image IDs", () => {
        expect(
            galleryReplacementSchemaFor(0)
                .safeParse({
                    order: [
                        { imageId: imageA },
                        { imageId: imageA },
                    ],
                }).success,
        ).toBe(false);
    });

    it("rejects duplicate UUIDs with different casing", () => {
        expect(
            galleryReplacementSchemaFor(0)
                .safeParse({
                    order: [
                        { imageId: imageA },
                        { imageId: imageA.toUpperCase() },
                    ],
                }).success,
        ).toBe(false);
    });

    it("rejects duplicate upload indexes", () => {
        expect(
            galleryReplacementSchemaFor(2)
                .safeParse({
                    order: [
                        { uploadIndex: 0 },
                        { uploadIndex: 0 },
                    ],
                }).success,
        ).toBe(false);
    });

    it("rejects an unreferenced uploaded image", () => {
        expect(
            galleryReplacementSchemaFor(2)
                .safeParse({
                    order: [
                        { uploadIndex: 0 },
                    ],
                }).success,
        ).toBe(false);
    });

    it("rejects out-of-range upload indexes", () => {
        expect(
            galleryReplacementSchemaFor(1)
                .safeParse({
                    order: [
                        { uploadIndex: 1 },
                    ],
                }).success,
        ).toBe(false);
    });

    it("rejects arbitrary image URLs", () => {
        expect(
            galleryReplacementSchemaFor(0)
                .safeParse({
                    order: [
                        { url: "https://example.com/image.jpg" },
                    ],
                }).success,
        ).toBe(false);
    });

    it("rejects ambiguous order items", () => {
        expect(
            galleryReplacementSchemaFor(1)
                .safeParse({
                    order: [
                        {
                            imageId: imageA,
                            uploadIndex: 0,
                        },
                    ],
                }).success,
        ).toBe(false);
    });
});