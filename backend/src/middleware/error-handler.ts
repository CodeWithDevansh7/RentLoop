import type { ErrorRequestHandler } from "express";

import { AppError } from "../utils/app-error.js";

import { isTemporaryDatabaseError } from
    "../utils/database-error.js";

export const errorHandler: ErrorRequestHandler = (
    err: unknown,
    _req,
    res,
    next
) => {
    if (res.headersSent) {
        next(err);
        return;
    }

    let error: AppError;

    if (err instanceof AppError) {
        error = err;
    } else if (isTemporaryDatabaseError(err)) {
        error = new AppError(
            503,
            "TEMPORARILY_UNAVAILABLE",
            "Service temporarily unavailable."
        );
    } else {
        const type =
            typeof err === "object" &&
            err !== null &&
            "type" in err
                ? err.type
                : undefined;

        switch (type) {
            case "entity.parse.failed":
                error = new AppError(
                    400,
                    "INVALID_REQUEST",
                    "Malformed JSON request."
                );
                break;

            case "entity.too.large":
                error = new AppError(
                    413,
                    "PAYLOAD_TOO_LARGE",
                    "Request body is too large."
                );
                break;

            case "encoding.unsupported":
            case "charset.unsupported":
                error = new AppError(
                    415,
                    "UNSUPPORTED_MEDIA_TYPE",
                    "Unsupported request encoding."
                );
                break;

            default:
                error = new AppError(
                    500,
                    "INTERNAL_ERROR",
                    "An unexpected error occurred."
                );
        }
    }

    if (error.statusCode >= 500) {
        console.error({
            requestId: res.locals.requestId,
            code: error.code,
            errorName:
                err instanceof AppError
                    ? "AppError"
                    : error.statusCode === 503
                        ? "TemporaryServiceError"
                        : err instanceof Error
                            ? "UnexpectedError"
                            : "UnknownError",
        });
    }

    if (
        error.statusCode === 429 &&
        typeof error.details === "object" &&
        error.details !== null &&
        "retryAfterSeconds" in error.details
    ) {
        const retryAfter = error.details.retryAfterSeconds;

        if (
            typeof retryAfter === "number" &&
            Number.isSafeInteger(retryAfter) &&
            retryAfter > 0
        ) {
            res.setHeader(
                "Retry-After",
                String(retryAfter)
            );
        }
    }

    res.setHeader("Cache-Control", "no-store");

    res.status(error.statusCode).json({
        success: false,
        error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined
                ? { details: error.details }
                : {}),
        },
        requestId: res.locals.requestId,
    });
};