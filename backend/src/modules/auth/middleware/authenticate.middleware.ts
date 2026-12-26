import type {
    RequestHandler,
    Response,
} from "express";

import { AppError } from "../../../utils/app-error.js";

import {
    authCookieService,
    csrfTokenService,
} from "../auth.dependencies.js";

import {
    authenticateAccessToken,
    type AuthContext,
} from "../session.service.js";

import {
    readAuthCookie,
} from "./auth-request.middleware.js";

export function getAuthContext(
    res: Response
): AuthContext {
    const auth = res.locals.auth as
        AuthContext | undefined;

    if (!auth) {
        throw new Error(
            "Authentication middleware was not executed"
        );
    }

    return auth;
}

export const requireAuthentication: RequestHandler =
    async (req, res, next) => {
        const token = readAuthCookie(
            req,
            authCookieService.names.access
        );

        res.locals.auth =
            await authenticateAccessToken(token);

        next();
    };

export const requireSessionCsrf: RequestHandler = (
    req,
    res,
    next
) => {
    const auth = getAuthContext(res);

    const valid = csrfTokenService.verifyCsrfToken(
        auth.sessionId,

        readAuthCookie(
            req,
            authCookieService.names.csrf
        ),

        req.get("X-CSRF-Token")
    );

    if (!valid) {
        throw new AppError(
            403,
            "CSRF_INVALID",
            "CSRF validation failed"
        );
    }

    next();
};

export const requireOnboarding: RequestHandler = (
    _req,
    res,
    next
) => {
    const auth = getAuthContext(res);

    if (auth.collegeId === null) {
        throw new AppError(
            403,
            "ONBOARDING_REQUIRED",
            "Complete your profile before continuing"
        );
    }

    next();
};

export const optionalAuthentication: RequestHandler =
    async (req, res, next) => {
        try {
            const token = readAuthCookie(
                req,
                authCookieService.names.access
            );

            if (token) {
                res.locals.auth =
                    await authenticateAccessToken(token);
            }
        } catch (error) {
            if (
                !(error instanceof AppError) ||
                (
                    error.statusCode !== 401 &&
                    !(
                        error.statusCode === 400 &&
                        error.code === "INVALID_REQUEST"
                    )
                )
            ) {
                throw error;
            }
        }

        next();
    };

export function getOptionalAuthContext(
    res: Response
): AuthContext | undefined {
    return res.locals.auth as AuthContext | undefined;
}