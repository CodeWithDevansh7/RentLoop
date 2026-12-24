import { Router } from "express";
import prisma from "../db/prisma.js";

const router = Router();

router.get("/live", (_req, res) => {
    res.status(200).json({
        status: "ok"
    });
});

router.get("/ready", async (_req, res) => {
    try {
        const ready = await prisma.$transaction(
            async (tx) => {
                await tx.$queryRaw`
                    SELECT set_config(
                        'statement_timeout', '1000', true
                    )
                `;

                const rows = await tx.$queryRaw<{ ready: boolean }[]>`
                    SELECT (
                        SELECT COUNT(DISTINCT migration_name) = 2
                        FROM public."_prisma_migrations"
                        WHERE migration_name IN (
                            '0_init',
                            '1_seed_colleges'
                        )
                        AND finished_at IS NOT NULL
                        AND rolled_back_at IS NULL
                    )
                    AND NOT EXISTS (
                        SELECT 1
                        FROM public."_prisma_migrations"
                        WHERE finished_at IS NULL
                        AND rolled_back_at IS NULL
                    ) AS ready
                `;

                return rows[0]?.ready === true;
            },
            {
                maxWait: 1000,
                timeout: 2000
            }
        );

        res.status(ready ? 200 : 503).json({
            status: ready ? "ready" : "not_ready"
        });
    } catch {
        res.status(503).json({
            status: "not_ready"
        });
    }
});

export default router;