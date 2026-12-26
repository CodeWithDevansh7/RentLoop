export const LISTING_IMAGE_LIMITS = {
    MIN_IMAGES: 1,
    MAX_IMAGES: 5,

    MAX_FILE_SIZE: 5 * 1024 * 1024,
    MAX_TOTAL_FILE_SIZE: 25 * 1024 * 1024,

    MAX_METADATA_SIZE: 64 * 1024,

    MAX_WIDTH: 4096,
    MAX_HEIGHT: 4096,
    MAX_PIXELS: 4096 * 4096,

    CLOUDINARY_TIMEOUT_MS: 30_000,
} as const;

export const ALLOWED_IMAGE_MIME_TYPES = [
    "image/jpeg",
    "image/png",
    "image/webp",
] as const;

export type AllowedImageMimeType =
    typeof ALLOWED_IMAGE_MIME_TYPES[number];