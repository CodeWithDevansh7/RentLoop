import type { Store } from "express-rate-limit";

interface Entry {
    totalHits: number;
    resetAt: number;
}

export class BoundedRateLimitStore implements Store {
    readonly localKeys = true;

    private readonly entries = new Map<string, Entry>();
    private nextSweepAt = 0;

    constructor(
        private readonly windowMs: number,
        private readonly limit: number,
        private readonly maxKeys = 10_000
    ) {}

    private removeExpiredEntries(now: number): void {
        if (now < this.nextSweepAt) {
            return;
        }

        for (const [key, entry] of this.entries) {
            if (entry.resetAt <= now) {
                this.entries.delete(key);
            }
        }

        this.nextSweepAt = now + 5_000;
    }

    increment(key: string) {
        const now = Date.now();

        this.removeExpiredEntries(now);

        let entry = this.entries.get(key);

        if (entry && entry.resetAt <= now) {
            this.entries.delete(key);
            entry = undefined;
        }

        if (!entry) {
            if (this.entries.size >= this.maxKeys) {
                return {
                    totalHits: this.limit + 1,
                    resetTime: new Date(this.nextSweepAt)
                };
            }

            entry = {
                totalHits: 0,
                resetAt: now + this.windowMs
            };

            this.entries.set(key, entry);
        }

        entry.totalHits++;

        return {
            totalHits: entry.totalHits,
            resetTime: new Date(entry.resetAt)
        };
    }

    decrement(key: string): void {
        const entry = this.entries.get(key);

        if (entry && entry.totalHits > 0) {
            entry.totalHits--;
        }
    }

    resetKey(key: string): void {
        this.entries.delete(key);
    }

    resetAll(): void {
        this.entries.clear();
        this.nextSweepAt = 0;
    }
}