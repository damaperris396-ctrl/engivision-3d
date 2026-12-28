import { Router } from "express";
import { z } from "zod";

import { config } from "../config.js";
import { optionalAuth, requireAuth } from "../auth.js";
import { prisma } from "../db.js";
import { CACHE_PREFIX, cacheGet, cachePurge, cacheSet } from "../redis.js";
import { cleanText } from "../sanitize.js";
import { deleteObjects, putObject } from "../storage.js";
import { checkProhibitedContent, scanBodyForInjection } from "../services/security.js";

export const projectsRouter = Router();

const createSchema = z.object({
  name: z.string().min(1).max(120),
  style: z.string().max(60).optional(),
  lighting: z.number().min(0).max(1).optional(),
  sourceImage: z.string().min(1), // data URL or hosted URL
  renderedImage: z.string().optional(),
  isPublic: z.boolean().optional(),
});

const updateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  style: z.string().max(60).optional(),
  lighting: z.number().min(0).max(1).optional(),
  isPublic: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  renderedImage: z.string().optional(),
  status: z.enum(["DRAFT", "RENDERING", "READY", "FAILED"]).optional(),
});

/** Uploads a data-URL image to object storage; returns null when it's already a URL. */
async function persistDataUrl(key: string, dataUrl: string | undefined): Promise<{ url: string; key: string } | null> {
  if (!dataUrl || !dataUrl.startsWith("data:")) return null;
  const match = /^data:([^;,]+)?;base64,(.*)$/s.exec(dataUrl);
  if (!match) return null;
  const contentType = match[1] ?? "image/png";
  const buffer = Buffer.from(match[2] ?? "", "base64");
  const stored = await putObject(key, buffer, contentType);
  return { url: stored.url, key: stored.key };
}

const listAllSchema = z.object({
  scope: z.enum(["mine", "community"]).optional(),
  style: z.string().max(60).optional(),
});

projectsRouter.get("/", optionalAuth, async (req, res) => {
  const parsed = listAllSchema.safeParse(req.query);
  const scope = parsed.success ? (parsed.data.scope ?? "mine") : "mine";
  const style = parsed.success ? parsed.data.style : undefined;
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(48, Math.max(1, Number(req.query.pageSize ?? 24)));

  const where =
    scope === "community"
      ? { isPublic: true, ...(style ? { style } : {}) }
      : { userId: req.user?.id ?? "__none__" };

  const select = {
    id: true,
    userId: true,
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
    user: { select: { name: true } },
  } as const;

  // Community gallery is public and hot → serve from Redis cache per page/style.
  const cacheKey = `${CACHE_PREFIX.gallery}${style ?? "all"}:${page}:${pageSize}`;
  if (scope === "community" && page === 1) {
    const cached = await cacheGet<unknown>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
  }

  const [projects, total] = await Promise.all([
    prisma.project.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select,
    }),
    prisma.project.count({ where }),
  ]);

  const payload = { projects, total, page, pageSize };
  if (scope === "community" && page === 1) {
    await cacheSet(cacheKey, payload, config.cache.galleryTtlSeconds);
  }
  res.json(payload);
});

projectsRouter.get("/:id", optionalAuth, async (req, res) => {
  const project = await prisma.project.findUnique({
    where: { id: req.params.id },
    include: { user: { select: { name: true, email: true } } },
  });
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const isOwner = req.user?.id === project.userId;
  if (!project.isPublic && !isOwner) {
    res.status(403).json({ error: "This project is private" });
    return;
  }
  res.json({ project });
});

