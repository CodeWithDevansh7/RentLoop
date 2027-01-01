import type { RequestHandler } from "express";

import {
    getAuthContext,
} from "../auth/middleware/authenticate.middleware.js";

import { getDashboard } from "./dashboard.service.js";

export const getDashboardController: RequestHandler =
    async (_req, res) => {
        const { userId } = getAuthContext(res);

        const data = await getDashboard(userId);

        res.status(200).json({
            success: true,
            data,
        });
    };