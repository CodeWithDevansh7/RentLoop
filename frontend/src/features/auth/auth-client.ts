import type {
    ApiSuccess,
    SessionProbe,
    RefreshResponse,
    UpdateProfileInput,
    User,
} from "./auth.types";

const API_BASE = "/api/v1";

const LOCK_NAME = "rentloop-auth-session";

type AuthEvent = "refreshed" | "session-ended";

type RequestOptions = {
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    body?: string | FormData;
    signal?: AbortSignal;
};

export class ApiError extends Error {
    public readonly status: number;
    public readonly code: string;
    public readonly retryAfterSeconds?: number;

    constructor(
        status: number,
        code: string,
        message: string,
        retryAfterSeconds?: number
    ) {
        super(message);

        this.name = "ApiError";
        this.status = status;
        this.code = code;
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

function parseNonNegativeSeconds(value: unknown): number | undefined {
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        return Math.ceil(value);
    }

    return undefined;
}

function parseRetryAfterSeconds(
    headerValue: string | null,
    details: unknown
): number | undefined {
    if (details && typeof details === "object") {
        if (Array.isArray(details)) {
            for (const entry of details) {
                if (entry && typeof entry === "object" && "retryAfterSeconds" in entry) {
                    const parsed = parseNonNegativeSeconds(
                        (entry as { retryAfterSeconds?: unknown }).retryAfterSeconds
                    );
                    if (parsed !== undefined) {
                        return parsed;
                    }
                }
            }
        } else if ("retryAfterSeconds" in details) {
            const parsed = parseNonNegativeSeconds(
                (details as { retryAfterSeconds?: unknown }).retryAfterSeconds
            );
            if (parsed !== undefined) {
                return parsed;
            }
        }
    }

    if (!headerValue) {
        return undefined;
    }

    const trimmed = headerValue.trim();
    if (/^\d+$/.test(trimmed)) {
        return Number(trimmed);
    }

    const retryAt = Date.parse(trimmed);
    if (Number.isFinite(retryAt)) {
        return Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
    }

    return undefined;
}

export class SessionEndedError extends Error {
    constructor() {
        super("Please sign in again.");
        this.name = "SessionEndedError";
    }
}

const listeners = new Set<(event: AuthEvent) => void>();

const channel =
    typeof window !== "undefined" &&
    typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("rentloop-auth")
        : null;

let authEpoch = 0;
let refreshBlocked = false;
let boundCsrf: string | undefined;

function bindSession(csrf: string): void {
    if (boundCsrf && boundCsrf !== csrf) {
        endSession(false);
        throw new SessionEndedError();
    }

    boundCsrf = csrf;
}

let refreshFlight: Promise<void> | null = null;

function notify(event: AuthEvent): void {
    for (const listener of listeners) {
        listener(event);
    }
}

function publish(event: AuthEvent): void {
    notify(event);
    channel?.postMessage(event);
}

function endSession(broadcast = true): void {
    authEpoch++;
    refreshBlocked = true;

    if (broadcast) {
        publish("session-ended");
    } else {
        notify("session-ended");
    }
}

if (channel) {
    channel.onmessage = (event) => {
        if (event.data === "session-ended") {
            endSession(false);
        } else if (event.data === "refreshed") {
            notify("refreshed");
        }
    };
}

export function subscribeAuthEvents(
    listener: (event: AuthEvent) => void
): () => void {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
}

function readCsrfCookie(): string | undefined {
    const names = new Set([
        "rl_csrf",
        "__Host-rl_csrf",
    ]);

    const values: string[] = [];

    for (const cookie of document.cookie.split(";")) {
        const separator = cookie.indexOf("=");

        if (separator === -1) {
            continue;
        }

        const name = cookie.slice(0, separator).trim();

        if (names.has(name)) {
            values.push(cookie.slice(separator + 1));
        }
    }

    if (values.length !== 1) {
        return undefined;
    }

    const value = values[0];

    return /^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/.test(value)
        ? value
        : undefined;
}

function assertCurrentSession(
    expectedEpoch: number,
    expectedCsrf: string
): void {
    if (refreshBlocked || authEpoch !== expectedEpoch) {
        throw new SessionEndedError();
    }

    if (readCsrfCookie() !== expectedCsrf) {
        endSession(false);
        throw new SessionEndedError();
    }
}

async function send<T>(
    path: string,
    options: RequestOptions = {},
    allowMissingCsrf = false
): Promise<ApiSuccess<T>> {
    const method = options.method ?? "GET";

    const headers = new Headers({
        Accept: "application/json",
    });

    if (typeof options.body === "string") {
        headers.set("Content-Type", "application/json");
    }

    if (method !== "GET") {
        const csrf = readCsrfCookie();

        if (!csrf && !allowMissingCsrf) {
            throw new SessionEndedError();
        }

        if (csrf) {
            headers.set("X-CSRF-Token", csrf);
        }
    }

    const response = await fetch(`${API_BASE}${path}`, {
        method,
        headers,
        body: options.body,
        signal: options.signal,
        credentials: "same-origin",
        cache: "no-store",
    });

    if (response.status === 204) {
        return {
            success: true,
            data: undefined as T,
        };
    }

    const payload = await response.json().catch(() => null);

    if (!response.ok) {
        const retryAfterSeconds = parseRetryAfterSeconds(
            response.headers.get("Retry-After"),
            payload?.error?.details
        );

        throw new ApiError(
            response.status,
            payload?.error?.code ?? "REQUEST_FAILED",
            payload?.error?.message ?? "Request failed.",
            retryAfterSeconds
        );
    }

    if (!payload || payload.success !== true || !("data" in payload)) {
        throw new ApiError(
            response.status,
            "INVALID_RESPONSE",
            "Invalid server response."
        );
    }

    return payload as ApiSuccess<T>;
}

async function withSessionLock<T>(
    action: () => Promise<T>
): Promise<T> {
    if (
        typeof navigator !== "undefined" &&
        navigator.locks
    ) {
        return navigator.locks.request(
            LOCK_NAME,
            () => action()
        );
    }

    return action();
}

async function probeSession(): Promise<SessionProbe> {
    const result = await send<SessionProbe>("/auth/session");

    return result.data;
}

function refreshSession(
    expectedEpoch: number,
    expectedCsrf: string
): Promise<void> {
    assertCurrentSession(expectedEpoch, expectedCsrf);

    if (refreshFlight) {
        return refreshFlight;
    }

    refreshFlight = withSessionLock(async () => {
        assertCurrentSession(expectedEpoch, expectedCsrf);

        // Another tab may already have refreshed.
        const session = await probeSession();

        assertCurrentSession(expectedEpoch, expectedCsrf);

        if (session.state === "AUTHENTICATED") {
            return;
        }

        if (session.state !== "REFRESH_REQUIRED") {
            throw new SessionEndedError();
        }

        await send<RefreshResponse>("/auth/refresh", {
            method: "POST",
        });

        assertCurrentSession(expectedEpoch, expectedCsrf);

        publish("refreshed");
    })
        .catch(() => {
            // Never retry an unsuccessful or uncertain rotation.
            if (authEpoch === expectedEpoch) {
                endSession();
            }

            throw new SessionEndedError();
        })
        .finally(() => {
            refreshFlight = null;
        });

    return refreshFlight;
}

/**
 * Shared client for protected business endpoints.
 * Refreshes only after an authentication rejection.
 * Retries the original request at most once.
 */
export async function apiRequest<T>(
    path: string,
    options: RequestOptions = {}
): Promise<ApiSuccess<T>> {
    if (path.startsWith("/auth/")) {
        throw new Error("Use dedicated authentication methods.");
    }

    const csrf = readCsrfCookie();
    const epoch = authEpoch;

    if (!csrf || refreshBlocked) {
        endSession();
        throw new SessionEndedError();
    }

    bindSession(csrf);

    try {
        const result = await send<T>(path, options);

        assertCurrentSession(epoch, csrf);

        return result;
    } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) {
            throw error;
        }

