import {
    describe,
    expect,
    it,
    vi,
} from "vitest";

import {
    uploadListingImages,
    cleanupListingImages,
} from "../../../src/modules/listings/listing.image-storage.js";

import type {
    ListingImageStorage,
} from "../../../src/modules/listings/listing.image-storage.js";

const images = [
    {
        path: "image1.webp",
        width: 32,
        height: 32,
        size: 100,
    },
    {
        path: "image2.webp",
        width: 32,
        height: 32,
        size: 100,
    },
];

function createMockStorage() {
    return {
        upload: vi.fn(
            async (_path: string, publicId: string) => ({
                cloudinaryPublicId: publicId,
                imageUrl:
                    `https://example.com/${publicId}.webp`,
            }),
        ),

        destroy: vi.fn(
            async (_publicId: string): Promise<void> => {},
        ),
    } satisfies ListingImageStorage;
}

describe("Listing image storage", () => {
    it("uploads images in their original order", async () => {
        const storage = createMockStorage();

        const result = await uploadListingImages(
            images,
            storage,
        );

        expect(result).toHaveLength(2);

        expect(
            storage.upload.mock.calls.map(([path]) => path),
        ).toEqual([
            "image1.webp",
            "image2.webp",
        ]);

        expect(storage.destroy).not.toHaveBeenCalled();
    });

    it("generates distinct server-controlled public IDs", async () => {
        const storage = createMockStorage();

        const result = await uploadListingImages(
            images,
            storage,
        );

        const ids = result.map(
            (image) => image.cloudinaryPublicId,
        );

        expect(new Set(ids).size).toBe(2);

        for (const id of ids) {
            expect(id).toMatch(
                /^rentloop\/listings\/[a-f0-9-]{36}$/,
            );
        }
    });

    it("cleans up every attempted upload on failure", async () => {
        const storage = createMockStorage();

        storage.upload
            .mockResolvedValueOnce({
                cloudinaryPublicId: "first-upload",
                imageUrl: "https://example.com/image1.webp",
            })
            .mockRejectedValueOnce(
                new Error("Provider failure"),
            );

        await expect(
            uploadListingImages(images, storage),
        ).rejects.toMatchObject({
            statusCode: 502,
            code: "EXTERNAL_SERVICE_ERROR",
        });

        const attemptedIds =
            storage.upload.mock.calls.map(
                ([, publicId]) => publicId,
            );

        const deletedIds =
            storage.destroy.mock.calls.map(
                ([publicId]) => publicId,
            );

        expect(deletedIds).toEqual(attemptedIds);
    });

    it("does not attempt uploads for an empty gallery plan", async () => {
        const storage = createMockStorage();

        expect(
            await uploadListingImages([], storage),
        ).toEqual([]);

        expect(storage.upload).not.toHaveBeenCalled();
    });

    it("continues cleanup if one deletion fails", async () => {
        const storage = createMockStorage();

        storage.destroy.mockRejectedValueOnce(
            new Error("Deletion failed"),
        );

        const warning = vi.spyOn(console, "warn")
            .mockImplementation(() => {});

        try {
            await cleanupListingImages(
                ["image-1", "image-2"],
                storage,
            );

            expect(storage.destroy).toHaveBeenCalledTimes(2);
            expect(warning).toHaveBeenCalledTimes(1);

        } finally {
            warning.mockRestore();
        }
    });

    it("does not delete the same public ID twice", async () => {
        const storage = createMockStorage();

        await cleanupListingImages(
            ["image-1", "image-1"],
            storage,
        );

        expect(storage.destroy).toHaveBeenCalledTimes(1);
    });
});