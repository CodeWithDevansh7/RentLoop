import type {
    Request,
    Response,
    NextFunction,
} from "express";

import {
    authCookieService,
} from "./auth.dependencies.js";

import {
    probeSession,
    prepareLogout,
    logoutSession,
    type PreparedLogout,
} from "./session.service.js";

import {
    readAuthCookie,
} from "./middleware/auth-request.middleware.js";

function readCredentials(req: Request) {
    const names = authCookieService.names;

    return {
        accessToken: readAuthCookie(
            req,
            names.access
        ),

        refreshToken: readAuthCookie(
            req,
            names.refresh
        ),
    };
}

export async function getSession(
    req: Request,
    res: Response
): Promise<void> {
    const result = await probeSession(
        readCredentials(req)
    );

    res.status(200).json({
        success: true,
        data: result,
    });
}

export function getPreparedLogout(
    res: Response
): PreparedLogout | null {
    const context = res.locals.preparedLogout as
        PreparedLogout | null | undefined;

    if (context === undefined) {
        throw new Error(
            "Logout request was not prepared"
        );
    }

    return context;
}

export async function prepareLogoutRequest(
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> {
    res.locals.preparedLogout = await prepareLogout({
        ...readCredentials(req),

        csrfCookie: readAuthCookie(
            req,
            authCookieService.names.csrf
        ),

        csrfHeader: req.get("X-CSRF-Token"),
    });

    next();
}

export async function logout(
    _req: Request,
    res: Response
): Promise<void> {
    const context = getPreparedLogout(res);

    if (context) {
        await logoutSession(context);
    }

    // Only reached after successful commit
    // or confirmation of a stale/missing session.

    authCookieService.clearSessionCookies(res);

    res.status(204).end();
}