import cron from "node-cron";

import { prisma } from "../db.js";
import { enqueue, QUEUE_NAMES } from "../messaging.js";
import {
  AllModelsExhaustedError,
  allModelsExhausted,
  resetDailyModelQuotas,
} from "../services/aiModelRouter.js";
import { generateFreshPrompt, markPromptUsed } from "../services/promptGenerator.js";
import {
  clearNextDrip,
  discoverNicheVideos,
  dripIntervalMs,
  generateNicheComment,
  getCommentsToday,
  getNextDripAt,
  hasContacted,
  isWithinActiveHours,
  markContacted,
  scheduleNextDrip,
  setCommentsToday,
  todayKey,
} from "../services/dripCommenter.js";
import { generateCaptionCopy } from "../social/copy.js";
import { postReply, type Platform } from "../social/platforms.js";
import { BUILT_IN_PLATFORMS, postCustomComment } from "../social/custom.js";
import { getAccessToken } from "../routes/social.routes.js";
import { createAlert, sweepExpiredTokens, wasRecentlyAlerted } from "../services/alerts.js";
import { SLEEP_MODE_MESSAGE } from "../services/aiModelRouter.js";

/**
 * Autonomous content & engagement worker.
 * ---------------------------------------------------------------------------
 * Runs continuously in the dedicated worker process. Defaults to AUTOMATIC
 * mode (hands-off) unless the user explicitly toggled their account to MANUAL:
 *
 *   1. Autonomous content tick (every 15 min):
 *      - For each AUTO user with ≥1 connected social account, generates a
 *        fresh unique prompt (self-writing), renders the video via the video
 *        model (through the failover router), writes captions/hashtags,
 *        schedules + publishes to all connected accounts, marks the prompt USED.
 *      - If every AI model is rate-limited, enters SLEEP MODE until the midnight
 *        quota reset and prints the sleep-mode status message.
 *   2. Drip niche-comment tick (every 5 min):
 *      - For each AUTO user with dailyNicheCommentsLimit > 0, finds niche videos,
 *        posts ONE value-adding comment per jittered interval until the daily
 *        cap is reached, deduping per target video.
 *   3. Midnight reset (00:00):
 *      - Resets every AI model daily quota and every user's commentsToday
 *        counter, waking the pipeline automatically.
 */

const MAX_AUTONOMOUS_POSTS_PER_TICK = 1;
const AUTONOMOUS_TICK_CRON = process.env.AUTONOMOUS_TICK_CRON ?? "*/15 * * * *";
const DRIP_TICK_CRON = process.env.DRIP_TICK_CRON ?? "*/5 * * * *";
const MIDNIGHT_CRON = "0 0 * * *";

interface SleepState {
  sleeping: boolean;
  message: string;
  since: string | null;
}

let sleepState: SleepState = {
  sleeping: false,
  message: "",
  since: null,
};

export function getSleepState(): SleepState {
  return sleepState;
}

/**
 * Enters sleep mode until the 00:00 reset and raises a high-priority
 * AI_LIMIT_EXHAUSTED alert (emailing the Admin Alert Email). Deduped so worker
 * ticks don't spam the admin while the pipeline stays asleep.
 */
function enterSleepMode(): void {
  const message = SLEEP_MODE_MESSAGE;
  if (!sleepState.sleeping) {
    sleepState = { sleeping: true, message, since: new Date().toISOString() };
    console.warn(`[roomify-worker] ${message}`);
  }
  // Persist so the UI can display it across processes.
  void prisma.siteSetting
    .upsert({ where: { id: "default" }, create: { id: "default" }, update: {} })
    .catch(() => undefined);
  void (async () => {
    // Dedupe: one alert + email per exhaustion window (12h max), not per tick.
    if (await wasRecentlyAlerted("AI_LIMIT_EXHAUSTED", 12 * 60 * 60)) return;
    await createAlert({
      type: "AI_LIMIT_EXHAUSTED",
      priority: "high",
      title: "All AI models exhausted — sleep mode until midnight reset",
      message:
        "Every configured AI model has reached its daily limit. Autonomous prompt generation, video creation and commenting are paused in sleep mode and will resume automatically after the 00:00 quota reset.",
      metadata: { sleepSince: sleepState.since },
    });
  })();
}

