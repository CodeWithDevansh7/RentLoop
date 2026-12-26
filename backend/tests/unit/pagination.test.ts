import { describe, expect, it } from "vitest";

import {
    getPaginationArgs,
    getPageResult,
} from "../../src/utils/pagination.js";

describe("getPaginationArgs", () => {
    it("calculates first page correctly", () => {
        expect(
            getPaginationArgs({
                page: 1,
                limit: 20,
            }),
        ).toEqual({
            skip: 0,
            take: 21,
        });
    });

    it("calculates subsequent pages correctly", () => {
        expect(
            getPaginationArgs({
                page: 3,
                limit: 20,
            }),
        ).toEqual({
            skip: 40,
            take: 21,
        });
    });
});

describe("getPageResult", () => {
    it("detects the next page", () => {
        expect(
            getPageResult(
                [1, 2, 3, 4],
                { page: 1, limit: 3 },
            ),
        ).toEqual({
            data: [1, 2, 3],
            meta: {
                page: 1,
                limit: 3,
                hasNext: true,
            },
        });
    });

    it("detects the last page", () => {
        expect(
            getPageResult(
                [1, 2, 3],
                { page: 1, limit: 3 },
            ),
        ).toEqual({
            data: [1, 2, 3],
            meta: {
                page: 1,
                limit: 3,
                hasNext: false,
            },
        });
    });

    it("handles empty results", () => {
        expect(
            getPageResult(
                [],
                { page: 5, limit: 20 },
            ),
        ).toEqual({
            data: [],
            meta: {
                page: 5,
                limit: 20,
                hasNext: false,
            },
        });
    });
});