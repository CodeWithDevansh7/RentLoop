import { apiRequest } from "../auth/auth-client";
import type { ApiSuccess } from "../auth/auth.types";
import type { DashboardSummaryData } from "./analytics-utils";

export function getDashboardSummary(
    signal?: AbortSignal
): Promise<ApiSuccess<DashboardSummaryData>> {
    return apiRequest<DashboardSummaryData>("/dashboard", { signal });
}
