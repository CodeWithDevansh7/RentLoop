import app from "./app.js";
import { env } from "./config/env.js";
import prisma from "./db/prisma.js";

const server = app.listen(env.PORT, (error) => {
    if (error) {
        throw error;
    }

    console.log(
        `RentLoop backend running on port ${env.PORT}`
    );
});

let shuttingDown = false;

async function shutdown(): Promise<void> {
    if (shuttingDown) return;

    shuttingDown = true;

    console.info("RentLoop backend shutting down");

    const timeout = setTimeout(() => {
        console.error("Graceful shutdown timed out");
        process.exit(1);
    }, 25000);

    try {
        await new Promise<void>((resolve, reject) => {
            server.close(error => {
                if (error) reject(error);
                else resolve();
            });
        });

        await prisma.$disconnect();

        console.info("RentLoop backend stopped");
    } catch {
        console.error("RentLoop backend shutdown failed");
        process.exit(1);
    } finally {
        clearTimeout(timeout);
    }
}

process.on("SIGINT", () => {
    void shutdown();
});

process.on("SIGTERM", () => {
    void shutdown();
});