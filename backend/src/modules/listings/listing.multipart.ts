import multer from "multer";

import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
    Request,
    Response,
    RequestHandler,
} from "express";

import { AppError } from "../../utils/app-error.js";

import {
    LISTING_IMAGE_LIMITS as LIMITS,
    ALLOWED_IMAGE_MIME_TYPES,
} from "./listing.media.constants.js";

const MAX_CONCURRENT_UPLOADS = 2;

let activeUploads = 0;

export interface ListingMultipartPayload {
    data: unknown;
    files: Express.Multer.File[];
    directory: string;
}

type MultipartHandler = (
    req: Request,
    res: Response,
    payload: ListingMultipartPayload,
) => Promise<void>;

function mapMultipartError(error: unknown): unknown {
    if (error instanceof AppError) {
        return error;
    }

    if (error instanceof multer.MulterError) {
        const sizeLimitCodes: string[] = [
            "LIMIT_FILE_SIZE",
            "LIMIT_FILE_COUNT",
            "LIMIT_FIELD_VALUE",
            "LIMIT_PART_COUNT",
        ];

        if (
            sizeLimitCodes.includes(error.code) ||
            (
                error.code === "LIMIT_UNEXPECTED_FILE" &&
                error.field === "images"
            )
        ) {
            return new AppError(
                413,
                "PAYLOAD_TOO_LARGE",
                "Multipart upload exceeds the allowed limits",
            );
        }

        return new AppError(
            400,
            "VALIDATION_ERROR",
            "Invalid multipart fields or files",
        );
    }

    if (
        error instanceof Error &&
        [
            "Multipart: Boundary not found",
            "Unexpected end of form",
            "Unexpected end of file",
            "Malformed part header",
        ].includes(error.message)
    ) {
        return new AppError(
            400,
            "INVALID_REQUEST",
            "Malformed multipart request",
        );
    }

    return error;
}

async function parseMultipart(
    req: Request,
    res: Response,
    directory: string,
): Promise<ListingMultipartPayload> {
    const storage = multer.diskStorage({
        destination: directory,

        filename: (_req, _file, callback) => {
            // Never trust the client's original filename.
            callback(null, randomUUID());
        },
    });

    const limits = {
        fileSize: LIMITS.MAX_FILE_SIZE + 1,
        files: LIMITS.MAX_IMAGES,

        fieldSize: LIMITS.MAX_METADATA_SIZE,
        fields: 1,
        fieldNameSize: 16,
        fieldArrayIndexLimit: 0,

        // One metadata field + five images, with one
        // additional part as the parser's boundary limit.
        parts: LIMITS.MAX_IMAGES + 2,

        headerPairs: 100,
    };

    const parser = multer({
        storage,
        limits,

        fileFilter: (_req, file, callback) => {
            const allowed = ALLOWED_IMAGE_MIME_TYPES.some(
                (mimeType) => mimeType === file.mimetype,
            );

            if (!allowed) {
                return callback(
                    new AppError(
                        415,
                        "UNSUPPORTED_MEDIA_TYPE",
                        "Only JPEG, PNG and WebP images are allowed",
                    ),
                );
            }

            callback(null, true);
        },
    }).array("images", LIMITS.MAX_IMAGES);

    await new Promise<void>((resolve, reject) => {
        parser(req, res, (error?: unknown) => {
            if (error) {
                reject(mapMultipartError(error));
                return;
            }

            resolve();
        });
    });

    const files = Array.isArray(req.files)
        ? req.files
        : [];

    if (
        files.some(
            (file) => file.size > LIMITS.MAX_FILE_SIZE,
        ) ||
        files.reduce(
            (total, file) => total + file.size,
            0,
        ) > LIMITS.MAX_TOTAL_FILE_SIZE
    ) {
        throw new AppError(
            413,
            "PAYLOAD_TOO_LARGE",
            "Image size limit exceeded",
        );
    }

    const body: unknown = req.body;

    if (
        typeof body !== "object" ||
        body === null ||
        Array.isArray(body) ||
        Object.keys(body).length !== 1 ||
        !("data" in body) ||
        typeof body.data !== "string"
    ) {
        throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Exactly one data field is required",
        );
    }

    let data: unknown;

    try {
        data = JSON.parse(body.data);
    } catch {
        throw new AppError(
            400,
            "INVALID_REQUEST",
            "Invalid JSON in multipart data field",
        );
    }

    return {
        data,
        files,
        directory,
    };
}

export function withListingMultipart(
    handler: MultipartHandler,
): RequestHandler {
    return async (req, res) => {
        if (!req.is("multipart/form-data")) {
            throw new AppError(
                415,
                "UNSUPPORTED_MEDIA_TYPE",
                "Expected multipart/form-data",
            );
        }

        // Early rejection for requests with a known body size.
        // Includes allowance for multipart framing and headers.
        const maximumRequestSize =
            LIMITS.MAX_TOTAL_FILE_SIZE +
            LIMITS.MAX_METADATA_SIZE +
            128 * 1024;

        const contentLength = req.get("Content-Length");

        if (
            contentLength !== undefined &&
            Number(contentLength) > maximumRequestSize
        ) {
            throw new AppError(
                413,
                "PAYLOAD_TOO_LARGE",
                "Multipart request is too large",
            );
        }

        if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
            throw new AppError(
                503,
                "TEMPORARILY_UNAVAILABLE",
                "Image uploads are temporarily busy",
            );
        }

        activeUploads++;

        let directory: string | undefined;

        try {
            directory = await mkdtemp(
                join(tmpdir(), "rentloop-upload-"),
            );

            if (req.aborted || res.destroyed) {
                return;
            }
            
            const payload = await parseMultipart(
                req,
                res,
                directory,
            );


            await handler(req, res, payload);

        } finally {
            try {
                if (directory) {
                    await rm(directory, {
                        recursive: true,
                        force: true,
                        maxRetries: 3,
                        retryDelay: 100,
                    });
                }
            } catch {
                console.warn(
                    "Temporary listing upload cleanup failed",
                );
            } finally {
                activeUploads--;
            }
        }
    };
}