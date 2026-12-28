import express from "express";

import type {
    Request,
    RequestHandler,
} from "express";

import { AppError } from "../utils/app-error.js";

function hasRequestBody(req: Request): boolean {
    const contentLength = req.get("Content-Length");

    return (
        req.get("Transfer-Encoding") !== undefined ||
        (
            contentLength !== undefined &&
            contentLength !== "0"
        )
    );
}

export const requireNoQuery: RequestHandler = (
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

    next();
};

export const requireNoBody: RequestHandler = (
    req,
    _res,
    next
) => {
    if (hasRequestBody(req)) {
        throw new AppError(
            400,
            "INVALID_REQUEST",
            "Request body is not allowed"
        );
    }

    next();
};

const jsonParser = express.json({
    limit: "64kb",
    strict: true,
});

export const parseJsonBody: RequestHandler = (
    req,
    res,
    next
) => {
    if (!hasRequestBody(req)) {
        throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body is required"
        );
    }

    if (!req.is("application/json")) {
        throw new AppError(
            415,
            "UNSUPPORTED_MEDIA_TYPE",
            "Expected application/json"
        );
    }

    jsonParser(req, res, (error?: unknown) => {
        if (!error) {
            return next();
        }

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
                    "Unsupported body encoding"
                )
            );
        }

        if (status === 400) {
            return next(
                new AppError(
                    400,
                    "INVALID_REQUEST",
                    "Malformed JSON request"
                )
            );
        }

        next(error);
    });
};

export const parseOptionalJsonBody: RequestHandler = (
    req,
    res,
    next
) => {
    if (!hasRequestBody(req)) {
        return next();
    }

    return parseJsonBody(req, res, next);
};