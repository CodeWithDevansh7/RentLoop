import express from "express";

import type {
    Request,
    RequestHandler,
} from "express";

import { env } from "../../../config/env.js";
import { AppError } from "../../../utils/app-error.js";

export const requireTrustedOrigin: RequestHandler = (
    req,
    _res,
    next
) => {
    if (req.get("Origin") !== env.APP_ORIGIN) {
        throw new AppError(
            403,
            "ORIGIN_FORBIDDEN",
            "Request origin is not allowed"
        );
    }

    next();
};

export function readAuthCookie(
    req: Request,
    name: string
): string | undefined {
    const entries = (req.headers.cookie ?? "")
        .split(";")
        .map(part => part.trim())
        .filter(part => {
            const separator = part.indexOf("=");

            return separator !== -1 &&
                part.slice(0, separator).trim() === name;
        });

    if (entries.length === 0) {
        return undefined;
    }

    if (entries.length !== 1) {
        throw new AppError(
            400,
            "INVALID_REQUEST",
            "Duplicate authentication cookie"
        );
    }

    const entry = entries[0]!;

    const rawValue = entry.slice(
        entry.indexOf("=") + 1
    );

    const parsedValue: unknown = req.cookies?.[name];

    if (
        typeof parsedValue !== "string" ||
        rawValue !== parsedValue ||
        !/^[A-Za-z0-9._-]+$/.test(rawValue)
    ) {
        throw new AppError(
            400,
            "INVALID_REQUEST",
            "Malformed authentication cookie"
        );
    }

    return parsedValue;
}

const jsonParser = express.json({
    limit: "64kb",
    strict: true,
});

export const requireEmptyAuthRequest: RequestHandler = (
    req,
    res,
    next
) => {
    if (Object.keys(req.query).length !== 0) {
        throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Query parameters are not allowed"
        );
    }

    const contentLength = req.get("Content-Length");

    const hasBody =
        req.get("Transfer-Encoding") !== undefined ||
        (
            contentLength !== undefined &&
            contentLength !== "0"
        );

    if (
        hasBody &&
        !req.is("application/json")
    ) {
        throw new AppError(
            415,
            "UNSUPPORTED_MEDIA_TYPE",
            "Expected application/json"
        );
    }

    jsonParser(req, res, (error?: unknown) => {
        if (error) {
            const status =
                typeof error === "object" &&
                error !== null &&
                "status" in error
                    ? error.status
                    : undefined;

            if (status === 413) {
                return next(
                    new AppError(
                        413,
                        "PAYLOAD_TOO_LARGE",
                        "Request body is too large"
                    )
                );
            }

            if (status === 415) {
                return next(
                    new AppError(
                        415,
                        "UNSUPPORTED_MEDIA_TYPE",
                        "Unsupported request body encoding"
                    )
                );
            }

            if (status === 400) {
                return next(
                    new AppError(
                        400,
                        "INVALID_REQUEST",
                        "Invalid JSON request"
                    )
                );
            }

            return next(error);
        }

        if (
            req.body !== undefined &&
            (
                req.body === null ||
                typeof req.body !== "object" ||
                Array.isArray(req.body) ||
                Object.keys(req.body).length !== 0
            )
        ) {
            return next(
                new AppError(
                    400,
                    "VALIDATION_ERROR",
                    "Request body must be empty"
                )
            );
        }

        next();
    });
};

export const requireNoAuthBody: RequestHandler = (
    req,
    _res,
    next
) => {
    if (Object.keys(req.query).length !== 0) {
        throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Query parameters are not allowed"
        );
    }

    const contentLength =
        req.get("Content-Length");

    if (
        req.get("Transfer-Encoding") !== undefined ||
        (
            contentLength !== undefined &&
            contentLength !== "0"
        )
    ) {
        throw new AppError(
            400,
            "INVALID_REQUEST",
            "Request body is not allowed"
        );
    }

    next();
};