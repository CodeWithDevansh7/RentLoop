import type { Prisma } from "../generated/prisma/client.js";

export const TRANSACTION_OPTIONS = {
    isolationLevel: "ReadCommitted",
    maxWait: 2_000,
    timeout: 5_000
} as const;

export async function configureTransaction(
    tx: Prisma.TransactionClient
): Promise<void> {
    await tx.$executeRaw`
        SET LOCAL lock_timeout = '2s'
    `;

    await tx.$executeRaw`
        SET LOCAL statement_timeout = '4s'
    `;
}