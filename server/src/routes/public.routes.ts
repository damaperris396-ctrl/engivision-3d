import { Router } from "express";

import { config } from "../config.js";
import { prisma } from "../db.js";
import { CACHE_PREFIX, cacheGet, cachePurge, cacheSet } from "../redis.js";
import { getSiteSettings } from "../site-settings.js";
import { BUILT_IN_AI_MODELS, SAMPLE_VIDEOS } from "../public-catalog.js";

/**
 * Unauthenticated, public read-only endpoints.
 * The frontend serves Community, Footer and public settings strictly from here
 * (never from Puter) so signed-out visitors never trigger a Puter popup.
 */
export const publicRouter = Router();

publicRouter.get("/settings", async (_req, res) => {
  const settings = await getSiteSettings();
  res.json({ settings });
});

publicRouter.get("/community", async (req, res) => {
  const style = typeof req.query.style === "string" ? req.query.style.slice(0, 60) : undefined;
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(48, Math.max(1, Number(req.query.pageSize ?? 24)));

  const cacheKey = `${CACHE_PREFIX.gallery}public:${style ?? "all"}:${page}:${pageSize}`;
  const cached = await cacheGet<unknown>(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  try {
    const where = { isPublic: true, ...(style ? { style } : {}) };
    const [projects, total] = await Promise.all([
      prisma.project.findMany({
        where,
        orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          name: true,
          style: true,
          lighting: true,
          isPublic: true,
          isFeatured: true,
          status: true,
          sourceImageUrl: true,
          renderedImage: true,
          createdAt: true,
          updatedAt: true,
          userId: true,
          user: { select: { name: true } },
        },
      }),
      prisma.project.count({ where }),
    ]);
    const payload = { projects, total, page, pageSize };
    await cacheSet(cacheKey, payload, config.cache.galleryTtlSeconds);
    res.json(payload);
  } catch {
    // DB unavailable — return a valid empty payload (never HTML / 502).
    res.json({ projects: [], total: 0, page, pageSize });
  }
});

publicRouter.get("/ai-models", async (_req, res) => {
  const cached = await cacheGet<unknown>(CACHE_PREFIX.aiPresetsPublic);
  if (cached) {
    res.json({ models: cached });
    return;
  }
  try {
    const models = await prisma.aiModelPreset.findMany({
      where: { isActive: true },
      orderBy: [{ type: "asc" }, { isDefault: "desc" }, { createdAt: "asc" }],
      select: {
        id: true,
        name: true,
        provider: true,
        model: true,
        type: true,
        endpointUrl: true,
        isDefault: true,
        isBuiltIn: true,
      },
    });
    const payload = models.length > 0 ? models : BUILT_IN_AI_MODELS;
    await cacheSet(CACHE_PREFIX.aiPresetsPublic, payload, 60);
    res.json({ models: payload });
  } catch {
    res.json({ models: BUILT_IN_AI_MODELS });
  }
});

publicRouter.get("/sample-videos", (_req, res) => {
  res.json({ videos: SAMPLE_VIDEOS });
});

publicRouter.post("/test-signal", async (req, res) => {
  await cachePurge(CACHE_PREFIX.gallery);
  res.json({ ok: true, echo: typeof req.body?.message === "string" ? req.body.message.slice(0, 200) : null });
});
