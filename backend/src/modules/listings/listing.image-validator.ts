import sharp from "sharp";

import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { AppError } from "../../utils/app-error.js";

import {
    LISTING_IMAGE_LIMITS as LIMITS,
} from "./listing.media.constants.js";

type ImageFormat = "jpeg" | "png" | "webp";

const MIME_TYPES: Record<ImageFormat, string> = {
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
};

const PNG_SIGNATURE = Buffer.from([
    0x89, 0x50, 0x4e, 0x47,
    0x0d, 0x0a, 0x1a, 0x0a,
]);

export interface NormalizedListingImage {
    path: string;
    width: number;
    height: number;
    size: number;
}

function invalidImage(): AppError {
    return new AppError(
        400,
        "VALIDATION_ERROR",
        "Invalid or corrupted image",
    );
}

function animatedImage(): AppError {
    return new AppError(
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "Animated images are not supported",
    );
}

function detectFormat(buffer: Buffer): ImageFormat {
    if (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
    ) {
        return "jpeg";
    }

    if (
        buffer.length >= 8 &&
        buffer.subarray(0, 8).equals(PNG_SIGNATURE)
    ) {
        return "png";
    }

    if (
        buffer.length >= 12 &&
        buffer.toString("ascii", 0, 4) === "RIFF" &&
        buffer.toString("ascii", 8, 12) === "WEBP"
    ) {
        return "webp";
    }

    throw new AppError(
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "Unsupported image format",
    );
}

function validateStaticPng(buffer: Buffer): void {
    let offset = 8;

    while (offset + 12 <= buffer.length) {
        const length = buffer.readUInt32BE(offset);

        const type = buffer.toString(
            "ascii",
            offset + 4,
            offset + 8,
        );

        const nextOffset = offset + 12 + length;

        if (nextOffset > buffer.length) {
            throw invalidImage();
        }

        if (
            type === "acTL" ||
            type === "fcTL" ||
            type === "fdAT"
        ) {
            throw animatedImage();
        }

        if (type === "IEND") {
            if (
                length !== 0 ||
                nextOffset !== buffer.length
            ) {
                throw invalidImage();
            }

            return;
        }

        offset = nextOffset;
    }

    throw invalidImage();
}

function validateStaticWebp(buffer: Buffer): void {
    if (
        buffer.length < 12 ||
        buffer.readUInt32LE(4) + 8 !== buffer.length
    ) {
        throw invalidImage();
    }

    let offset = 12;

    while (offset + 8 <= buffer.length) {
        const type = buffer.toString(
            "ascii",
            offset,
            offset + 4,
        );

        const length = buffer.readUInt32LE(offset + 4);
        const dataOffset = offset + 8;

        const nextOffset =
            dataOffset + length + (length % 2);

        if (nextOffset > buffer.length) {
            throw invalidImage();
        }

        if (type === "ANIM" || type === "ANMF") {
            throw animatedImage();
        }

        if (
            type === "VP8X" &&
            length >= 1 &&
            ((buffer[dataOffset] ?? 0) & 0x02) !== 0
        ) {
            throw animatedImage();
        }

        offset = nextOffset;
    }

    if (offset !== buffer.length) {
        throw invalidImage();
    }
}

export async function normalizeListingImage(
    file: Pick<
        Express.Multer.File,
        "path" | "size" | "mimetype"
    >,
    directory: string,
): Promise<NormalizedListingImage> {
    if (file.size > LIMITS.MAX_FILE_SIZE) {
        throw new AppError(
            413,
            "PAYLOAD_TOO_LARGE",
            "Image exceeds the 5 MiB size limit",
        );
    }

    const buffer = await readFile(file.path);

    if (buffer.length === 0) {
        throw invalidImage();
    }

    if (buffer.length > LIMITS.MAX_FILE_SIZE) {
        throw new AppError(
            413,
            "PAYLOAD_TOO_LARGE",
            "Image exceeds the 5 MiB size limit",
        );
    }

    const format = detectFormat(buffer);

    if (file.mimetype !== MIME_TYPES[format]) {
        throw new AppError(
            415,
            "UNSUPPORTED_MEDIA_TYPE",
            "Image content does not match its MIME type",
        );
    }

    if (format === "png") {
        validateStaticPng(buffer);
    }

    if (format === "webp") {
        validateStaticWebp(buffer);
    }

    const image = sharp(buffer, {
        failOn: "warning",
        limitInputPixels: LIMITS.MAX_PIXELS,
        animated: false,
    });

    const metadata = await image.metadata().catch(() => {
        throw invalidImage();
    });

    if (metadata.format !== format) {
        throw invalidImage();
    }

    if ((metadata.pages ?? 1) > 1) {
        throw animatedImage();
    }

    if (
        !metadata.width ||
        !metadata.height ||
        metadata.width > LIMITS.MAX_WIDTH ||
        metadata.height > LIMITS.MAX_HEIGHT ||
        metadata.width * metadata.height > LIMITS.MAX_PIXELS
    ) {
        throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Image dimensions exceed the allowed limit",
        );
    }

    const normalized = await image
        .rotate()
        .resize({
            width: 2048,
            height: 2048,
            fit: "inside",
            withoutEnlargement: true,
        })
        .webp({ quality: 82 })
        .timeout({ seconds: 10 })
        .toBuffer({ resolveWithObject: true })
        .catch(() => {
            throw invalidImage();
        });

    const outputPath = join(
        directory,
        `${randomUUID()}.webp`,
    );

    await writeFile(
        outputPath,
        normalized.data,
        { flag: "wx" },
    );

    return {
        path: outputPath,
        width: normalized.info.width,
        height: normalized.info.height,
        size: normalized.info.size,
    };
}

export async function normalizeListingImages(
    files: readonly Express.Multer.File[],
    directory: string,
): Promise<NormalizedListingImage[]> {
    const images: NormalizedListingImage[] = [];

    // Sequential processing bounds peak decoding memory.
    for (const file of files) {
        images.push(
            await normalizeListingImage(file, directory),
        );
    }

    return images;
}