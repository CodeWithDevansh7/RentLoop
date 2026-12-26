import { describe, it, expect } from "vitest";
import request from "supertest";

import app from "../../../src/app.js";

const listingId =
    "550e8400-e29b-41d4-a716-446655440000";

describe("Listing route authentication", () => {
    it("rejects unauthenticated listing creation", async () => {
        const response = await request(app)
            .post("/api/v1/listings");

        expect(response.status).toBe(401);
    });

    it("rejects unauthenticated metadata updates", async () => {
        const response = await request(app)
            .patch(`/api/v1/listings/${listingId}`)
            .send({
                title: "Unauthorized title",
            });

        expect(response.status).toBe(401);
    });

    it("rejects unauthenticated gallery replacement", async () => {
        const response = await request(app)
            .put(`/api/v1/listings/${listingId}/images`);

        expect(response.status).toBe(401);
    });
});