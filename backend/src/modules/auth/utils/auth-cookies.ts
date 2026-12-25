import type { CookieOptions, Response } from "express";
import { AUTH_CONSTANTS } from "../auth.constants.js";

interface SessionCookiesInput {
    accessToken: string;
    refreshToken: string;
    accessExpiresAt: Date;
    sessionExpiresAt: Date;
}

interface LoginCookiesInput extends SessionCookiesInput {
    csrfToken: string;
}

export function createAuthCookieService(secure: boolean) {
    const names = {
        access: "rl_access",
        refresh: "rl_refresh",
        csrf: secure ? "__Host-rl_csrf" : "rl_csrf",
        oauthFlow: "rl_oauth_flow",
    } as const;

    const baseOptions: CookieOptions = {
        secure,
        sameSite: "lax",
        httpOnly: true,
    };

    const accessOptions: CookieOptions = {
        ...baseOptions,
        path: "/api/v1",
    };

    const refreshOptions: CookieOptions = {
        ...baseOptions,
        path: "/api/v1/auth",
    };

    const csrfOptions: CookieOptions = {
        ...baseOptions,
        path: "/",
        httpOnly: false,
    };

    const oauthFlowOptions: CookieOptions = {
        ...baseOptions,
        path: "/api/v1/auth/google",
    };

    function remainingMaxAge(
        expiresAt: Date,
        maximumSeconds: number,
        now: Date
    ): number {
        const remainingMs =
            expiresAt.getTime() - now.getTime();

        if (
            !Number.isFinite(remainingMs) ||
            remainingMs < 1000
        ) {
            throw new Error(
                "Cannot set a cookie for an expired or invalid credential"
            );
        }

        return Math.min(
            Math.floor(remainingMs / 1000),
            maximumSeconds
        ) * 1000;
    }

    function getSessionMaxAges(
        input: SessionCookiesInput,
        now: Date
    ) {
        const accessDeadline = new Date(
            Math.min(
                input.accessExpiresAt.getTime(),
                input.sessionExpiresAt.getTime()
            )
        );

        return {
            accessMaxAge: remainingMaxAge(
                accessDeadline,
                AUTH_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS,
                now
            ),

            sessionMaxAge: remainingMaxAge(
                input.sessionExpiresAt,
                AUTH_CONSTANTS.SESSION_TTL_SECONDS,
                now
            ),
        };
    }

    function setAccessAndRefreshCookies(
        res: Response,
        input: SessionCookiesInput,
        now: Date = new Date()
    ) {
        const { accessMaxAge, sessionMaxAge } =
            getSessionMaxAges(input, now);

        res.cookie(names.access, input.accessToken, {
            ...accessOptions,
            maxAge: accessMaxAge,
        });

        res.cookie(names.refresh, input.refreshToken, {
            ...refreshOptions,
            maxAge: sessionMaxAge,
        });
    }

    function setLoginCookies(
        res: Response,
        input: LoginCookiesInput,
        now: Date = new Date()
    ) {
        const { sessionMaxAge } =
            getSessionMaxAges(input, now);

        setAccessAndRefreshCookies(res, input, now);

        res.cookie(names.csrf, input.csrfToken, {
            ...csrfOptions,
            maxAge: sessionMaxAge,
        });
    }

    function clearSessionCookies(res: Response) {
        res.clearCookie(names.access, accessOptions);
        res.clearCookie(names.refresh, refreshOptions);
        res.clearCookie(names.csrf, csrfOptions);
    }

    function setOAuthFlowCookie(
        res: Response,
        encryptedFlow: string,
        flowExpiresAt: Date,
        now: Date = new Date()
    ) {
        res.cookie(names.oauthFlow, encryptedFlow, {
            ...oauthFlowOptions,

            maxAge: remainingMaxAge(
                flowExpiresAt,
                AUTH_CONSTANTS.OAUTH_FLOW_TTL_SECONDS,
                now
            ),
        });
    }

    function clearOAuthFlowCookie(res: Response) {
        res.clearCookie(
            names.oauthFlow,
            oauthFlowOptions
        );
    }

    return {
        names,
        setLoginCookies,
        setAccessAndRefreshCookies,
        clearSessionCookies,
        setOAuthFlowCookie,
        clearOAuthFlowCookie,
    };
}