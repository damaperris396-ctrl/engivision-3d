import { prisma } from "../db.js";
import { cacheDel, cacheGet, cacheSet } from "../redis.js";
import { decryptSecret } from "../crypto.js";
import { CACHE_PREFIX } from "../redis.js";

/**
 * AI Model Failover Router
 * ---------------------------------------------------------------------------
 * Picks the highest-priority ACTIVE model of a given type (TEXT | RENDER | VIDEO)
 * that still has daily quota, and transparently fails over to the next model
 * when a provider returns 429 / quota-exceeded (or any transient error).
 *
 * Daily quota state lives on each `AiModelPreset` row:
 *   requestsToday   incremented on every successful call
 *   dailyLimit      0 = unlimited
 *   status          "active" | "rate_limited"
 *   quotaResetAt    next midnight (UTC) when the daily counters reset
 *
 * When every model is exhausted the router returns `EXHAUSTED` so the worker
 * can enter "sleep mode" until the midnight reset cron clears all counters.
 */

export type ModelType = "TEXT" | "RENDER" | "VIDEO";

/** Shared user-facing message shown whenever every AI model is rate-limited. */
export const SLEEP_MODE_MESSAGE =
  "All AI models reached daily limit — resuming automatically at midnight reset";

export interface RoutedModel {
  id: string;
  name: string;
  provider: string;
  model: string;
  type: ModelType;
  endpointUrl: string | null;
  apiKey: string | null;
  isDefault: boolean;
  priority: number;
  dailyLimit: number;
}

export interface ModelCallOutcome {
  model: string;
  ok: boolean;
  status: number;
  body: unknown;
  rateLimited: boolean;
}

export class AllModelsExhaustedError extends Error {
  readonly code = "ALL_MODELS_EXHAUSTED";
  constructor(type: ModelType, message?: string) {
    super(message ?? `${SLEEP_MODE_MESSAGE} (${type})`);
  }
}

/* -------------------------------------------------------------------------- */
/*  Quota helpers                                                             */
/* -------------------------------------------------------------------------- */

/** Next UTC midnight when all daily counters reset. */
export function nextMidnightUtc(from = new Date()): Date {
  const next = new Date(from);
  next.setUTCHours(24, 0, 0, 0);
  return next;
}

function hasRemainingQuota(model: { dailyLimit: number; requestsToday: number }): boolean {
  return model.dailyLimit <= 0 || model.requestsToday < model.dailyLimit;
}

/**
 * Lazily resets a model's daily counters when its resetAt has passed — makes
 * the router correct even if the midnight cron missed a tick.
 */
async function ensureFreshDay(model: {
  id: string;
  requestsToday: number;
  status: string;
  quotaResetAt: Date | null;
}): Promise<{ requestsToday: number; status: string; quotaResetAt: Date | null }> {
  const now = new Date();
  if (model.quotaResetAt && model.quotaResetAt.getTime() <= now.getTime()) {
    const updated = await prisma.aiModelPreset.update({
      where: { id: model.id },
      data: { requestsToday: 0, status: "active", quotaResetAt: nextMidnightUtc(now) },
      select: { requestsToday: true, status: true, quotaResetAt: true },
    });
    await cacheDel(CACHE_PREFIX.aiModels);
    return updated;
  }
  return { requestsToday: model.requestsToday, status: model.status, quotaResetAt: model.quotaResetAt };
}

/* -------------------------------------------------------------------------- */
/*  Candidate selection                                                       */
/* -------------------------------------------------------------------------- */

/** Ordered list of active, quota-available models for a type. */
async function candidateModels(type: ModelType): Promise<RoutedModel[]> {
  const rows = await prisma.aiModelPreset.findMany({
    where: { isActive: true, type },
    orderBy: [{ isDefault: "desc" }, { priority: "asc" }, { createdAt: "asc" }],
  });

  const candidates: RoutedModel[] = [];
  for (const row of rows) {
    const fresh = await ensureFreshDay(row);
    if (fresh.status !== "active") continue;
    if (!hasRemainingQuota({ dailyLimit: row.dailyLimit, requestsToday: fresh.requestsToday })) {
      // Mark it rate_limited so status badges reflect reality.
      await prisma.aiModelPreset
        .update({
          where: { id: row.id },
          data: { status: "rate_limited", quotaResetAt: nextMidnightUtc() },
        })
        .catch(() => undefined);
      continue;
    }
    candidates.push({
      id: row.id,
      name: row.name,
      provider: row.provider,
      model: row.model,
      type: row.type as ModelType,
      endpointUrl: row.endpointUrl,
      apiKey: row.apiKey ? safeDecrypt(row.apiKey) : null,
      isDefault: row.isDefault,
      priority: row.priority,
      dailyLimit: row.dailyLimit,
    });
  }
  return candidates;
}

function safeDecrypt(cipher: string): string | null {
  try {
    return decryptSecret(cipher);
  } catch {
    return null;
  }
}

