import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";

export const requestContext: RequestHandler = (req, res, next) => {
    const requestId = randomUUID();
    const startedAt = performance.now();

    res.locals.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);

    res.on("finish", () => {
        console.info({
            requestId,
            method: req.method,
            route: typeof req.route?.path === "string"
                ? req.route.path
                : "unmatched",
            statusCode: res.statusCode,
            durationMs: Math.round(performance.now() - startedAt)
        });
    });

    next();
};