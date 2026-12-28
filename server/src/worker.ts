import cron from "node-cron";

import { config } from "./config.js";
import { prisma } from "./db.js";
import { getQueueConnection, QUEUE_NAMES } from "./redis.js";
import {
  handleCommentMonitor,
  handlePublish,
  handlePublishTick,
  handleStorageCleanup,
  handleVideoAssembly,
  registerJobs,
} from "./worker/jobs.js";
import { registerAutonomousWorker } from "./workers/autonomousWorker.js";

/**
 * Dedicated background worker process (scales independently of the API).
 *
 * Consumes Redis-backed BullMQ queues:
 *   - video-assembly   → 9:16 FFmpeg render + caption burn-in
 *   - auto-post        → platform publishing + pinned first comment
 *   - auto-comment     → comment polling + auto-replies
 *   - storage-cleanup  → project/account media deletion
 *
 * and runs node-cron ticks for the scheduler + comment monitor.
 * Run multiple replicas (worker-1, worker-2) — BullMQ guarantees each job is
 * processed by exactly one worker.
 */

export async function startWorker() {
  console.log(`[roomify-worker] starting (pid ${process.pid})`);
  registerJobs();

  const connection = getQueueConnection();
  let bullStarted = false;

  if (connection) {
    try {
      await connection.ping();
      const { Worker } = await import("bullmq");

      new Worker(
        QUEUE_NAMES.video,
        async (job) => {
          if (job.name === "assemble") await handleVideoAssembly(String(job.data.videoId));
        },
        { connection, concurrency: 1 },
      );
      new Worker(
        QUEUE_NAMES.publish,
        async (job) => {
          if (job.name === "publish") await handlePublish(String(job.data.postId));
        },
        { connection, concurrency: 2 },
      );
      new Worker(
        QUEUE_NAMES.comments,
        async () => {
          await handleCommentMonitor();
        },
        { connection, concurrency: 1 },
      );
      new Worker(
        QUEUE_NAMES.cleanup,
        async (job) => {
          const keys = Array.isArray(job.data?.keys) ? (job.data.keys as string[]) : [];
          await handleStorageCleanup(keys);
        },
        { connection, concurrency: 4 },
      );

      bullStarted = true;
      console.log("[roomify-worker] BullMQ consumers online");
    } catch (error) {
      console.warn("[roomify-worker] Redis unavailable — running in cron-only mode", error);
    }
  } else {
    console.warn("[roomify-worker] Redis unavailable — running in cron-only mode");
  }

  cron.schedule(config.worker.publishTickCron, () => {
    handlePublishTick().catch((error) => console.error("[roomify-worker] publish tick failed", error));
  });
  cron.schedule(config.worker.commentPollCron, () => {
    handleCommentMonitor().catch((error) => console.error("[roomify-worker] comment poll failed", error));
  });

  console.log(
    `[roomify-worker] crons publish="${config.worker.publishTickCron}" comments="${config.worker.commentPollCron}" bull=${bullStarted}`,
  );

  // Autonomous content + drip-comment engine + midnight AI quota reset.
  if (process.env.ROOMIFY_DISABLE_AUTONOMOUS !== "1") {
    registerAutonomousWorker();
  }

  const shutdown = async () => {
    cron.getTasks().forEach((task) => task.stop());
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

startWorker().catch((error) => {
  console.error("[roomify-worker] fatal", error);
  process.exit(1);
});
