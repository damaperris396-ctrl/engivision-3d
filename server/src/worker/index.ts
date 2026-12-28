import cron from "node-cron";

import { config } from "../config.js";
import { prisma } from "../db.js";
import { QUEUE_NAMES } from "../messaging.js";
import {
  handleCommentMonitor,
  handlePublish,
  handlePublishTick,
  handleVideoAssembly,
  registerJobs,
} from "./jobs.js";

/**
 * Roomify background worker.
 *
 * Runs:
 *  - BullMQ consumers for video-assembly and auto-post when Redis is available
 *  - node-cron ticks that (1) enqueue due scheduled posts every minute and
 *    (2) poll comments for published posts every 5–10 minutes
 */

export async function startWorker() {
  console.log("[roomify-worker] starting");

  // Redis-free path: register inline handlers so API-triggered jobs still run
  // inside the API process. The worker process additionally wires BullMQ.
  registerJobs();

  let bullStarted = false;
  try {
    const { Worker } = await import("bullmq");
    const { default: IORedis } = await import("ioredis");
    const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
    await connection.ping();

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
    bullStarted = true;
    console.log("[roomify-worker] BullMQ consumers online");
  } catch (error) {
    console.warn("[roomify-worker] Redis unavailable — running in cron-only mode", error);
  }

  // Cron: pick up due scheduled posts (autopilot or approved) every minute.
  cron.schedule(config.worker.publishTickCron, () => {
    handlePublishTick().catch((error) => console.error("[roomify-worker] publish tick failed", error));
  });

  // Cron: poll comments on published posts.
  cron.schedule(config.worker.commentPollCron, () => {
    handleCommentMonitor().catch((error) => console.error("[roomify-worker] comment poll failed", error));
  });

  console.log(
    `[roomify-worker] crons: publish="${config.worker.publishTickCron}" comments="${config.worker.commentPollCron}"`,
  );

  return {
    stop: async () => {
      if (bullStarted) {
        const { Queue } = await import("bullmq");
        const { default: IORedis } = await import("ioredis");
        const connection = new IORedis(config.redisUrl);
        for (const name of Object.values(QUEUE_NAMES)) {
          await new Queue(name, { connection }).close().catch(() => undefined);
        }
      }
      await prisma.$disconnect();
    },
  };
}

// Allow `npm run worker` to boot directly.
if (process.argv[1] && /worker[\\/]index\.(ts|js)$/.test(process.argv[1])) {
  startWorker().catch((error) => {
    console.error("[roomify-worker] fatal", error);
    process.exit(1);
  });
}
