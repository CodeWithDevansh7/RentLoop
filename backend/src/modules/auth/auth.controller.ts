import type { Request, Response } from "express";

import { AppError } from "../../utils/app-error.js";

import {
    beginGoogleSignIn,
} from "./auth.service.js";

import {
    authCookieService,
} from "./auth.dependencies.js";

export async function googleSignIn(
    req: Request,
    res: Response
): Promise<void> {
    if (Object.keys(req.query).length !== 0) {
        throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Unexpected query parameters",
            [
                {
                    field: "query",
                    message: "Query parameters are not allowed",
                },
            ]
        );
    }

    const contentLength = req.get("Content-Length");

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

    const result = await beginGoogleSignIn();

    authCookieService.setOAuthFlowCookie(
        res,
        result.encryptedFlow,
        result.flowExpiresAt
    );

    res.redirect(302, result.authorizationUrl);
}