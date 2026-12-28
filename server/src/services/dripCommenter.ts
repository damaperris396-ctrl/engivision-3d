import { createHash } from "node:crypto";

import { prisma } from "../db.js";
import { cacheGet, cacheSet, getRedis } from "../redis.js";
import { runWithFailover } from "./aiModelRouter.js";
import { config } from "../config.js";
import { checkProhibitedContent } from "./security.js";

/**
 * Drip-fed niche video commenter.
 * ---------------------------------------------------------------------------
 * Discovers recent public videos matching the user's niche keywords/hashtags
 * and posts ONE genuine, value-adding comment at a human-like pace — spreading
 * the daily cap across the active hours with randomized jitter delays
 * (e.g. 20/day over 16 active hours ≈ one comment every 35–65 minutes).
 *
 * Guards:
 *  - Redis + DB dedupe so the same target video is never commented twice.
 *  - Stops immediately once `commentsToday === dailyLimit`.
 *  - Daily counter resets at midnight (lazy + cron).
 *  - In Manual mode, comments are queued as PENDING_APPROVAL instead of posted.
 */

export interface DripCandidate {
  platform: string;
  videoId: string;
  url: string;
  title: string;
  author: string;
}

export interface DripStatus {
  commentsToday: number;
  dailyLimit: number;
  remaining: number;
  nextAllowedAtIso: string | null; // earliest next drip tick
  activeNow: boolean;
}

const NICHE_CONTACTED_PREFIX = "roomify:drip:contacted:";
const DRIP_NEXT_PREFIX = "roomify:drip:next:";
const DRIP_COUNT_PREFIX = "roomify:drip:count:";

function todayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** True when the local hour is inside the user's active window (wraps midnight). */
export function isWithinActiveHours(hour: number, start: number, end: number): boolean {
  if (start === end) return true;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}

/**
 * Computes the ideal spacing between comments (ms) so the daily cap is spread
 * evenly across the active window, then adds gentle randomized jitter.
 */
export function dripIntervalMs(dailyLimit: number, activeHours: number): number {
  if (dailyLimit <= 0) return 24 * 60 * 60 * 1000;
  const windowMs = activeHours * 60 * 60 * 1000;
  const base = windowMs / dailyLimit;
  // Jitter ±25% keeps pacing human-like without burning the whole quota early.
  return Math.floor(base * (0.75 + Math.random() * 0.5));
}

/* -------------------------------------------------------------------------- */
/*  Daily counter (Redis-backed with DB fallback)                             */
/* -------------------------------------------------------------------------- */

export async function getCommentsToday(userId: string, settings: { commentsToday: number; commentsTodayDate: string }): Promise<number> {
  const key = `${DRIP_COUNT_PREFIX}${userId}:${todayKey()}`;
  const cached = await cacheGet<number>(key);
  if (typeof cached === "number") return cached;

  // DB fallback — reset if the stored date is stale.
  const today = todayKey();
  if (settings.commentsTodayDate !== today) return 0;
  return settings.commentsToday;
}

export async function setCommentsToday(userId: string, count: number): Promise<void> {
  const key = `${DRIP_COUNT_PREFIX}${userId}:${todayKey()}`;
  await cacheSet(key, count, 26 * 60 * 60);
}

/* -------------------------------------------------------------------------- */
/*  Dedupe — never comment the same target video twice                        */
/* -------------------------------------------------------------------------- */

export function targetKey(platform: string, videoId: string): string {
  return createHash("sha256").update(`${platform}:${videoId}`).digest("hex");
}

export async function hasContacted(userId: string, platform: string, videoId: string): Promise<boolean> {
  const redis = getRedis();
  const hash = targetKey(platform, videoId);
  if (redis) {
    try {
      const hit = await redis.sismember(`${NICHE_CONTACTED_PREFIX}${userId}`, hash);
      if (hit) return true;
    } catch {
      // ignore
    }
  }
  const existing = await prisma.nicheComment.findUnique({
    where: { userId_platform_targetVideoId: { userId, platform, targetVideoId: videoId } },
    select: { id: true },
  });
  return Boolean(existing);
}

