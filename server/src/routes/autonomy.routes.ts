import { Router } from "express";
import { z } from "zod";

import { requireAuth, requireAdmin } from "../auth.js";
import { prisma } from "../db.js";
import {
  modelQuotaSnapshot,
  resetDailyModelQuotas,
  allModelsExhausted,
  SLEEP_MODE_MESSAGE,
} from "../services/aiModelRouter.js";
import { generateFreshPrompt } from "../services/promptGenerator.js";
import {
  clearNextDrip,
  dripIntervalMs,
  getCommentsToday,
  getNextDripAt,
  todayKey,
} from "../services/dripCommenter.js";
import { getSleepState } from "../workers/autonomousWorker.js";
import { notifyManualModeActivated } from "../services/alerts.js";

export const autonomyRouter = Router();

/* -------------------------------------------------------------------------- */
/*  Status snapshot for the Social Automation dashboard                       */
/* -------------------------------------------------------------------------- */

autonomyRouter.get("/status", requireAuth, async (req, res) => {
  const userId = req.user!.id;
  const [settings, nicheComments, prompts, exhausted] = await Promise.all([
    prisma.appSetting.upsert({ where: { userId }, create: { userId }, update: {} }),
    prisma.nicheComment.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.contentPrompt.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: { id: true, hook: true, visual: true, niche: true, status: true, createdAt: true, usedAt: true },
    }),
    allModelsExhausted(),
  ]);

  const commentsToday = await getCommentsToday(userId, settings);
  const nextDrip = await getNextDripAt(userId);
  const modelStatus = await modelQuotaSnapshot();

  res.json({
    operationMode: settings.operationMode, // "auto" | "manual"
    nicheKeywords: settings.nicheKeywords,
    dailyNicheCommentsLimit: settings.dailyNicheCommentsLimit,
    commentsToday,
    activeHoursStart: settings.activeHoursStart,
    activeHoursEnd: settings.activeHoursEnd,
    nextDripAt: nextDrip ? nextDrip.toISOString() : null,
    dripIntervalMinutes: Math.round(dripIntervalMs(settings.dailyNicheCommentsLimit, 16) / 60000),
    allModelsExhausted: exhausted,
    sleepMode: exhausted
      ? { active: true, sleeping: true, message: SLEEP_MODE_MESSAGE, since: null }
      : getSleepState(),
    nicheComments,
    prompts,
    modelQuota: modelStatus,
  });
});

/* -------------------------------------------------------------------------- */
/*  Operation mode toggle: Automatic (default) <-> Manual                     */
/* -------------------------------------------------------------------------- */

const modeSchema = z.object({ operationMode: z.enum(["auto", "manual"]) });

autonomyRouter.put("/mode", requireAuth, async (req, res) => {
  const parsed = modeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const operationMode = parsed.data.operationMode;
  const previous = await prisma.appSetting.findUnique({
    where: { userId: req.user!.id },
    select: { operationMode: true },
  });
  const settings = await prisma.appSetting.upsert({
    where: { userId: req.user!.id },
    create: {
      userId: req.user!.id,
      operationMode,
      autopilot: operationMode === "auto",
      approvalMode: operationMode === "manual",
    },
    update: {
      operationMode,
      autopilot: operationMode === "auto",
      approvalMode: operationMode === "manual",
    },
  });
  // Alert when switching from Automatic (default) to Manual: automated posting
  // is now paused, so the admin gets a warning + email to avoid leaving it paused.
  const wasAuto = previous?.operationMode !== "manual";
  if (wasAuto && operationMode === "manual") {
    await notifyManualModeActivated({ id: req.user!.id, email: req.user!.email }).catch(() => undefined);
  }
  res.json({ settings, operationMode: settings.operationMode });
});

/* -------------------------------------------------------------------------- */
/*  Prompt history (self-writing prompt generator) + manual trigger            */
/* -------------------------------------------------------------------------- */

autonomyRouter.get("/prompts", requireAuth, async (req, res) => {
  const prompts = await prisma.contentPrompt.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  res.json({ prompts });
});

