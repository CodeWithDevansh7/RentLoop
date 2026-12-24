import type { ErrorRequestHandler } from "express";
import { AppError } from "../utils/app-error.js";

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
    } else {
        const type = typeof err === "object"
            && err !== null
            && "type" in err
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
            errorName: err instanceof Error
                ? err.name
                : "UnknownError"
        });
    }

    res.status(error.statusCode).json({
        success: false,
        error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined
                ? { details: error.details }
                : {})
        },
        requestId: res.locals.requestId
    });
};