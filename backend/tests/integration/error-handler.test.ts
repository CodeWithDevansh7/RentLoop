import express from "express";
import request from "supertest";
import { describe, it, expect } from "vitest";

import { requestContext } from
    "../../src/middleware/request-context.js";

import { errorHandler } from
    "../../src/middleware/error-handler.js";

describe("Centralized error handling", () => {
    it("maps temporary database errors to a sanitized 503 response", async () => {
        const app = express();

        app.use(requestContext);

        app.get("/test", (_req, _res, next) => {
            next(
                Object.assign(
                    new Error("Sensitive database error message"),
                    {
                        code: "P2024",
                    }
                )
            );
        });

        app.use(errorHandler);

        const response = await request(app).get("/test");

        expect(response.status).toBe(503);

        expect(response.body).toEqual({
            success: false,
            error: {
                code: "TEMPORARILY_UNAVAILABLE",
                message: "Service temporarily unavailable.",
            },
            requestId: expect.any(String),
        });

        expect(JSON.stringify(response.body)).not.toContain(
            "Sensitive database error message"
        );

        expect(response.body.requestId).toBe(
            response.headers["x-request-id"]
        );
    });
});