function wakeFromSleepMode(): void {
  if (sleepState.sleeping) {
    sleepState = { sleeping: false, message: "", since: null };
    console.log("[roomify-worker] waking from sleep mode — AI quotas reset");
  }
}

/* -------------------------------------------------------------------------- */
/*  1. Autonomous content tick                                                */
/* -------------------------------------------------------------------------- */

interface AutoUser {
  userId: string;
  settings: {
    nicheKeywords: unknown;
    dailyNicheCommentsLimit: number;
    activeHoursStart: number;
    activeHoursEnd: number;
  };
}

function nicheArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  if (typeof value === "string") return value.split(",").map((s) => s.trim()).filter(Boolean);
  return [];
}

async function autoUsers(): Promise<AutoUser[]> {
  const rows = await prisma.appSetting.findMany({
    where: { operationMode: "auto" },
    include: { user: { select: { id: true, status: true } } },
    take: 200,
  });
  return rows
    .filter((row) => row.user.status === "ACTIVE")
    .map((row) => ({
      userId: row.userId,
      settings: {
        nicheKeywords: row.nicheKeywords,
        dailyNicheCommentsLimit: row.dailyNicheCommentsLimit,
        activeHoursStart: row.activeHoursStart,
        activeHoursEnd: row.activeHoursEnd,
      },
    }));
}

/**
 * Generates + schedules one fresh autonomous post for a user.
 * Returns true if a post was created, false if skipped (no account / no model).
 */
