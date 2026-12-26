import "dotenv/config";
import { randomBytes } from "node:crypto";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (
    !testDatabaseUrl ||
    new URL(testDatabaseUrl).pathname !== "/rentloop_test"
) {
    throw new Error("Tests require the isolated test database");
}

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = testDatabaseUrl;

process.env.ACCESS_TOKEN_SECRET = randomBytes(32).toString("hex");
process.env.CSRF_SECRET = randomBytes(32).toString("hex");
process.env.OAUTH_FLOW_SECRET = randomBytes(32).toString("hex");
process.env.VERIFICATION_SECRET = randomBytes(32).toString("hex");

// Automated tests must not access the real Cloudinary account.
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.CLOUDINARY_API_KEY = "";
process.env.CLOUDINARY_API_SECRET = "";