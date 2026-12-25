import express from "express";
import request from "supertest";
import { describe, it, expect } from "vitest";

import { createRateLimiter } from
    "../../src/middleware/rate-limit.js";

import { requestContext } from
    "../../src/middleware/request-context.js";

import { errorHandler } from
    "../../src/middleware/error-handler.js";

describe("HTTP rate limiting", () => {
    it("returns a standardized 429 with Retry-After", async () => {
        const app = express();

        app.use(requestContext);

        app.use(createRateLimiter({
            windowMs: 60_000,
            limit: 2
        }));

        app.get("/test", (_req, res) => {
            res.status(200).json({ success: true });
        });

        app.use(errorHandler);

        expect(
            (await request(app).get("/test")).status
        ).toBe(200);

        expect(
            (await request(app).get("/test")).status
        ).toBe(200);

        const response = await request(app).get("/test");

        expect(response.status).toBe(429);

        expect(response.body).toMatchObject({
            success: false,
            error: {
                code: "RATE_LIMITED"
            }
        });

        expect(response.body.requestId).toBeDefined();

        expect(
            Number(response.headers["retry-after"])
        ).toBeGreaterThan(0);
    });
});