        assertCurrentSession(epoch, csrf);

        const canRefresh =
            error.code === "ACCESS_TOKEN_EXPIRED" ||
            error.code === "AUTH_REQUIRED";

        if (!canRefresh) {
            endSession();
            throw new SessionEndedError();
        }

        options.signal?.throwIfAborted();

        await refreshSession(epoch, csrf);

        assertCurrentSession(epoch, csrf);
        options.signal?.throwIfAborted();

        // One retry only. No recursion.
        try {
            const result = await send<T>(path, options);

            assertCurrentSession(epoch, csrf);

            return result;
        } catch (retryError) {
            if (
                retryError instanceof ApiError &&
                retryError.status === 401
            ) {
                endSession();
                throw new SessionEndedError();
            }

            throw retryError;
        }
    }
}

/**
 * Public endpoints never trigger automatic refresh.
 */
export function publicRequest<T>(
    path: string,
    options: RequestOptions = {}
): Promise<ApiSuccess<T>> {
    return send<T>(path, options);
}

export async function restoreSession(): Promise<User | null> {
    if (refreshBlocked) {
        return null;
    }

    try {
        const session = await probeSession();

        const csrf = readCsrfCookie();
        const epoch = authEpoch;

        if (!csrf) {
            endSession();
            return null;
        }

        bindSession(csrf);

        if (session.state === "REFRESH_REQUIRED") {
            await refreshSession(epoch, csrf);
        }

        assertCurrentSession(epoch, csrf);

        const result = await apiRequest<User>("/users/me");

        return result.data;
    } catch (error) {
        if (
            error instanceof SessionEndedError ||
            (
                error instanceof ApiError &&
                error.status === 401
            )
        ) {
            return null;
        }

        throw error;
    }
}

export async function updateProfile(
    input: UpdateProfileInput
): Promise<User> {
    const result = await apiRequest<User>("/users/me", {
        method: "PATCH",
        body: JSON.stringify(input),
    });

    return result.data;
}

export function loginWithGoogle(): void {
    window.location.assign(`${API_BASE}/auth/google`);
}

export async function logoutSession(): Promise<void> {
    const originalCsrf = readCsrfCookie();

    if (
        originalCsrf &&
        boundCsrf &&
        originalCsrf !== boundCsrf
    ) {
        endSession(false);
        throw new SessionEndedError();
    }

    const pendingRefresh = refreshFlight;

    // Prevent queued refreshes and protected request retries.
    endSession();

    // If refresh was already transmitted, wait for it to settle.
    // Do not abort a mutation which may already have committed.
    if (pendingRefresh) {
        await pendingRefresh.catch(() => undefined);
    }

    await withSessionLock(async () => {
        if (readCsrfCookie() !== originalCsrf) {
            throw new SessionEndedError();
        }

        await send<void>(
            "/auth/logout",
            {
                method: "POST",
            },
            true
        );
    });
}