import type { Request, Response } from "express";

import { AppError } from "../../utils/app-error.js";

import {
    beginGoogleSignIn,
    completeGoogleIdentity,
    createLoginSession,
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


function hasDuplicateCookie(
    req: Request,
    cookieName: string
): boolean {
    const cookieHeader = req.headers.cookie;

    if (!cookieHeader) {
        return false;
    }

    const occurrences = cookieHeader
        .split(";")
        .map(part => part.trim().split("=")[0]?.trim())
        .filter(name => name === cookieName);

    return occurrences.length > 1;
}

export async function googleCallback(
    req: Request,
    res: Response
): Promise<void> {
    const failureRedirect =
        "/login?error=oauth_failed";

    const flowCookieName =
        authCookieService.names.oauthFlow;

    const encryptedFlow =
        req.cookies?.[flowCookieName];

    const queryIndex =
        req.originalUrl.indexOf("?");

    const rawQuery =
        queryIndex === -1
            ? ""
            : req.originalUrl.slice(queryIndex + 1);

    if (hasDuplicateCookie(req, flowCookieName)) {
        res.redirect(303, failureRedirect);
        return;
    }

    const contentLength = req.get("Content-Length");

    if (
        req.get("Transfer-Encoding") !== undefined ||
        (
            contentLength !== undefined &&
            contentLength !== "0"
        )
    ) {
        res.redirect(303, failureRedirect);
        return;
    }

    try {
        const identity = await completeGoogleIdentity(
            rawQuery,
            encryptedFlow
        );

        if (!identity) {
            res.redirect(303, failureRedirect);
            return;
        }

        const session = await createLoginSession(identity);

        authCookieService.setLoginCookies(res, session);

        res.redirect(
            303,
            session.onboarded
                ? "/dashboard"
                : "/onboarding"
        );
    } catch {
        // Do not expose provider errors, tokens,
        // authorization codes or database details.

        res.redirect(303, failureRedirect);
    }
}