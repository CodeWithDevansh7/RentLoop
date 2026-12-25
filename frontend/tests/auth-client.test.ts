import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from "vitest";

const CSRF = `${"a".repeat(43)}.${"b".repeat(43)}`;

const user = {
    id: "user-1",
    name: "Test User",
    email: "test@example.com",
    onboarded: true,
};

function success(data: unknown) {
    return Response.json({
        success: true,
        data,
    });
}

function failure(status: number, code: string) {
    return Response.json(
        {
            success: false,
            error: {
                code,
                message: code,
            },
        },
        { status }
    );
}

describe("Frontend authentication client", () => {
    beforeEach(() => {
        vi.resetModules();

        vi.stubGlobal("document", {
            cookie: `rl_csrf=${CSRF}`,
        });

        vi.stubGlobal("navigator", {});
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("restores a valid session without refreshing", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(
                success({
                    state: "AUTHENTICATED",
                })
            )
            .mockResolvedValueOnce(success(user));

        vi.stubGlobal("fetch", fetchMock);

        const { restoreSession } = await import(
            "../src/features/auth/auth-client"
        );

        expect(await restoreSession()).toEqual(user);

        expect(fetchMock).toHaveBeenCalledTimes(2);

        expect(fetchMock.mock.calls[0][0]).toBe(
            "/api/v1/auth/session"
        );

        expect(fetchMock.mock.calls[1][0]).toBe(
            "/api/v1/users/me"
        );
    });

    it("coalesces concurrent refresh requests", async () => {
        let refreshed = false;
        let refreshCount = 0;

        const fetchMock = vi.fn(async (input: unknown) => {
            const path = String(input);

            if (path === "/api/v1/auth/session") {
                return success({
                    state: refreshed
                        ? "AUTHENTICATED"
                        : "REFRESH_REQUIRED",
                });
            }

            if (path === "/api/v1/auth/refresh") {
                refreshCount++;
                refreshed = true;

                return success({});
            }

            if (path === "/api/v1/users/me") {
                return refreshed
                    ? success(user)
                    : failure(401, "ACCESS_TOKEN_EXPIRED");
            }

            throw new Error("Unexpected endpoint");
        });

        vi.stubGlobal("fetch", fetchMock);

        const { apiRequest } = await import(
            "../src/features/auth/auth-client"
        );

        const results = await Promise.all([
            apiRequest("/users/me"),
            apiRequest("/users/me"),
            apiRequest("/users/me"),
        ]);

        expect(refreshCount).toBe(1);

        expect(results.every(
            (result) => result.success
        )).toBe(true);
    });

    it("does not refresh after a forbidden response", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValue(
                failure(403, "FORBIDDEN")
            );

        vi.stubGlobal("fetch", fetchMock);

        const { apiRequest } = await import(
            "../src/features/auth/auth-client"
        );

        await expect(
            apiRequest("/users/me")
        ).rejects.toMatchObject({
            status: 403,
            code: "FORBIDDEN",
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("does not retry an unsuccessful refresh", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(
                failure(401, "ACCESS_TOKEN_EXPIRED")
            )
            .mockResolvedValueOnce(
                success({
                    state: "REFRESH_REQUIRED",
                })
            )
            .mockRejectedValueOnce(
                new TypeError("Network failure")
            );

        vi.stubGlobal("fetch", fetchMock);

        const {
            apiRequest,
            SessionEndedError,
        } = await import(
            "../src/features/auth/auth-client"
        );

        await expect(
            apiRequest("/users/me")
        ).rejects.toBeInstanceOf(SessionEndedError);

        await expect(
            apiRequest("/users/me")
        ).rejects.toBeInstanceOf(SessionEndedError);

        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("does not refresh an invalid session", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValue(
                failure(401, "INVALID_SESSION")
            );

        vi.stubGlobal("fetch", fetchMock);

        const {
            apiRequest,
            SessionEndedError,
        } = await import(
            "../src/features/auth/auth-client"
        );

        await expect(
            apiRequest("/users/me")
        ).rejects.toBeInstanceOf(SessionEndedError);

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("includes the CSRF header during logout", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValue(
                new Response(null, { status: 204 })
            );

        vi.stubGlobal("fetch", fetchMock);

        const { logoutSession } = await import(
            "../src/features/auth/auth-client"
        );

        await logoutSession();

        const [path, options] = fetchMock.mock.calls[0];

        expect(path).toBe("/api/v1/auth/logout");

        expect(options.method).toBe("POST");

        expect(options.credentials).toBe("same-origin");

        expect(
            new Headers(options.headers).get("X-CSRF-Token")
        ).toBe(CSRF);
    });

    it("does not refresh when a missing access token belongs to an invalid session", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(
                failure(401, "AUTH_REQUIRED")
            )
            .mockResolvedValueOnce(
                failure(401, "INVALID_SESSION")
            );

        vi.stubGlobal("fetch", fetchMock);

        const {
            apiRequest,
            SessionEndedError,
        } = await import(
            "../src/features/auth/auth-client"
        );

        await expect(
            apiRequest("/users/me")
        ).rejects.toBeInstanceOf(SessionEndedError);

        expect(fetchMock).toHaveBeenCalledTimes(2);

        expect(fetchMock.mock.calls[1][0]).toBe(
            "/api/v1/auth/session"
        );

        expect(fetchMock.mock.calls.some(
            ([path]) => path === "/api/v1/auth/refresh"
        )).toBe(false);
    });

    it("rejects protected requests after the browser session changes", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValue(success(user));

        vi.stubGlobal("fetch", fetchMock);

        const {
            apiRequest,
            SessionEndedError,
        } = await import(
            "../src/features/auth/auth-client"
        );

        await apiRequest("/users/me");

        const differentCsrf =
            `${"c".repeat(43)}.${"d".repeat(43)}`;

        document.cookie = `rl_csrf=${differentCsrf}`;

        await expect(
            apiRequest("/users/me", {
                method: "PATCH",
                body: JSON.stringify({
                    department: "Computer Science",
                }),
            })
        ).rejects.toBeInstanceOf(SessionEndedError);

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});