export async function markContacted(userId: string, platform: string, videoId: string): Promise<void> {
  const redis = getRedis();
  if (redis) {
    try {
      await redis.sadd(`${NICHE_CONTACTED_PREFIX}${userId}`, targetKey(platform, videoId));
    } catch {
      // ignore
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Next-drip scheduling                                                      */
/* -------------------------------------------------------------------------- */

export async function getNextDripAt(userId: string): Promise<Date | null> {
  const raw = await cacheGet<string>(`${DRIP_NEXT_PREFIX}${userId}`);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function scheduleNextDrip(userId: string, intervalMs: number): Promise<Date> {
  const next = new Date(Date.now() + intervalMs);
  await cacheSet(`${DRIP_NEXT_PREFIX}${userId}`, next.toISOString(), Math.ceil(intervalMs / 1000) + 3600);
  return next;
}

/** Clears the "next drip" gate so the next tick can post immediately (manual "run now"). */
export async function clearNextDrip(userId: string): Promise<void> {
  const redis = getRedis();
  if (redis) {
    try {
      await redis.del(`${DRIP_NEXT_PREFIX}${userId}`);
    } catch {
      // ignore
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Discovery — find niche videos via connected platform APIs / webhooks      */
/* -------------------------------------------------------------------------- */

export async function discoverNicheVideos(
  userId: string,
  nicheKeywords: string[],
): Promise<DripCandidate[]> {
  const accounts = await prisma.socialAccount.findMany({
    where: { userId, status: { in: ["CONNECTED"] } },
    select: {
      id: true,
      platform: true,
      connectionMode: true,
      commentEndpoint: true,
      webhookUrl: true,
    },
    take: 10,
  });

  const candidates: DripCandidate[] = [];
  const query = nicheKeywords[0] ?? "architecture";

  for (const account of accounts) {
    // Only platforms with a configured discovery/comment endpoint can be used.
    const endpoint = account.commentEndpoint;
    if (!endpoint) continue;
    try {
      const def = await prisma.socialPlatformDefinition.findUnique({ where: { slug: account.platform } });
      const auth = await prisma.socialAccount.findUnique({ where: { id: account.id }, select: { accessToken: true } });
      let token = "";
      if (auth?.accessToken) {
        try {
          const { decryptSecret } = await import("../crypto.js");
          token = decryptSecret(auth.accessToken);
        } catch {
          token = "";
        }
      }
      const url = new URL(endpoint);
      url.searchParams.set("action", "discover");
      url.searchParams.set("q", query);
      const response = await fetch(url, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!response.ok) continue;
      const data = (await response.json().catch(() => ({}))) as {
        videos?: Array<{ id: string; url?: string; title?: string; author?: string }>;
      };
      for (const video of data.videos ?? []) {
        if (!video.id) continue;
        candidates.push({
          platform: def?.slug ?? account.platform,
          videoId: video.id,
          url: video.url ?? `https://${account.platform.toLowerCase()}.example/${video.id}`,
          title: video.title ?? "",
          author: video.author ?? "",
        });
      }
    } catch {
      // Discovery endpoint unavailable — skip this account.
    }
  }
  return candidates;
}

/* -------------------------------------------------------------------------- */
/*  Comment generation (brand-safe, value-adding, non-spammy)                  */
/* -------------------------------------------------------------------------- */

const NICHE_OPENERS = [
  "This layout works so well —",
  "Great plan, honestly.",
  "Love how clean this is.",
  "That floor plan is really well thought out.",
  "Really like the flow of this space.",
];

function fallbackNicheComment(keyword: string): string {
  const opener = NICHE_OPENERS[Math.floor(Math.random() * NICHE_OPENERS.length)]!;
  return `${opener} the ${keyword} placement really opens up the room. Turning a plan like this into a 3D walkthrough makes the proportions much easier to judge.`;
}

export async function generateNicheComment(nicheKeywords: string[], target: DripCandidate): Promise<string> {
  const niche = nicheKeywords.length > 0 ? nicheKeywords.join(", ") : "interior design, architecture";
  const ask = `Write ONE short, genuine, helpful social media comment (max 2 sentences) for this video.
Niche: ${niche}
Video title: "${target.title || "untitled"}".
Rules: be specific and value-adding; never mention our product, links, or hashtags; no emojis; sound like a real designer. Return only the comment text.`;
  try {
    const { data } = await runWithFailover("TEXT", async (model) => {
      const key = model.apiKey ?? config.ai.openaiApiKey ?? config.ai.geminiApiKey;
      if (!key) return { ok: false, status: 401, data: "", error: "no key" };
      if (/gpt|o1|o3/i.test(model.model)) {
        const response = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: model.model, messages: [{ role: "user", content: ask }], temperature: 0.8 }),
        });
        if (response.status === 429) return { ok: false, status: 429, data: "", rateLimited: true };
        const json = (await response.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: string } }> };
        return { ok: response.ok, status: response.status, data: json.choices?.[0]?.message?.content?.trim() ?? "" };
      }
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.model)}:generateContent?key=${encodeURIComponent(key)}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: ask }] }] }) },
      );
      if (response.status === 429) return { ok: false, status: 429, data: "", rateLimited: true };
      const json = (await response.json().catch(() => ({}))) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      return { ok: response.ok, status: response.status, data: json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "" };
    });
    const text = data.trim().replace(/^["']|["']$/g, "");
    if (text.length > 10) {
      // Content & weapons safety filter: never ship a generated comment that
      // matched a prohibited keyword.
      const check = await checkProhibitedContent(text, { source: "drip niche comment generation" });
      if (!check.blocked) return text.slice(0, 400);
    }
  } catch {
    // fall through to the deterministic template
  }
  const fallback = fallbackNicheComment(nicheKeywords[0] ?? "layout");
  const fallbackCheck = await checkProhibitedContent(fallback, { source: "drip niche comment fallback" });
  return fallbackCheck.blocked ? "Great floor plan — the proportions really open up the space." : fallback;
}

export { todayKey };
