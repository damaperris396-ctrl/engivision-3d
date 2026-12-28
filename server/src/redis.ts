import IORedis from "ioredis";

import { config } from "./config.js";

/**
 * Shared Redis connection used for: caching, session store, rate limiting,
 * and BullMQ queue backing. A single lazy connection is reused across the process.
 *
 * The API is stateless: every replica talks to the same Redis, so sessions,
 * rate-limit counters and cached queries are consistent behind the load balancer.
 */

type Connection = IORedis;

let sharedConnection: Connection | null = null;
let redisUnavailable = false;

export function getRedis(): Connection | null {
  if (sharedConnection) return sharedConnection;
  if (redisUnavailable) return null;
  try {
    sharedConnection = new IORedis(config.redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: (times) => (times > 3 ? null : Math.min(times * 200, 1000)),
    });
    sharedConnection.on("error", () => {
      // Swallow — callers degrade gracefully when Redis is down.
    });
    void sharedConnection.connect().catch(() => {
      redisUnavailable = true;
    });
    return sharedConnection;
  } catch {
    redisUnavailable = true;
    return null;
  }
}

/** Separate connection for BullMQ (bullmq requires `maxRetriesPerRequest: null`). */
export function getQueueConnection(): Connection | null {
  return getRedis();
}

/* -------------------------------------------------------------------------- */
/*  Cache helpers                                                             */
/* -------------------------------------------------------------------------- */

export const QUEUE_NAMES = {
  video: "video-assembly",
  publish: "auto-post",
  comments: "auto-comment",
  render: "ai-render",
  cleanup: "storage-cleanup",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const CACHE_PREFIX = {
  gallery: "panda-draft:cache:gallery:",
  aiModels: "panda-draft:cache:aimodels",
  platformDefs: "panda-draft:cache:platforms",
  publicSettings: "panda-draft:cache:public-settings",
  siteSettings: "panda-draft:cache:site-settings",
  aiPresetsPublic: "panda-draft:cache:ai-presets-public",
  paymentGateways: "panda-draft:cache:payment-gateways",
  pricingPlans: "panda-draft:cache:pricing-plans",
  blockedKeywords: "panda-draft:cache:blocked-keywords",
  ipBlocks: "panda-draft:cache:ip-blocks",
} as const;

export async function cacheGet<T>(key: string): Promise<T | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const raw = await redis.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch {
    // ignore cache write failures
  }
}

export async function cacheDel(...keys: string[]): Promise<void> {
  const redis = getRedis();
  if (!redis || keys.length === 0) return;
  try {
    await redis.del(...keys);
  } catch {
    // ignore
  }
}

/** Deletes every key matching a prefix/pattern (used for cache invalidation + admin purge). */
export async function cachePurge(prefix: string): Promise<number> {
  const redis = getRedis();
  if (!redis) return 0;
  let removed = 0;
  try {
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", `${prefix}*`, "COUNT", 200);
      cursor = next;
      if (keys.length > 0) {
        removed += await redis.del(...keys);
      }
    } while (cursor !== "0");
  } catch {
    // ignore
  }
  return removed;
}

/* -------------------------------------------------------------------------- */
/*  Rate limiting (fixed-window counters in Redis)                            */
/* -------------------------------------------------------------------------- */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export async function rateLimit(
  key: string,
  max: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const redis = getRedis();
  if (!redis) return { allowed: true, remaining: max, retryAfterSeconds: 0 };
  try {
    const bucket = `panda-draft:ratelimit:${key}:${Math.floor(Date.now() / (windowSeconds * 1000))}`;
    const count = await redis.incr(bucket);
    if (count === 1) await redis.expire(bucket, windowSeconds);
    const remaining = Math.max(0, max - count);
    return {
      allowed: count <= max,
      remaining,
      retryAfterSeconds: count > max ? windowSeconds : 0,
    };
  } catch {
    return { allowed: true, remaining: max, retryAfterSeconds: 0 };
  }
}

/* -------------------------------------------------------------------------- */
/*  Session store — opaque session ids in Redis (stateless across replicas)   */
/* -------------------------------------------------------------------------- */

const SESSION_PREFIX = "panda-draft:session:";

export async function storeSession(sessionId: string, payload: unknown, ttlSeconds: number): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.set(`${SESSION_PREFIX}${sessionId}`, JSON.stringify(payload), "EX", ttlSeconds);
  } catch {
    // ignore
  }
}

export async function readStoredSession<T>(sessionId: string): Promise<T | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const raw = await redis.get(`${SESSION_PREFIX}${sessionId}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function deleteSession(sessionId: string): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.del(`${SESSION_PREFIX}${sessionId}`);
  } catch {
    // ignore
  }
}

/** Clears every session for a user (used on suspend / delete / admin force-logout). */
export async function deleteUserSessions(userId: string): Promise<number> {
  return cachePurge(`panda-draft:sessuser:${userId}:`);
}

export async function registerUserSession(userId: string, sessionId: string, ttlSeconds: number): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.set(`panda-draft:sessuser:${userId}:${sessionId}`, "1", "EX", ttlSeconds);
  } catch {
    // ignore
  }
}