autonomyRouter.post("/prompts/generate", requireAuth, async (req, res) => {
  const settings = await prisma.appSetting.upsert({
    where: { userId: req.user!.id },
    create: { userId: req.user!.id },
    update: {},
  });
  const keywords = Array.isArray(settings.nicheKeywords)
    ? (settings.nicheKeywords as unknown[]).filter((k): k is string => typeof k === "string")
    : [];
  try {
    const prompt = await generateFreshPrompt(req.user!.id, keywords);
    res.status(201).json({ prompt });
  } catch (error) {
    res.status(503).json({ error: error instanceof Error ? error.message : "Prompt generation failed" });
  }
});

/* -------------------------------------------------------------------------- */
/*  Niche drip comments: list, approve (manual mode), delete                  */
/* -------------------------------------------------------------------------- */

autonomyRouter.get("/niche-comments", requireAuth, async (req, res) => {
  const rows = await prisma.nicheComment.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  res.json({ comments: rows });
});

autonomyRouter.post("/niche-comments/:id/approve", requireAuth, async (req, res) => {
  const row = await prisma.nicheComment.findUnique({ where: { id: req.params.id } });
  if (!row || row.userId !== req.user!.id) {
    res.status(404).json({ error: "Comment not found" });
    return;
  }
  const updated = await prisma.nicheComment.update({
    where: { id: row.id },
    data: { status: "POSTED", postedAt: new Date() },
  });
  // When a queued drip comment is approved, increment the daily counter.
  const settings = await prisma.appSetting.findUnique({ where: { userId: req.user!.id } });
  if (settings) {
    const today = todayKey();
    const nextCount = (settings.commentsTodayDate === today ? settings.commentsToday : 0) + 1;
    await prisma.appSetting.update({
      where: { userId: req.user!.id },
      data: { commentsToday: nextCount, commentsTodayDate: today },
    });
  }
  res.json({ comment: updated });
});

autonomyRouter.delete("/niche-comments/:id", requireAuth, async (req, res) => {
  const row = await prisma.nicheComment.findUnique({ where: { id: req.params.id } });
  if (!row || row.userId !== req.user!.id) {
    res.status(404).json({ error: "Comment not found" });
    return;
  }
  await prisma.nicheComment.delete({ where: { id: row.id } });
  res.json({ deleted: true });
});

/* -------------------------------------------------------------------------- */
/*  Drip drip-now (clear the next-drip gate for an immediate tick)           */
/* -------------------------------------------------------------------------- */

autonomyRouter.post("/drip/run-now", requireAuth, async (req, res) => {
  await clearNextDrip(req.user!.id);
  res.json({ ok: true });
});

/* -------------------------------------------------------------------------- */
/*  AI model quota + failover controls (admin only)                          */
/* -------------------------------------------------------------------------- */

export const adminModelRouter = Router();
adminModelRouter.use(requireAdmin);

adminModelRouter.get("/models/quota", async (_req, res) => {
  res.json({ models: await modelQuotaSnapshot() });
});

adminModelRouter.post("/models/reset-daily", async (_req, res) => {
  const count = await resetDailyModelQuotas();
  res.json({ reset: count });
});

/** Admin edits a model's priority + daily limit (routing order + quota). */
adminModelRouter.patch("/models/:id/quota", async (req, res) => {
  const parsed = z
    .object({
      priority: z.number().int().min(1).max(999).optional(),
      dailyLimit: z.number().int().min(0).max(100000).optional(),
      status: z.enum(["active", "rate_limited"]).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const model = await prisma.aiModelPreset.update({
    where: { id: req.params.id },
    data: {
      ...(parsed.data.priority !== undefined ? { priority: parsed.data.priority } : {}),
      ...(parsed.data.dailyLimit !== undefined ? { dailyLimit: parsed.data.dailyLimit } : {}),
      ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
    },
    select: {
      id: true,
      name: true,
      priority: true,
      dailyLimit: true,
      status: true,
      requestsToday: true,
    },
  });
  res.json({ model });
});
