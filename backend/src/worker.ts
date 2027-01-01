import prisma from "./db/prisma.js";

import {
    createConfiguredEmailProvider,
} from "./modules/email/email.service.js";

import {
    runWorkerLoop,
} from "./workers/scheduler.js";

const shutdown = new AbortController();

process.once("SIGINT", () => {
    shutdown.abort();
});

process.once("SIGTERM", () => {
    shutdown.abort();
});

async function main(): Promise<void> {
    try {
        const provider = createConfiguredEmailProvider();

        console.info("RentLoop background worker started");

        await runWorkerLoop(
            provider,
            shutdown.signal
        );

    } finally {
        await prisma.$disconnect();

        console.info("RentLoop background worker stopped");
    }
}

main().catch(() => {
    console.error("RentLoop background worker failed");

    process.exitCode = 1;
});