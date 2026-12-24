import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";

import app from "../../src/app.js";
import prisma from "../../src/db/prisma.js";

afterAll(async () => {
    await prisma.$disconnect();
});

describe("Application health", () => {
    it("returns a successful liveness response", async () => {
        const response = await request(app)
            .get("/health/live");

        expect(response.status).toBe(200);
        expect(response.body).toEqual({
            status: "ok"
        });
    });

    it("returns a successful database readiness response", async () => {
        const response = await request(app)
            .get("/health/ready");

        expect(response.status).toBe(200);
        expect(response.body).toEqual({
            status: "ready"
        });
    });

    it("returns a request ID and security headers", async () => {
        const response = await request(app)
            .get("/health/live");

        expect(response.headers["x-request-id"]).toBeDefined();
        expect(response.headers["x-content-type-options"]).toBe("nosniff");
        expect(response.headers["x-powered-by"]).toBeUndefined();
        expect(response.headers["cache-control"]).toBe("no-store");
    });

    it("returns a standardized 404 response", async () => {
        const response = await request(app)
            .get("/api/v1/invalid");

        expect(response.status).toBe(404);
        expect(response.body.success).toBe(false);
        expect(response.body.error.code).toBe("NOT_FOUND");

        expect(response.body.requestId).toBe(
            response.headers["x-request-id"]
        );
    });
});

describe("Database reference data", () => {
    it("contains the finalized marketplace categories", async () => {
        const categories = await prisma.category.count();

        expect(categories).toBe(7);
    });

    it("contains the initial college directory", async () => {
        const colleges = await prisma.college.count();

        expect(colleges).toBeGreaterThanOrEqual(5);
    });
});