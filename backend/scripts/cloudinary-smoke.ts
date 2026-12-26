import sharp from "sharp";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    uploadListingImages,
    cleanupListingImages,
} from "../src/modules/listings/listing.image-storage.js";

async function main() {
    const directory = await mkdtemp(
        join(tmpdir(), "rentloop-cloudinary-smoke-"),
    );

    const uploadedIds: string[] = [];

    try {
        const path = join(directory, "smoke.webp");

        const info = await sharp({
            create: {
                width: 64,
                height: 64,
                channels: 3,
                background: "#16a34a",
            },
        })
            .webp()
            .toFile(path);

        const images = await uploadListingImages([
            {
                path,
                width: info.width,
                height: info.height,
                size: info.size,
            },
        ]);

        uploadedIds.push(
            ...images.map(
                (image) => image.cloudinaryPublicId,
            ),
        );

        console.log("Cloudinary upload successful");
        console.log(images[0]?.imageUrl);

    } finally {
        await cleanupListingImages(uploadedIds);

        await rm(directory, {
            recursive: true,
            force: true,
        });

        console.log("Smoke-test cleanup attempted");
    }
}

main().catch(() => {
    console.error("Cloudinary smoke test failed");
    process.exitCode = 1;
});