
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

import { env } from "../config/env.js";

const adapter = new PrismaPg({
    connectionString: env.DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000
});

const prisma = new PrismaClient({
    adapter,
    transactionOptions: {
        maxWait: 5000,
        timeout: 10000
    }
});

export default prisma;