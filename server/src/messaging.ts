import type { Queue } from "bullmq";

import { getQueueConnection, QUEUE_NAMES } from "./redis.js";

export { QUEUE_NAMES };

/**
 * BullMQ enqueue wrapper. All heavy work (AI render processing, FFmpeg video
 * assembly, scheduled publishing, comment polling, storage cleanup) is pushed
 * to Redis-backed queues and executed by dedicated worker processes.
 *
 * When Redis is unavailable in local dev, jobs fall back to in-process handlers
 * registered via `registerInlineHandler`.
 */

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];
export type JobHandler = (name: string, data: Record<string, unknown>) => Promise<void>;

const inlineHandlers = new Map<QueueName, JobHandler>();
const queues = new Map<QueueName, Queue>();

export function registerInlineHandler(queueName: QueueName, handler: JobHandler) {
  inlineHandlers.set(queueName, handler);
}

async function getQueue(queueName: QueueName): Promise<Queue | null> {
  const existing = queues.get(queueName);
  if (existing) return existing;
  const connection = getQueueConnection();
  if (!connection) return null;
  try {
    const { Queue: BullQueue } = await import("bullmq");
    const queue = new BullQueue(queueName, { connection });
    queues.set(queueName, queue);
    return queue;
  } catch {
    return null;
  }
}

export async function enqueue(
  queueName: QueueName,
  name: string,
  data: Record<string, unknown>,
): Promise<"queued" | "inline"> {
  try {
    const queue = await getQueue(queueName);
    if (queue) {
      await queue.add(name, data, {
        removeOnComplete: 200,
        removeOnFail: 200,
        attempts: 3,
        backoff: { type: "exponential", delay: 10_000 },
      });
      return "queued";
    }
  } catch {
    // Redis queue unavailable — fall through to inline execution.
  }

  const handler = inlineHandlers.get(queueName);
  if (!handler) throw new Error(`No worker available for queue ${queueName}`);
  setImmediate(() => {
    handler(name, data).catch((error) => {
      console.error(`[roomify] inline job ${queueName}:${name} failed`, error);
    });
  });
  return "inline";
}
