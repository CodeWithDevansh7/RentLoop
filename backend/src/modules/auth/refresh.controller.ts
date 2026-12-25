import type { Request, Response } from "express";

import { AppError } from "../../utils/app-error.js";

import {
    authCookieService,
} from "./auth.dependencies.js";

import {
    prepareRefresh,
    rotateRefreshToken,
    type PreparedRefresh,
} from "./refresh.service.js";

import {
    readAuthCookie,
} from "./middleware/auth-request.middleware.js";

export function getPreparedRefresh(
    res: Response
): PreparedRefresh {
    const context = res.locals.preparedRefresh as
        PreparedRefresh | undefined;

    if (!context) {
        throw new Error(
            "Refresh request has not been prepared"
        );
    }

    return context;
}

export async function prepareRefreshRequest(
    req: Request,
    res: Response,
    next: () => void
): Promise<void> {
    const names = authCookieService.names;

    res.locals.preparedRefresh = await prepareRefresh({
        refreshToken: readAuthCookie(
            req,
            names.refresh
        ),

        accessToken: readAuthCookie(
            req,
            names.access
        ),

        csrfCookie: readAuthCookie(
            req,
            names.csrf
        ),

        csrfHeader: req.get("X-CSRF-Token"),
    });

    next();
}

export async function refreshSession(
    _req: Request,
    res: Response
): Promise<void> {
    const context = getPreparedRefresh(res);

    // The transaction has committed when this resolves.

    const result = await rotateRefreshToken(context);

    if (result.status === "REUSE_DETECTED") {
        authCookieService.clearSessionCookies(res);

        throw new AppError(
            401,
            "REFRESH_REUSE_DETECTED",
            "Refresh token reuse detected. Please sign in again."
        );
    }

    authCookieService.setAccessAndRefreshCookies(
        res,
        result
    );

    res.status(200).json({
        success: true,

        data: {
            accessExpiresAt:
                result.accessExpiresAt.toISOString(),

            sessionExpiresAt:
                result.sessionExpiresAt.toISOString(),
        },
    });
}