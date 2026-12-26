import sharp from "sharp";
import { randomUUID } from "node:crypto";

import { env } from "../src/config/env.js";
import { getCloudinaryClient } from "../src/config/cloudinary.js";

async function main() {
    const cloudinary = getCloudinaryClient();

    const cloudName = env.CLOUDINARY_CLOUD_NAME!;
    const apiKey = env.CLOUDINARY_API_KEY!;
    const apiSecret = env.CLOUDINARY_API_SECRET!;

    const publicId = `rentloop-debug-${randomUUID()}`;

    const buffer = await sharp({
        create: {
            width: 64,
            height: 64,
            channels: 3,
            background: "#16a34a",
        },
    })
        .webp()
        .toBuffer();

    const params = {
        timestamp: String(Math.floor(Date.now() / 1000)),
        public_id: publicId,
        overwrite: "false",
        type: "upload",
    };

    const signature = cloudinary.utils.api_sign_request(
        params,
        apiSecret,
    );

    const form = new FormData();

    form.append(
        "file",
        new Blob(
            [new Uint8Array(buffer)],
            { type: "image/webp" },
        ),
        "test.webp",
    );

    for (const [key, value] of Object.entries(params)) {
        form.append(key, value);
    }

    form.append("api_key", apiKey);
    form.append("signature", signature);

    const redact = (value: string) =>
        value
            .replaceAll(apiKey, "[REDACTED]")
            .replaceAll(apiSecret, "[REDACTED]")
            .replaceAll(signature, "[REDACTED]");

    try {
        const response = await fetch(
            `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
            {
                method: "POST",
                body: form,
                signal: AbortSignal.timeout(30_000),
            },
        );

        const body = await response.text();

        console.log("HTTP Status:", response.status);

        console.log(
            "Cloudinary Error:",
            redact(
                response.headers.get("x-cld-error") || "None",
            ),
        );

        console.log(
            "Content-Type:",
            response.headers.get("content-type"),
        );

        console.log(
            "Response Body:",
            redact(body).slice(0, 1000),
        );

        if (!response.ok) {
            process.exitCode = 1;
        }

    } finally {
        try {
            const result = await cloudinary.uploader.destroy(
                publicId,
                {
                    resource_type: "image",
                    type: "upload",
                },
            );

            console.log("Cleanup:", result.result);

        } catch {
            console.log("Cleanup failed");
        }
    }
}

main().catch(() => {
    console.error("Upload request could not be completed");
    process.exitCode = 1;
});