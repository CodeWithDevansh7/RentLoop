import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import { getDashboardSummary } from "../../src/features/dashboard/dashboard-api";
import type { DashboardSummaryData } from "../../src/features/dashboard/analytics-utils";

const CSRF = `${"a".repeat(43)}.${"b".repeat(43)}`;

const sampleSummary: DashboardSummaryData = {
    listingCounts: {
        published: 2,
        paused: 1,
        archived: 0,
    },
    incoming: {
        pending: 1,
        confirmed: 1,
        active: 1,
        overdue: 1,
        completed: 3,
        cancelled: 0,
        rejected: 1,
        expired: 0,
        history: 4,
    },
    outgoing: {
        pending: 0,
        confirmed: 1,
        active: 0,
        overdue: 0,
        completed: 2,
        cancelled: 1,
        rejected: 0,
        expired: 1,
        history: 4,
    },
    asOf: "2027-01-01T10:00:00.000Z",
};

const fetchMock = vi.fn<typeof fetch>();

describe("Dashboard summary API client", () => {
    beforeEach(() => {
        fetchMock.mockReset();
        vi.stubGlobal("document", { cookie: `rl_csrf=${CSRF}` });
        vi.stubGlobal("navigator", {});
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("fetches GET /api/v1/dashboard with same-origin credentials and AbortSignal", async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json({
                success: true,
                data: sampleSummary,
            })
        );

        const controller = new AbortController();
        const result = await getDashboardSummary(controller.signal);

        expect(result.data).toEqual(sampleSummary);
        expect(fetchMock).toHaveBeenCalledWith(
            "/api/v1/dashboard",
            expect.objectContaining({
                method: "GET",
                credentials: "same-origin",
                cache: "no-store",
                signal: controller.signal,
            })
        );
    });

    it("propagates API errors without retrying GET /dashboard", async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json(
                {
                    success: false,
                    error: {
                        code: "TEMPORARILY_UNAVAILABLE",
                        message: "Database unavailable",
                    },
                },
                { status: 503 }
            )
        );

        await expect(getDashboardSummary()).rejects.toMatchObject({
            status: 503,
            code: "TEMPORARILY_UNAVAILABLE",
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});
