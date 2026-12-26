import { describe, expect, it } from "vitest";

import { Prisma } from "../../../src/generated/prisma/client.js";

import {
    toListingSummaryDto,
    toListingDetailDto,
} from "../../../src/modules/listings/listing.mapper.js";

import type {
    ListingDetailRow,
} from "../../../src/modules/listings/listing.projections.js";

const listing: ListingDetailRow = {
    id: "listing-1",
    title: "Scientific Calculator",
    description: "Functional calculator with protective case",

    condition: "GOOD",
    dailyPrice: new Prisma.Decimal("35.50"),
    maxRentalDays: 7,

    status: "PUBLISHED",

    preferredPickupLocation: "College Library",
    usageInstructions: "Keep in protective case",

    createdAt: new Date("2026-12-26T05:00:00.000Z"),
    updatedAt: new Date("2026-12-26T06:00:00.000Z"),

    owner: {
        id: "user-1",
        name: "Test User",
        avatarUrl: null,
    },

    category: {
        id: 2,
        slug: "calculators-instruments",
        name: "Calculators & Academic Instruments",
    },

    college: {
        id: "college-1",
        name: "Delhi Technological University",
    },

    images: [
        {
            id: "image-1",
            imageUrl: "https://example.com/image1.jpg",
            position: 1,
        },
        {
            id: "image-2",
            imageUrl: "https://example.com/image2.jpg",
            position: 2,
        },
    ],
};

const emptyRating = {
    average: null,
    count: 0,
};

describe("toListingSummaryDto", () => {
    it("serializes Decimal prices correctly", () => {
        const result = toListingSummaryDto(
            listing,
            emptyRating,
        );

        expect(result.dailyPrice).toBe("35.50");
        expect(result.currency).toBe("INR");
    });

    it("serializes zero prices correctly", () => {
        const result = toListingSummaryDto(
            {
                ...listing,
                dailyPrice: new Prisma.Decimal("0"),
            },
            emptyRating,
        );

        expect(result.dailyPrice).toBe("0.00");
    });

    it("uses the image at position 1 as cover", () => {
        const result = toListingSummaryDto(
            {
                ...listing,
                images: [...listing.images].reverse(),
            },
            emptyRating,
        );

        expect(result.coverImage.id).toBe("image-1");
        expect(result.coverImage.position).toBe(1);
    });

    it("serializes dates as ISO strings", () => {
        const result = toListingSummaryDto(
            listing,
            emptyRating,
        );

        expect(result.createdAt).toBe(
            "2026-12-26T05:00:00.000Z",
        );
    });

    it("does not expose detailed listing fields", () => {
        const result = toListingSummaryDto(
            listing,
            emptyRating,
        );

        expect(result).not.toHaveProperty("description");
        expect(result).not.toHaveProperty("images");
        expect(result).not.toHaveProperty("updatedAt");
        expect(result).not.toHaveProperty(
            "preferredPickupLocation",
        );
    });

    it("does not expose private owner information", () => {
        const listingWithPrivateFields = {
            ...listing,

            owner: {
                ...listing.owner,
                email: "private@example.com",
                phone: "+911234567890",
                googleSub: "private-google-subject",
            },
        };

        const result = toListingSummaryDto(
            listingWithPrivateFields,
            emptyRating,
        );

        expect(result.owner).toEqual({
            id: "user-1",
            name: "Test User",
            avatarUrl: null,
        });
    });

    it("throws when cover image is missing", () => {
        expect(() =>
            toListingSummaryDto(
                {
                    ...listing,
                    images: [],
                },
                emptyRating,
            ),
        ).toThrow("Listing cover image is missing");
    });

    it("throws for invalid persisted status", () => {
        expect(() =>
            toListingSummaryDto(
                {
                    ...listing,
                    status: "DELETED",
                },
                emptyRating,
            ),
        ).toThrow("Invalid persisted listing state");
    });
});

describe("toListingDetailDto", () => {
    it("returns the complete listing detail", () => {
        const result = toListingDetailDto(
            listing,
            emptyRating,
        );

        expect(result.description).toBe(listing.description);

        expect(result.preferredPickupLocation).toBe(
            listing.preferredPickupLocation,
        );

        expect(result.images).toHaveLength(2);
        expect(result.updatedAt).toBe(
            "2026-12-26T06:00:00.000Z",
        );
    });

    it("returns images in ascending position order", () => {
        const result = toListingDetailDto(
            {
                ...listing,
                images: [...listing.images].reverse(),
            },
            emptyRating,
        );

        expect(
            result.images.map((image) => image.position),
        ).toEqual([1, 2]);
    });

    it("does not expose Cloudinary public IDs", () => {
        const listingWithPrivateImages = {
            ...listing,

            images: listing.images.map((image) => ({
                ...image,
                cloudinaryPublicId: "private-public-id",
            })),
        };

        const result = toListingDetailDto(
            listingWithPrivateImages,
            emptyRating,
        );

        for (const image of result.images) {
            expect(image).not.toHaveProperty(
                "cloudinaryPublicId",
            );
        }

        expect(result.coverImage).not.toHaveProperty(
            "cloudinaryPublicId",
        );
    });

    it("preserves nullable usage instructions", () => {
        const result = toListingDetailDto(
            {
                ...listing,
                usageInstructions: null,
            },
            emptyRating,
        );

        expect(result.usageInstructions).toBeNull();
    });

    it("returns rating information", () => {
        const result = toListingDetailDto(
            listing,
            {
                average: 4.7,
                count: 10,
            },
        );

        expect(result.rating).toEqual({
            average: 4.7,
            count: 10,
        });
    });

    it("rejects non-contiguous gallery positions", () => {
        expect(() =>
            toListingDetailDto(
                {
                    ...listing,
                    images: [
                        {
                            id: "image-1",
                            imageUrl: "https://example.com/1.jpg",
                            position: 1,
                        },
                        {
                            id: "image-2",
                            imageUrl: "https://example.com/2.jpg",
                            position: 3,
                        },
                    ],
                },
                emptyRating,
            ),
        ).toThrow("Invalid persisted listing gallery");
    });
});