projectsRouter.post("/", requireAuth, async (req, res) => {
  if (scanBodyForInjection(req, "projects/create")) {
    res.status(400).json({ error: "Request rejected: unsafe input detected" });
    return;
  }
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  // Content & weapons safety filter: block prohibited upload descriptions / prompts.
  const blockedCheck = await checkProhibitedContent(`${parsed.data.name} ${parsed.data.style ?? ""}`, {
    source: "project upload description",
    req,
    userId: req.user!.id,
  });
  if (blockedCheck.blocked) {
    res.status(422).json({ error: "This content violates our prohibited content & weapons safety policy and was blocked.", keyword: blockedCheck.keyword });
    return;
  }
  const userId = req.user!.id;
  const project = await prisma.project.create({
    data: {
      userId,
      name: cleanText(parsed.data.name, 120),
      style: cleanText(parsed.data.style, 60) || "Modern Minimalist",
      lighting: parsed.data.lighting ?? 0.65,
      sourceImageUrl: parsed.data.sourceImage,
      renderedImage: parsed.data.renderedImage,
      isPublic: parsed.data.isPublic ?? false,
      status: parsed.data.renderedImage ? "READY" : "DRAFT",
    },
  });

  // Move large data URLs into object storage so DB rows stay small.
  const source = await persistDataUrl(`projects/${project.id}/source.png`, parsed.data.sourceImage);
  const rendered = await persistDataUrl(`projects/${project.id}/rendered.png`, parsed.data.renderedImage);
  if (source || rendered) {
    const updated = await prisma.project.update({
      where: { id: project.id },
      data: {
        ...(source ? { sourceFileKey: source.key, sourceImageUrl: source.url } : {}),
        ...(rendered ? { outputFileKey: rendered.key, renderedImage: rendered.url } : {}),
      },
    });
    await cachePurge(CACHE_PREFIX.gallery);
    res.status(201).json({ project: updated });
    return;
  }
  await cachePurge(CACHE_PREFIX.gallery);
  res.status(201).json({ project });
});

projectsRouter.patch("/:id", requireAuth, async (req, res) => {
  if (scanBodyForInjection(req, "projects/update")) {
    res.status(400).json({ error: "Request rejected: unsafe input detected" });
    return;
  }
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const blockedCheck = await checkProhibitedContent(`${parsed.data.name ?? ""} ${parsed.data.style ?? ""}`, {
    source: "project update description",
    req,
    userId: req.user!.id,
  });
  if (blockedCheck.blocked) {
    res.status(422).json({ error: "This content violates our prohibited content & weapons safety policy and was blocked.", keyword: blockedCheck.keyword });
    return;
  }
  const existing = await prisma.project.findUnique({ where: { id: req.params.id } });
  if (!existing) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  if (existing.userId !== req.user!.id && req.user!.role !== "ADMIN") {
    res.status(403).json({ error: "Not allowed" });
    return;
  }

  const { renderedImage, ...rest } = parsed.data;
  const rendered = await persistDataUrl(`projects/${existing.id}/rendered.png`, renderedImage);
  const project = await prisma.project.update({
    where: { id: existing.id },
    data: {
      ...rest,
      ...(rest.name !== undefined ? { name: cleanText(rest.name, 120) } : {}),
      ...(rendered ? { outputFileKey: rendered.key, renderedImage: rendered.url } : {}),
      ...(rest.isPublic === false ? { isFeatured: false } : {}),
    },
  });
  await cachePurge(CACHE_PREFIX.gallery);
  res.json({ project });
});

/**
 * Permanently deletes a project, its videos, and BOTH cloud files
 * (2D input + 3D output).
 */
projectsRouter.delete("/:id", requireAuth, async (req, res) => {
  const existing = await prisma.project.findUnique({
    where: { id: req.params.id },
    include: { videos: { select: { videoFileKey: true } } },
  });
  if (!existing) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  if (existing.userId !== req.user!.id && req.user!.role !== "ADMIN") {
    res.status(403).json({ error: "Not allowed" });
    return;
  }

  const keys = [
    existing.sourceFileKey,
    existing.outputFileKey,
    ...existing.videos.map((video) => video.videoFileKey),
  ];
  await deleteObjects(keys);
  await prisma.project.delete({ where: { id: existing.id } });
  await cachePurge(CACHE_PREFIX.gallery);
  res.json({ deleted: true, id: existing.id });
});
