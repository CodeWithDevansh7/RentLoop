import {
    setTimeout as sleep,
} from "node:timers/promises";

import type {
    EmailProvider,
} from "../modules/email/email.types.js";

import {
    processNextNotification,
} from "../modules/notifications/outbox.service.js";

import {
    markExpiredClaimsUncertain,
} from "../modules/notifications/outbox.repository.js";

import {
    runBookingExpiryJob,
    runReturnReminderJob,
    cleanupExpiredSessions,
} from "./jobs.js";

const TICK_INTERVAL_MS = 60_000;
const MAX_NOTIFICATIONS_PER_TICK = 20;

// ====================
// Bounded outbox processing
// ====================

async function processNotifications(
    provider: EmailProvider,
    signal: AbortSignal,
): Promise<number> {
    let processed = 0;

    while (
        processed < MAX_NOTIFICATIONS_PER_TICK &&
        !signal.aborted
    ) {
        const found = await processNextNotification(
            provider
        );

        if (!found) {
            break;
        }

        processed++;
    }

    return processed;
}

// ====================
// Job failure isolation
// ====================

async function runJob(
    name: string,
    job: () => Promise<number>,
    signal: AbortSignal,
): Promise<void> {
    if (signal.aborted) {
        return;
    }

    const startedAt = performance.now();

    try {
        const count = await job();

        if (count > 0) {
            console.info(
                `[Worker] ${name}`,
                {
                    count,
                    durationMs: Math.round(
                        performance.now() - startedAt
                    ),
                }
            );
        }

    } catch {
        console.error(
            `[Worker] ${name} failed`
        );
    }
}

// ====================
// Single worker tick
// ====================

export async function runWorkerTick(
    provider: EmailProvider,
    signal: AbortSignal,
): Promise<void> {
    await runJob(
        "Booking expiry",
        () => runBookingExpiryJob(signal),
        signal
    );

    await runJob(
        "Return reminders",
        () => runReturnReminderJob(signal),
        signal
    );

    await runJob(
        "Expired session cleanup",
        () => cleanupExpiredSessions(),
        signal
    );

    await runJob(
        "Expired outbox claims",
        () => markExpiredClaimsUncertain(),
        signal
    );

    await runJob(
        "Notification processing",
        () => processNotifications(provider, signal),
        signal
    );
}

// ====================
// Nonoverlapping scheduler
// ====================

export async function runWorkerLoop(
    provider: EmailProvider,
    signal: AbortSignal,
): Promise<void> {
    while (!signal.aborted) {
        await runWorkerTick(provider, signal);

        if (signal.aborted) {
            break;
        }

        try {
            await sleep(
                TICK_INTERVAL_MS,
                undefined,
                { signal }
            );
        } catch (error) {
            if (signal.aborted) {
                break;
            }

            throw error;
        }
    }
}