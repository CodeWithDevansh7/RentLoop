import { describe, it, expect } from "vitest";

import { isTemporaryDatabaseError } from
    "../../src/utils/database-error.js";

describe("Database error classification", () => {
    it("recognizes database connection failures", () => {
        expect(
            isTemporaryDatabaseError({ code: "P1001" })
        ).toBe(true);
    });

    it("recognizes transaction failures", () => {
        expect(
            isTemporaryDatabaseError({ code: "P2028" })
        ).toBe(true);
    });

    it("recognizes deadlocks", () => {
        expect(
            isTemporaryDatabaseError({ code: "P2034" })
        ).toBe(true);
    });

    it("recognizes PostgreSQL lock timeouts", () => {
        expect(
            isTemporaryDatabaseError({
                code: "55P03"
            })
        ).toBe(true);
    });

    it("recognizes adapter-wrapped PostgreSQL errors", () => {
        expect(
            isTemporaryDatabaseError({
                code: "P2010",
                meta: {
                    driverAdapterError: {
                        cause: {
                            originalCode: "55P03"
                        }
                    }
                }
            })
        ).toBe(true);
    });

    it("does not classify uniqueness violations as temporary", () => {
        expect(
            isTemporaryDatabaseError({ code: "P2002" })
        ).toBe(false);
    });

    it("does not classify programming errors as temporary", () => {
        expect(
            isTemporaryDatabaseError(
                new TypeError("Unexpected value")
            )
        ).toBe(false);
    });
});