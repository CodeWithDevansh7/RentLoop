import express from "express";
import request from "supertest";

import { describe, expect, it } from "vitest";

import type {
    ErrorRequestHandler,
} from "express";

import {
    withListingMultipart,
} from "../../../src/modules/listings/listing.multipart.js";

import {
    AppError,
} from "../../../src/utils/app-error.js";

const app = express();

app.post(
    "/upload",
    withListingMultipart(
        async (_req, res, payload) => {
            res.status(200).json({
                data: payload.data,
                fileCount: payload.files.length,
            });
        },
    ),
);

const testErrorHandler: ErrorRequestHandler = (
    error,
    _req,
    res,
    _next,
) => {
    if (error instanceof AppError) {
        res.status(error.statusCode).json({
            code: error.code,
        });

        return;
    }

    res.status(500).json({
        code: "INTERNAL_ERROR",
    });
};

app.use(testErrorHandler);

describe("Listing multipart parser", () => {
    it("accepts metadata and an image file", async () => {
        const response = await request(app)
            .post("/upload")
            .field("data", JSON.stringify({
                title: "Calculator",
            }))
            .attach(
                "images",
                Buffer.from("test bytes"),
                {
                    filename: "image.jpg",
                    contentType: "image/jpeg",
                },
            );

        expect(response.status).toBe(200);
        expect(response.body.fileCount).toBe(1);
    });

    it("accepts a retain-only gallery request", async () => {
        const response = await request(app)
            .post("/upload")
            .field(
                "data",
                JSON.stringify({ order: [] }),
            );

        expect(response.status).toBe(200);
        expect(response.body.fileCount).toBe(0);
    });

    it("rejects unsupported content types", async () => {
        const response = await request(app)
            .post("/upload")
            .send({ title: "Calculator" });

        expect(response.status).toBe(415);
    });

    it("rejects malformed metadata JSON", async () => {
        const response = await request(app)
            .post("/upload")
            .field("data", "{invalid");

        expect(response.status).toBe(400);
    });

    it("rejects duplicate data fields", async () => {
        const response = await request(app)
            .post("/upload")
            .field("data", "{}")
            .field("data", "{}");

        expect(response.status).toBe(400);
    });

    it("rejects unsupported image MIME types", async () => {
        const response = await request(app)
            .post("/upload")
            .field("data", "{}")
            .attach(
                "images",
                Buffer.from("invalid"),
                {
                    filename: "image.svg",
                    contentType: "image/svg+xml",
                },
            );

        expect(response.status).toBe(415);
    });

    it("rejects oversized images", async () => {
        const response = await request(app)
            .post("/upload")
            .field("data", "{}")
            .attach(
                "images",
                Buffer.alloc(5 * 1024 * 1024 + 1),
                {
                    filename: "large.jpg",
                    contentType: "image/jpeg",
                },
            );

        expect(response.status).toBe(413);
    });

    it("rejects more than five files", async () => {
        const req = request(app)
            .post("/upload")
            .field("data", "{}");

        for (let i = 0; i < 6; i++) {
            req.attach(
                "images",
                Buffer.from("test bytes"),
                {
                    filename: `image${i}.jpg`,
                    contentType: "image/jpeg",
                },
            );
        }

        const response = await req;

        expect(response.status).toBe(413);
    });
});