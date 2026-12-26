import { describe, expect, it, beforeEach, afterEach } from "vitest";

import sharp from "sharp";

import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    normalizeListingImage,
} from "../../../src/modules/listings/listing.image-validator.js";

let directory: string;

beforeEach(async () => {
    directory = await mkdtemp(
        join(tmpdir(), "rentloop-image-test-"),
    );
});

afterEach(async () => {
    await rm(directory, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
    });
});

async function createInput(
    buffer: Buffer,
    mimetype: string,
) {
    const path = join(directory, randomUUID());

    await writeFile(path, buffer);

    return {
        path,
        size: buffer.length,
        mimetype,
    };
}

function sampleImage(width = 32, height = 32) {
    return sharp({
        create: {
            width,
            height,
            channels: 3,
            background: "#ffffff",
        },
    });
}

describe("Listing image validation", () => {
    it.each([
        ["jpeg", "image/jpeg"],
        ["png", "image/png"],
        ["webp", "image/webp"],
    ] as const)(
        "accepts valid %s images",
        async (format, mimeType) => {
            const buffer = await sampleImage()
                .toFormat(format)
                .toBuffer();

            const file = await createInput(buffer, mimeType);

            const result = await normalizeListingImage(
                file,
                directory,
            );

            const metadata = await sharp(
                await readFile(result.path),
            ).metadata();

            expect(metadata.format).toBe("webp");
            expect(result.width).toBe(32);
            expect(result.height).toBe(32);
        },
    );

    it("rejects a spoofed MIME type", async () => {
        const buffer = await sampleImage()
            .png()
            .toBuffer();

        const file = await createInput(
            buffer,
            "image/jpeg",
        );

        await expect(
            normalizeListingImage(file, directory),
        ).rejects.toMatchObject({
            statusCode: 415,
            code: "UNSUPPORTED_MEDIA_TYPE",
        });
    });

    it("rejects text disguised as an image", async () => {
        const file = await createInput(
            Buffer.from("This is not an image"),
            "image/jpeg",
        );

        await expect(
            normalizeListingImage(file, directory),
        ).rejects.toMatchObject({
            statusCode: 415,
        });
    });

    it("rejects corrupted JPEG content", async () => {
        const file = await createInput(
            Buffer.from([
                0xff, 0xd8, 0xff,
                0x00, 0x01,
            ]),
            "image/jpeg",
        );

        await expect(
            normalizeListingImage(file, directory),
        ).rejects.toMatchObject({
            statusCode: 400,
        });
    });

    it("rejects oversized files", async () => {
        const file = await createInput(
            Buffer.alloc(5 * 1024 * 1024 + 1),
            "image/png",
        );

        await expect(
            normalizeListingImage(file, directory),
        ).rejects.toMatchObject({
            statusCode: 413,
            code: "PAYLOAD_TOO_LARGE",
        });
    });

    it("rejects excessive image dimensions", async () => {
        const buffer = await sampleImage(4097, 32)
            .png()
            .toBuffer();

        const file = await createInput(
            buffer,
            "image/png",
        );

        await expect(
            normalizeListingImage(file, directory),
        ).rejects.toMatchObject({
            statusCode: 400,
        });
    });

    it("resizes large valid images proportionally", async () => {
        const buffer = await sampleImage(3000, 1500)
            .jpeg()
            .toBuffer();

        const file = await createInput(
            buffer,
            "image/jpeg",
        );

        const result = await normalizeListingImage(
            file,
            directory,
        );

        expect(result.width).toBe(2048);
        expect(result.height).toBe(1024);
    });

    it("does not enlarge small images", async () => {
        const buffer = await sampleImage(64, 32)
            .png()
            .toBuffer();

        const file = await createInput(
            buffer,
            "image/png",
        );

        const result = await normalizeListingImage(
            file,
            directory,
        );

        expect(result.width).toBe(64);
        expect(result.height).toBe(32);
    });

    it("removes embedded EXIF metadata", async () => {
        const buffer = await sampleImage()
            .withMetadata({ orientation: 1 })
            .jpeg()
            .toBuffer();

        expect(
            (await sharp(buffer).metadata()).exif,
        ).toBeDefined();

        const file = await createInput(
            buffer,
            "image/jpeg",
        );

        const result = await normalizeListingImage(
            file,
            directory,
        );

        const metadata = await sharp(
            await readFile(result.path),
        ).metadata();

        expect(metadata.exif).toBeUndefined();
    });

    it("rejects PNG animation control chunks", async () => {
        const original = await sampleImage()
            .png()
            .toBuffer();

        // Synthetic animation chunk for testing the
        // explicit animation-detection guard.
        const animationChunk = Buffer.alloc(20);

        animationChunk.writeUInt32BE(8, 0);
        animationChunk.write("acTL", 4);
        animationChunk.writeUInt32BE(2, 8);

        const buffer = Buffer.concat([
            original.subarray(0, 33),
            animationChunk,
            original.subarray(33),
        ]);

        const file = await createInput(
            buffer,
            "image/png",
        );

        await expect(
            normalizeListingImage(file, directory),
        ).rejects.toMatchObject({
            statusCode: 415,
        });
    });
});