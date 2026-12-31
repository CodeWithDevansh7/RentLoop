import { describe, it, expect } from "vitest";

import {
    HOW_IT_WORKS_STEPS,
    LANDING_BENEFITS,
    LANDING_CATEGORIES,
    LENDER_HIGHLIGHTS,
    SHOWCASE_SLIDES,
} from "../../src/features/landing/landing-content";

describe("Landing page content", () => {
    it("matches the 7 seeded category slugs with local webp image assets", () => {
        expect(LANDING_CATEGORIES.map((c) => c.slug)).toEqual([
            "books-study",
            "calculators-instruments",
            "electronics-accessories",
            "project-lab",
            "cameras-photography",
            "sports",
            "others",
        ]);

        for (const category of LANDING_CATEGORIES) {
            expect(category.imageSrc).toMatch(/^\/images\/landing\/.+\.webp$/);
            expect(category.imageAlt.length).toBeGreaterThan(0);
        }
    });

    it("defines the 4-step rental lifecycle, 3 benefits, and 3 lender highlights", () => {
        expect(HOW_IT_WORKS_STEPS.map((s) => s.title)).toEqual([
            "Discover",
            "Request",
            "Exchange",
            "Return",
        ]);
        expect(LANDING_BENEFITS).toHaveLength(3);
        expect(LENDER_HIGHLIGHTS).toHaveLength(3);
    });

    it("defines unique showcase slide IDs and accessible alt text", () => {
        const ids = SHOWCASE_SLIDES.map((s) => s.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const slide of SHOWCASE_SLIDES) {
            expect(slide.imageAlt.length).toBeGreaterThan(0);
        }
    });
});