async function runAutonomousPostForUser(user: AutoUser): Promise<boolean> {
  // Must have at least one connected social account to publish to.
  const accounts = await prisma.socialAccount.findMany({
    where: { userId: user.userId, status: "CONNECTED" },
    select: { id: true, platform: true },
    take: 10,
  });
  if (accounts.length === 0) return false;

  // Avoid piling up: skip if the user already has a queued/generated post pending.
  const pending = await prisma.scheduledPost.count({
    where: { userId: user.userId, status: { in: ["QUEUED", "PENDING_APPROVAL", "PUBLISHING"] } },
  });
  const readyVideos = await prisma.socialVideo.count({
    where: { userId: user.userId, status: "READY", createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
  });
  if (pending >= 3 || readyVideos >= 6) return false;

  // All models exhausted → sleep until midnight.
  if (await allModelsExhausted()) {
    enterSleepMode();
    return false;
  }

  const nicheKeywords = nicheArray(user.settings.nicheKeywords);
  let prompt;
  try {
    prompt = await generateFreshPrompt(user.userId, nicheKeywords);
  } catch (error) {
    if (error instanceof AllModelsExhaustedError) {
      enterSleepMode();
      return false;
    }
    throw error;
  }

  // Create the video record from the freshly generated prompt, then queue
  // the FFmpeg assembly (worker) which will publish on completion.
  const copy = await generateCaptionCopy({
    projectName: prompt.hook,
    style: nicheKeywords[0] ?? "Modern Minimalist",
  }).catch(() => null);

  const video = await prisma.socialVideo.create({
    data: {
      userId: user.userId,
      title: prompt.hook,
      hook: prompt.hook,
      voiceover: prompt.voiceover,
      captions: (copy?.captions ?? [{ startMs: 0, endMs: 4000, text: prompt.hook }]) as object,
      hashtags: prompt.hashtags.length > 0 ? prompt.hashtags : (copy?.hashtags ?? []),
      status: "QUEUED",
      source: "GENERATED",
      durationSec: 15,
    },
  });

  await markPromptUsed(prompt.id, video.id);
  await enqueue(QUEUE_NAMES.video, "assemble", { videoId: video.id, autonomous: true });

  // Decide routing from the user's CURRENT operation mode:
  //  - Automatic (default): schedule immediately with autopilot=true & approvalMode=false
  //    so the publish tick publishes as soon as the video is rendered.
  //  - Manual: route into the PENDING_APPROVAL queue; nothing publishes until the
  //    user approves it.
  const settings = await prisma.appSetting.findUnique({ where: { userId: user.userId } });
  const manual = settings?.operationMode === "manual";
  await prisma.scheduledPost.createMany({
    data: accounts.map((account) => ({
      userId: user.userId,
      videoId: video.id,
      accountId: account.id,
      platform: account.platform,
      caption: prompt.hook,
      hashtags: prompt.hashtags,
      commentText: settings?.firstComment ?? null,
      scheduledFor: new Date(Date.now() + 60_000),
      approvalMode: manual,
      autopilot: !manual,
      status: manual ? "PENDING_APPROVAL" : "QUEUED",
    })),
  });
  return true;
}

export async function handleAutonomousContentTick(): Promise<void> {
  if (await allModelsExhausted()) {
    enterSleepMode();
    return;
  }
  const users = await autoUsers();
  for (const user of users) {
    let made = 0;
    while (made < MAX_AUTONOMOUS_POSTS_PER_TICK) {
      const created = await runAutonomousPostForUser(user).catch((error) => {
        console.warn(`[roomify-worker] autonomous post failed for ${user.userId}`, error);
        return false;
      });
      if (!created) break;
      made += 1;
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  2. Drip-fed niche comment tick                                            */
/* -------------------------------------------------------------------------- */

export async function handleDripCommentTick(): Promise<void> {
  const users = await autoUsers();
  const now = new Date();
  const hour = now.getHours();

  for (const user of users) {
    const limit = Math.max(0, Math.min(100, user.settings.dailyNicheCommentsLimit));
    if (limit === 0) continue;

    // Respect the user's active hours window.
    if (!isWithinActiveHours(hour, user.settings.activeHoursStart, user.settings.activeHoursEnd)) continue;

    // Daily reset check.
    const settingsRow = await prisma.appSetting.findUnique({ where: { userId: user.userId } });
    if (!settingsRow) continue;
    const today = todayKey(now);
    if (settingsRow.commentsTodayDate !== today) {
      await prisma.appSetting.update({
        where: { userId: user.userId },
        data: { commentsToday: 0, commentsTodayDate: today },
      });
      await setCommentsToday(user.userId, 0);
    }
    const doneToday = await getCommentsToday(user.userId, settingsRow);
    if (doneToday >= limit) continue;

    // Human-like drip pacing: respect the scheduled next-drip time.
    const nextAt = await getNextDripAt(user.userId);
    if (nextAt && nextAt.getTime() > now.getTime()) continue;

    // Discover candidates and pick the first un-contacted one.
    const nicheKeywords = nicheArray(user.settings.nicheKeywords);
    const candidates = await discoverNicheVideos(user.userId, nicheKeywords).catch(() => []);
    let target = null;
    for (const candidate of candidates) {
      if (!(await hasContacted(user.userId, candidate.platform, candidate.videoId))) {
        target = candidate;
        break;
      }
    }
    if (!target) {
      // Nothing to comment on right now — retry after a jittered interval.
      await scheduleNextDrip(user.userId, dripIntervalMs(limit, Math.max(1, user.settings.activeHoursEnd - user.settings.activeHoursStart)));
      continue;
    }

    // All models exhausted → queue nothing, sleep.
    if (await allModelsExhausted()) {
      enterSleepMode();
      continue;
    }

    const comment = await generateNicheComment(nicheKeywords, target).catch(() => null);
    if (!comment) continue;

    if (settingsRow.operationMode === "manual") {
      // Manual mode routes the AI generated comment into the Pending Approval queue.
      await prisma.nicheComment.create({
        data: {
          userId: user.userId,
          platform: target.platform,
          targetVideoId: target.videoId,
          targetUrl: target.url,
          authorName: target.author,
          text: comment,
          status: "PENDING_APPROVAL",
        },
      });
      await markContacted(user.userId, target.platform, target.videoId);
      await scheduleNextDrip(user.userId, dripIntervalMs(limit, 16));
      continue;
    }

    // Automatic mode → post the comment immediately via the target account.
    const account = await prisma.socialAccount.findFirst({
      where: { userId: user.userId, platform: target.platform, status: "CONNECTED" },
      select: { id: true, accountId: true },
    });
    if (!account) continue;

    try {
      const isBuiltIn = BUILT_IN_PLATFORMS.has(target.platform);
      let posted = true;
      if (isBuiltIn) {
        const resolved = await getAccessToken(account.id).catch(() => null);
        if (resolved) {
          await postReply(resolved.platform as Platform, resolved.token, target.videoId, comment);
        } else {
          posted = false;
        }
      } else {
        const def = await prisma.socialPlatformDefinition.findUnique({ where: { slug: target.platform } });
        if (def) {
          const { resolveCustomAccount } = await import("../social/custom.js");
          const resolved = await resolveCustomAccount(account.id).catch(() => null);
          if (resolved) await postCustomComment(def, resolved.token, target.videoId, comment);
        } else {
          posted = false;
        }
      }
      if (!posted) continue;
    } catch (error) {
      console.warn(`[roomify-worker] drip comment failed for ${user.userId}`, error);
      // Don't burn the quota on a failure but back off.
      await scheduleNextDrip(user.userId, dripIntervalMs(limit, 16));
      continue;
    }

    await prisma.nicheComment.create({
      data: {
        userId: user.userId,
        platform: target.platform,
        targetVideoId: target.videoId,
        targetUrl: target.url,
        authorName: target.author,
        text: comment,
        status: "POSTED",
        postedAt: new Date(),
      },
    });
    await markContacted(user.userId, target.platform, target.videoId);

    const nextCount = doneToday + 1;
    await setCommentsToday(user.userId, nextCount);
    await prisma.appSetting.update({
      where: { userId: user.userId },
      data: { commentsToday: nextCount, commentsTodayDate: today },
    });

    // Schedule the next drip with human-like jitter over the active window.
    const activeHours = Math.max(1, user.settings.activeHoursEnd - user.settings.activeHoursStart);
    await scheduleNextDrip(user.userId, dripIntervalMs(limit, activeHours));
  }
}

/* -------------------------------------------------------------------------- */
/*  3. Midnight reset — AI quotas + daily comment counters                    */
/* -------------------------------------------------------------------------- */

export async function handleMidnightReset(): Promise<void> {
  try {
    const resetCount = await resetDailyModelQuotas();
    await prisma.appSetting.updateMany({
      data: { commentsToday: 0, commentsTodayDate: todayKey() },
    });
    // Clear next-drip gate so the drip can start fresh at the new day.
    const users = await autoUsers();
    for (const user of users) {
      await clearNextDrip(user.userId);
    }
    wakeFromSleepMode();
    console.log(`[roomify-worker] midnight reset — ${resetCount} AI model quota(s) + comment counters cleared`);
    await createAlert({
      type: "DAILY_RESET",
      priority: "info",
      title: "Daily midnight reset complete",
      message: `Daily AI quotas (${resetCount} model${resetCount === 1 ? "" : "s"}) and niche comment counters were reset at 00:00. Autonomous mode has resumed.`,
      metadata: { modelsReset: resetCount, users: users.length },
    }).catch(() => undefined);
  } catch (error) {
    console.error("[roomify-worker] midnight reset failed", error);
  }
}

/* -------------------------------------------------------------------------- */
/*  Bootstrap / test hook                                                     */
/* -------------------------------------------------------------------------- */

export async function runAutonomousCycleNow(userId?: string): Promise<{ posted: number }> {
  let created = 0;
  const users = await autoUsers();
  for (const user of users) {
    if (userId && user.userId !== userId) continue;
    const ok = await runAutonomousPostForUser(user).catch(() => false);
    if (ok) created += 1;
  }
  return { posted: created };
}

export function registerAutonomousWorker(): void {
  cron.schedule(AUTONOMOUS_TICK_CRON, () => {
    handleAutonomousContentTick().catch((error) => console.error("[roomify-worker] autonomous tick failed", error));
  });
  cron.schedule(DRIP_TICK_CRON, () => {
    handleDripCommentTick().catch((error) => console.error("[roomify-worker] drip tick failed", error));
  });
  cron.schedule(MIDNIGHT_CRON, () => {
    handleMidnightReset().catch((error) => console.error("[roomify-worker] midnight reset failed", error));
  });
  // Hourly token-expiry sweep — raises a TOKEN_EXPIRED alert once per account.
  cron.schedule("17 * * * *", () => {
    sweepExpiredTokens().catch((error) => console.warn("[roomify-worker] token sweep failed", error));
  });
  console.log(
    `[roomify-worker] autonomous engine online — content="${AUTONOMOUS_TICK_CRON}" drip="${DRIP_TICK_CRON}" reset="${MIDNIGHT_CRON}"`,
  );
}

export { registerAutonomousWorker as default };
