import { Queue, Worker } from "bullmq";
import { PrismaClient } from "@prisma/client";
import type { FastifyBaseLogger } from "fastify";
export async function startMaintenance(
  db: PrismaClient,
  logger: FastifyBaseLogger,
) {
  const url = new URL(process.env.REDIS_URL!);
  const connection = {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password || undefined,
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };
  const queue = new Queue("queryforge-maintenance", { connection });
  const cleanup = async () => {
    const days = Math.max(1, Number(process.env.HISTORY_RETENTION_DAYS || 30));
    await db.queryHistory.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - days * 86400000) } },
    });
    await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  };
  const worker = new Worker("queryforge-maintenance", cleanup, {
    connection,
    concurrency: 1,
  });
  worker.on("failed", (_job, error) =>
    logger.error({ message: error.message }, "Maintenance job failed"),
  );
  worker.on("error", (error) =>
    logger.error({ message: error.message }, "Maintenance worker error"),
  );
  await queue.upsertJobScheduler(
    "hourly-retention",
    { every: 3600000 },
    { name: "retention", opts: { removeOnComplete: 10, removeOnFail: 20 } },
  );
  return async () => {
    await worker.close();
    await queue.close();
  };
}
