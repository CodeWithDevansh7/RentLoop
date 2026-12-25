import {
    describe,
    it,
    expect,
    beforeEach,
    afterEach,
    vi
} from "vitest";

import { BoundedRateLimitStore } from
    "../../src/utils/bounded-rate-limit-store.js";

describe("BoundedRateLimitStore", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("increments requests for the same key", () => {
        const store = new BoundedRateLimitStore(60_000, 3);

        expect(store.increment("client-a").totalHits).toBe(1);
        expect(store.increment("client-a").totalHits).toBe(2);
        expect(store.increment("client-a").totalHits).toBe(3);
    });

    it("maintains independent client counters", () => {
        const store = new BoundedRateLimitStore(60_000, 3);

        store.increment("client-a");
        store.increment("client-a");

        expect(store.increment("client-b").totalHits).toBe(1);
    });

    it("resets counters after the window expires", () => {
        const store = new BoundedRateLimitStore(60_000, 3);

        store.increment("client-a");
        store.increment("client-a");

        vi.advanceTimersByTime(60_000);

        expect(store.increment("client-a").totalHits).toBe(1);
    });

    it("rejects new keys when capacity is exhausted", () => {
        const store = new BoundedRateLimitStore(
            60_000,
            3,
            2
        );

        store.increment("client-a");
        store.increment("client-b");

        expect(store.increment("client-c").totalHits).toBe(4);
    });

    it("does not evict active counters when full", () => {
        const store = new BoundedRateLimitStore(
            60_000,
            3,
            1
        );

        store.increment("client-a");
        store.increment("client-a");

        store.increment("client-b");

        expect(store.increment("client-a").totalHits).toBe(3);
    });

    it("accepts new keys after expired entries are removed", () => {
        const store = new BoundedRateLimitStore(
            60_000,
            3,
            1
        );

        store.increment("client-a");

        vi.advanceTimersByTime(60_000);

        expect(store.increment("client-b").totalHits).toBe(1);
    });

    it("supports resetting individual counters", () => {
        const store = new BoundedRateLimitStore(60_000, 3);

        store.increment("client-a");
        store.increment("client-a");

        store.resetKey("client-a");

        expect(store.increment("client-a").totalHits).toBe(1);
    });
});