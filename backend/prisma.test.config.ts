import "dotenv/config";
import { defineConfig, env } from "prisma/config";

const testDatabaseUrl = env("TEST_DATABASE_URL");

if (new URL(testDatabaseUrl).pathname !== "/rentloop_test") {
    throw new Error("Invalid test database");
}

export default defineConfig({
    schema: "prisma/schema.prisma",

    migrations: {
        path: "prisma/migrations"
    },

    datasource: {
        url: testDatabaseUrl
    }
});