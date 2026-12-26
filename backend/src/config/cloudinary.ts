import { v2 as cloudinary } from "cloudinary";

import { env } from "./env.js";
import { AppError } from "../utils/app-error.js";

export function getCloudinaryClient() {
    if (
        env.NODE_ENV === "test" ||
        !env.CLOUDINARY_CLOUD_NAME ||
        !env.CLOUDINARY_API_KEY ||
        !env.CLOUDINARY_API_SECRET
    ) {
        throw new AppError(
            503,
            "TEMPORARILY_UNAVAILABLE",
            "Image storage is unavailable",
        );
    }

    cloudinary.config({
        cloud_name: env.CLOUDINARY_CLOUD_NAME,
        api_key: env.CLOUDINARY_API_KEY,
        api_secret: env.CLOUDINARY_API_SECRET,
        secure: true,
    });

    return cloudinary;
}