import prisma from "./db/prisma.js";

import {
    createConfiguredEmailProvider,
} from "./modules/email/email.service.js";

import {
    runWorkerLoop,
    runWorkerTick,
} from "./workers/scheduler.js";

const shutdown = new AbortController();
const runOnce = process.argv.includes("--once");

process.once("SIGINT", () => {
    shutdown.abort();
});

process.once("SIGTERM", () => {
    shutdown.abort();
});

async function main(): Promise<void> {
    try {
        const provider = createConfiguredEmailProvider();

        if (runOnce) {
            console.info("RentLoop background worker tick started");

            await runWorkerTick(
                provider,
                shutdown.signal
            );
        } else {
            console.info("RentLoop background worker started");

            await runWorkerLoop(
                provider,
                shutdown.signal
            );
        }

    } finally {
        await prisma.$disconnect();

        console.info("RentLoop background worker stopped");
    }
}

main().catch(() => {
    console.error("RentLoop background worker failed");

    process.exitCode = 1;
});