import { randomUUID } from "node:crypto";

import { getCloudinaryClient } from "../../config/cloudinary.js";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";

import {
    LISTING_IMAGE_LIMITS as LIMITS,
} from "./listing.media.constants.js";

import type {
    NormalizedListingImage,
} from "./listing.image-validator.js";

export interface UploadedListingImage {
    cloudinaryPublicId: string;
    imageUrl: string;
}

export interface ListingImageStorage {
    upload(
        path: string,
        publicId: string,
    ): Promise<UploadedListingImage>;

    destroy(publicId: string): Promise<void>;
}

const cloudinaryImageStorage: ListingImageStorage = {
    async upload(path, publicId) {
        const cloudinary = getCloudinaryClient();

        const result = await cloudinary.uploader.upload(
            path,
            {
                resource_type: "image",
                type: "upload",

                public_id: publicId,

                overwrite: false,
                use_filename: false,

                timeout: LIMITS.CLOUDINARY_TIMEOUT_MS,
            },
        );

        if (
            result.public_id !== publicId ||
            result.resource_type !== "image" ||
            result.format !== "webp" ||
            typeof result.secure_url !== "string" ||
            !URL.canParse(result.secure_url)
        ) {
            throw new AppError(
                502,
                "EXTERNAL_SERVICE_ERROR",
                "Invalid image storage response",
            );
        }

        const imageUrl = new URL(result.secure_url);

        if (
            imageUrl.protocol !== "https:" ||
            imageUrl.hostname !== "res.cloudinary.com" ||
            imageUrl.username ||
            imageUrl.password ||
            imageUrl.port ||
            !imageUrl.pathname.startsWith(
                `/${env.CLOUDINARY_CLOUD_NAME}/image/upload/`,
            )
        ) {
            throw new AppError(
                502,
                "EXTERNAL_SERVICE_ERROR",
                "Invalid image storage URL",
            );
        }

        return {
            cloudinaryPublicId: result.public_id,
            imageUrl: result.secure_url,
        };
    },

    async destroy(publicId) {
        const cloudinary = getCloudinaryClient();

        const options = {
            resource_type: "image" as const,
            type: "upload",
            invalidate: true,
            timeout: LIMITS.CLOUDINARY_TIMEOUT_MS,
        };

        const result: unknown =
            await cloudinary.uploader.destroy(
                publicId,
                options,
            );

        if (
            typeof result !== "object" ||
            result === null ||
            !("result" in result) ||
            (
                result.result !== "ok" &&
                result.result !== "not found"
            )
        ) {
            throw new Error("Image deletion failed");
        }
    },
};

export async function cleanupListingImages(
    publicIds: readonly string[],
    storage: ListingImageStorage = cloudinaryImageStorage,
): Promise<void> {
    for (const publicId of new Set(publicIds)) {
        try {
            await storage.destroy(publicId);
        } catch {
            console.warn(
                "Cloudinary image cleanup failed",
                { publicId },
            );
        }
    }
}

export async function uploadListingImages(
    images: readonly NormalizedListingImage[],
    storage: ListingImageStorage = cloudinaryImageStorage,
): Promise<UploadedListingImage[]> {
    const uploaded: UploadedListingImage[] = [];

    const attemptedPublicIds: string[] = [];

    try {
        for (const image of images) {
            const publicId =
                `rentloop/listings/${randomUUID()}`;

            // Record before uploading because an external
            // timeout does not prove the upload failed.
            attemptedPublicIds.push(publicId);

            const result = await storage.upload(
                image.path,
                publicId,
            );

            uploaded.push(result);
        }

        return uploaded;

    } catch (error) {
        await cleanupListingImages(
            attemptedPublicIds,
            storage,
        );

        if (error instanceof AppError) {
            throw error;
        }

        throw new AppError(
            502,
            "EXTERNAL_SERVICE_ERROR",
            "Failed to upload listing images",
        );
    }
}