/** True when at least one model of any type has quota left. */
export async function hasAvailableModel(type: ModelType): Promise<boolean> {
  return (await candidateModels(type)).length > 0;
}

/** True when EVERY active model (all types) is rate-limited (sleep mode). */
export async function allModelsExhausted(): Promise<boolean> {
  const [text, render, video] = await Promise.all([
    hasAvailableModel("TEXT"),
    hasAvailableModel("RENDER"),
    hasAvailableModel("VIDEO"),
  ]);
  return !text && !render && !video;
}

/* -------------------------------------------------------------------------- */
/*  Execution with automatic failover                                         */
/* -------------------------------------------------------------------------- */

/**
 * Runs `invoke(model)` against the highest-priority model with quota, then
 * fails over to the next model when a call is rate-limited (HTTP 429) or errors.
 *
 * `invoke` returns `{ ok, status, body }` — on 429 the router marks the model
 * `rate_limited` for the rest of the day and tries the next candidate.
 */
export async function runWithFailover<T>(
  type: ModelType,
  invoke: (
    model: RoutedModel,
  ) => Promise<{ ok: boolean; status: number; data: T; rateLimited?: boolean; error?: string }>,
): Promise<{ model: RoutedModel; data: T }> {
  const candidates = await candidateModels(type);
  if (candidates.length === 0) throw new AllModelsExhaustedError(type);

  let lastError: unknown = null;
  for (const model of candidates) {
    let outcome: { ok: boolean; status: number; data: T; rateLimited?: boolean; error?: string };
    try {
      outcome = await invoke(model);
    } catch (error) {
      outcome = { ok: false, status: 0, data: undefined as T, error: error instanceof Error ? error.message : "invoke failed" };
    }

    const rateLimited = outcome.rateLimited === true || outcome.status === 429;

    if (outcome.ok) {
      await prisma.aiModelPreset
        .update({
          where: { id: model.id },
          data: { requestsToday: { increment: 1 }, lastUsedAt: new Date() },
        })
        .catch(() => undefined);
      await cacheDel(CACHE_PREFIX.aiModels);
      return { model, data: outcome.data };
    }

    // Rate limited / quota exhausted → mark this model for the rest of the day.
    if (rateLimited) {
      await prisma.aiModelPreset
        .update({
          where: { id: model.id },
          data: {
            status: "rate_limited",
            quotaResetAt: nextMidnightUtc(),
            requestsToday: { set: model.dailyLimit > 0 ? model.dailyLimit : Number.MAX_SAFE_INTEGER },
          },
        })
        .catch(() => undefined);
      await cacheDel(CACHE_PREFIX.aiModels);
      lastError = outcome.error ?? "rate limited";
      continue;
    }

    lastError = outcome.error ?? `model call failed (status ${outcome.status})`;
    // Non-rate-limit errors also fail over to the next model.
  }

  const msg = lastError
    ? `All AI models reached daily limit — resuming automatically at midnight reset (${type}: ${String(lastError)})`
    : `All AI models reached daily limit — resuming automatically at midnight reset (${type})`;
  throw new AllModelsExhaustedError(type, msg);
}

/* -------------------------------------------------------------------------- */
/*  Admin / UI helpers                                                        */
/* -------------------------------------------------------------------------- */

/** Snapshot of every model's quota state for the Admin / Social AI Models UI. */
export async function modelQuotaSnapshot(): Promise<
  Array<{
    id: string;
    name: string;
    type: string;
    provider: string;
    model: string;
    status: string;
    requestsToday: number;
    dailyLimit: number;
    priority: number;
    isDefault: boolean;
    isBuiltIn: boolean;
    quotaResetAt: string | null;
  }>
> {
  const cached = await cacheGet<Awaited<ReturnType<typeof modelQuotaSnapshot>>>(`${CACHE_PREFIX.aiModels}:quota`);
  if (cached) return cached;

  const rows = await prisma.aiModelPreset.findMany({
    orderBy: [{ type: "asc" }, { priority: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      name: true,
      type: true,
      provider: true,
      model: true,
      status: true,
      requestsToday: true,
      dailyLimit: true,
      priority: true,
      isDefault: true,
      isBuiltIn: true,
      quotaResetAt: true,
    },
  });

  const snapshot = rows.map((row) => ({ ...row, quotaResetAt: row.quotaResetAt ? row.quotaResetAt.toISOString() : null }));
  await cacheSet(`${CACHE_PREFIX.aiModels}:quota`, snapshot, 15);
  return snapshot;
}

/**
 * Daily quota reset — clears `requestsToday`, sets `status = "active"` and
 * schedules the next reset. Run by the 00:00 cron (and lazily on selection).
 */
export async function resetDailyModelQuotas(): Promise<number> {
  const result = await prisma.aiModelPreset.updateMany({
    data: { requestsToday: 0, status: "active", quotaResetAt: nextMidnightUtc() },
  });
  await cacheDel(CACHE_PREFIX.aiModels);
  await cacheDel(`${CACHE_PREFIX.aiModels}:quota`);
  return result.count;
}
