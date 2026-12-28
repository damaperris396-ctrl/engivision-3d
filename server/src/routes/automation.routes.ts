import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../auth.js";
import { prisma } from "../db.js";
import { enqueue, QUEUE_NAMES } from "../messaging.js";
import { generateCaptionCopy } from "../social/copy.js";
import { cleanText } from "../sanitize.js";
import { seedSampleVideosForUser } from "../seed-bootstrap.js";
import { putObject } from "../storage.js";
import { isStorageConfigured } from "../config.js";
import { notifyManualModeActivated } from "../services/alerts.js";
import { checkProhibitedContent, scanBodyForInjection } from "../services/security.js";

export const videosRouter = Router();
export const postsRouter = Router();
export const commentsRouter = Router();
export const settingsRouter = Router();

/* -------------------------------------------------------------------------- */
/*  Videos — generate a 9:16 before/after short                                */
/* -------------------------------------------------------------------------- */

const generateVideoSchema = z.object({
  projectId: z.string().min(1),
  title: z.string().max(140).optional(),
});

videosRouter.get("/", requireAuth, async (req, res) => {
  // Lazily give the user the 5 playable sample test videos so the Social
  // Videos library is immediately usable for previewing + scheduling.
  await seedSampleVideosForUser(req.user!.id).catch(() => undefined);

  const videos = await prisma.socialVideo.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: "desc" },
    include: { project: { select: { name: true, renderedImage: true, sourceImageUrl: true } } },
  });
  res.json({ videos });
});

/**
 * Upload a video from the user's device into the scheduling library.
 * Accepts a base64 data URL (client reads the file) or a hosted https URL.
 * Large files go to S3-compatible object storage when configured; otherwise
 * the data URL is kept inline (bounded) so local dev works without storage.
 */
const uploadVideoSchema = z.object({
  title: z.string().min(1).max(140),
  videoUrl: z.string().min(1),
  durationSec: z.number().int().min(1).max(600).optional(),
  fileName: z.string().max(200).optional(),
});

videosRouter.post("/upload", requireAuth, async (req, res) => {
  if (scanBodyForInjection(req, "videos/upload")) {
    res.status(400).json({ error: "Request rejected: unsafe input detected" });
    return;
  }
  const parsed = uploadVideoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const blockedCheck = await checkProhibitedContent(`${parsed.data.title} ${parsed.data.fileName ?? ""}`, {
    source: "video upload description",
    req,
    userId: req.user!.id,
  });
  if (blockedCheck.blocked) {
    res.status(422).json({ error: "This content violates our prohibited content & weapons safety policy and was blocked.", keyword: blockedCheck.keyword });
    return;
  }
  const data = parsed.data;
  const title = cleanText(data.title, 140);
  let videoUrl = data.videoUrl;
  let videoFileKey: string | null = null;

  if (videoUrl.startsWith("data:")) {
    const match = /^data:([^;,]+)?;base64,(.*)$/s.exec(videoUrl);
    if (!match) {
      res.status(400).json({ error: "Unsupported video payload" });
      return;
    }
    const contentType = match[1] ?? "video/mp4";
    if (!contentType.startsWith("video/")) {
      res.status(400).json({ error: "Only video files are accepted" });
      return;
    }
    const buffer = Buffer.from(match[2] ?? "", "base64");
    if (buffer.length > 200 * 1024 * 1024) {
      res.status(413).json({ error: "Video is too large (max 200 MB)" });
      return;
    }
    if (isStorageConfigured()) {
      const ext = contentType.includes("webm") ? "webm" : contentType.includes("quicktime") ? "mov" : "mp4";
      const key = `uploads/${req.user!.id}/${Date.now()}.${ext}`;
      const stored = await putObject(key, buffer, contentType);
      videoUrl = stored.url;
      videoFileKey = stored.key;
    } else if (buffer.length > 8 * 1024 * 1024) {
      res.status(413).json({ error: "Object storage is not configured — uploads are limited to 8 MB in local dev" });
      return;
    }
  } else if (!/^https?:\/\//i.test(videoUrl)) {
    res.status(400).json({ error: "Video must be an uploaded file or an https URL" });
    return;
  }

  const video = await prisma.socialVideo.create({
    data: {
      userId: req.user!.id,
      title,
      hook: title,
      voiceover: title,
      hashtags: ["#pandadraft", "#upload"],
      videoUrl,
      videoFileKey,
      durationSec: data.durationSec ?? 15,
      status: "READY",
      source: "UPLOAD",
    },
  });
  res.status(201).json({ video });
});

videosRouter.post("/generate", requireAuth, async (req, res) => {
  const parsed = generateVideoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const blockedCheck = await checkProhibitedContent(`${parsed.data.title ?? ""}`, {
    source: "video generation prompt",
    req,
    userId: req.user!.id,
  });
  if (blockedCheck.blocked) {
    res.status(422).json({ error: "This content violates our prohibited content & weapons safety policy and was blocked.", keyword: blockedCheck.keyword });
    return;
  }
  const project = await prisma.project.findUnique({ where: { id: parsed.data.projectId } });
  if (!project || project.userId !== req.user!.id) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  if (!project.renderedImage) {
    res.status(400).json({ error: "Render the 3D view before generating a social video" });
    return;
  }

  const copy = await generateCaptionCopy({
    projectName: project.name,
    style: project.style,
  });

  const video = await prisma.socialVideo.create({
    data: {
      userId: req.user!.id,
      projectId: project.id,
      title: parsed.data.title?.trim() || copy.title,
      hook: copy.hook,
      voiceover: copy.voiceover,
      captions: copy.captions as object,
      hashtags: copy.hashtags,
      status: "QUEUED",
    },
  });

  await enqueue(QUEUE_NAMES.video, "assemble", { videoId: video.id });
  res.status(202).json({ video });
});

videosRouter.delete("/:id", requireAuth, async (req, res) => {
  const video = await prisma.socialVideo.findUnique({ where: { id: req.params.id } });
  if (!video || video.userId !== req.user!.id) {
    res.status(404).json({ error: "Video not found" });
    return;
  }
  await prisma.socialVideo.delete({ where: { id: video.id } });
  res.json({ deleted: true });
});

/* -------------------------------------------------------------------------- */
/*  Scheduled posts — content queue & calendar                                 */
/* -------------------------------------------------------------------------- */

const createPostSchema = z.object({
  videoId: z.string().min(1),
  accountIds: z.array(z.string().min(1)).min(1),
  scheduledFor: z.string().datetime(),
  caption: z.string().max(2200).optional(),
  hashtags: z.array(z.string()).optional(),
  commentText: z.string().max(500).optional(),
  approvalMode: z.boolean().optional(),
  autopilot: z.boolean().optional(),
});

postsRouter.get("/", requireAuth, async (req, res) => {
  const from = typeof req.query.from === "string" ? new Date(req.query.from) : undefined;
  const to = typeof req.query.to === "string" ? new Date(req.query.to) : undefined;
  const posts = await prisma.scheduledPost.findMany({
    where: {
      userId: req.user!.id,
      ...(from || to
        ? { scheduledFor: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
    },
    orderBy: { scheduledFor: "asc" },
    include: {
      video: { include: { project: { select: { name: true, renderedImage: true } } } },
      account: { select: { accountName: true, platform: true, status: true } },
    },
  });
  res.json({ posts });
});

postsRouter.post("/", requireAuth, async (req, res) => {
  if (scanBodyForInjection(req, "posts/create")) {
    res.status(400).json({ error: "Request rejected: unsafe input detected" });
    return;
  }
  const parsed = createPostSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const data = parsed.data;
  const blockedCheck = await checkProhibitedContent(
    `${data.caption ?? ""} ${data.commentText ?? ""} ${(data.hashtags ?? []).join(" ")}`,
    { source: "scheduled post caption/comment", req, userId: req.user!.id },
  );
  if (blockedCheck.blocked) {
    res.status(422).json({ error: "This content violates our prohibited content & weapons safety policy and was blocked.", keyword: blockedCheck.keyword });
    return;
  }
  const [video, accounts] = await Promise.all([
    prisma.socialVideo.findUnique({ where: { id: data.videoId } }),
    prisma.socialAccount.findMany({ where: { id: { in: data.accountIds }, userId: req.user!.id } }),
  ]);
  if (!video || video.userId !== req.user!.id) {
    res.status(404).json({ error: "Video not found" });
    return;
  }
  if (accounts.length !== data.accountIds.length) {
    res.status(400).json({ error: "One or more social accounts are not connected" });
    return;
  }

  const settings = await prisma.appSetting.findUnique({ where: { userId: req.user!.id } });
  const scheduledFor = new Date(data.scheduledFor);
  const approvalMode = data.approvalMode ?? settings?.approvalMode ?? true;
  const autopilot = data.autopilot ?? false;

  const posts = await prisma.$transaction(
    accounts.map((account) =>
      prisma.scheduledPost.create({
        data: {
          userId: req.user!.id,
          videoId: video.id,
          accountId: account.id,
          platform: account.platform,
          caption: data.caption ?? video.hook,
          hashtags: data.hashtags ?? video.hashtags,
          commentText: data.commentText ?? settings?.firstComment ?? null,
          scheduledFor,
          approvalMode,
          autopilot: autopilot || !approvalMode,
          status: approvalMode && !autopilot ? "PENDING_APPROVAL" : "QUEUED",
        },
      }),
    ),
  );
  res.status(201).json({ posts });
});

postsRouter.patch("/:id", requireAuth, async (req, res) => {
  const parsed = z
    .object({
      caption: z.string().max(2200).optional(),
      hashtags: z.array(z.string()).optional(),
      commentText: z.string().max(500).nullable().optional(),
      scheduledFor: z.string().datetime().optional(),
      status: z.enum(["DRAFT", "QUEUED", "PENDING_APPROVAL", "CANCELLED"]).optional(),
      autopilot: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const post = await prisma.scheduledPost.findUnique({ where: { id: req.params.id } });
  if (!post || post.userId !== req.user!.id) {
    res.status(404).json({ error: "Post not found" });
    return;
  }
  const data = parsed.data;
  const blockedCheck = await checkProhibitedContent(`${data.caption ?? ""} ${data.commentText ?? ""} ${(data.hashtags ?? []).join(" ")}`, {
    source: "scheduled post caption/comment",
    req,
    userId: req.user!.id,
  });
  if (blockedCheck.blocked) {
    res.status(422).json({ error: "This content violates our prohibited content & weapons safety policy and was blocked.", keyword: blockedCheck.keyword });
    return;
  }
  const updated = await prisma.scheduledPost.update({
    where: { id: post.id },
    data: {
      ...(data.caption !== undefined ? { caption: data.caption } : {}),
      ...(data.hashtags !== undefined ? { hashtags: data.hashtags } : {}),
      ...(data.commentText !== undefined ? { commentText: data.commentText } : {}),
      ...(data.scheduledFor !== undefined ? { scheduledFor: new Date(data.scheduledFor) } : {}),
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(data.autopilot !== undefined ? { autopilot: data.autopilot, approvalMode: !data.autopilot } : {}),
    },
  });
  res.json({ post: updated });
});

/** Approve a PENDING_APPROVAL post so the worker will publish it on schedule. */
postsRouter.post("/:id/approve", requireAuth, async (req, res) => {
  const post = await prisma.scheduledPost.findUnique({ where: { id: req.params.id } });
  if (!post || post.userId !== req.user!.id) {
    res.status(404).json({ error: "Post not found" });
    return;
  }
  if (post.status !== "PENDING_APPROVAL" && post.status !== "DRAFT") {
    res.status(409).json({ error: "Post is not awaiting approval" });
    return;
  }
  const updated = await prisma.scheduledPost.update({
    where: { id: post.id },
    data: { status: "QUEUED", approvalMode: false, autopilot: true },
  });
  res.json({ post: updated });
});

postsRouter.post("/:id/publish-now", requireAuth, async (req, res) => {
  const post = await prisma.scheduledPost.findUnique({ where: { id: req.params.id } });
  if (!post || post.userId !== req.user!.id) {
    res.status(404).json({ error: "Post not found" });
    return;
  }
  const updated = await prisma.scheduledPost.update({
    where: { id: post.id },
    data: { status: "QUEUED", scheduledFor: new Date(), autopilot: true, approvalMode: false },
  });
  await enqueue(QUEUE_NAMES.publish, "publish", { postId: updated.id });
  res.json({ post: updated });
});

postsRouter.delete("/:id", requireAuth, async (req, res) => {
  const post = await prisma.scheduledPost.findUnique({ where: { id: req.params.id } });
  if (!post || post.userId !== req.user!.id) {
    res.status(404).json({ error: "Post not found" });
    return;
  }
  await prisma.scheduledPost.delete({ where: { id: post.id } });
  res.json({ deleted: true });
});

/* -------------------------------------------------------------------------- */
/*  Comments inbox + manual reply                                              */
/* -------------------------------------------------------------------------- */

commentsRouter.get("/", requireAuth, async (req, res) => {
  const comments = await prisma.commentLog.findMany({
    where: { post: { userId: req.user!.id } },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { post: { select: { platform: true, postUrl: true, video: { select: { title: true } } } } },
  });
  res.json({ comments });
});

/* -------------------------------------------------------------------------- */
/*  Settings (automation preferences)                                          */
/* -------------------------------------------------------------------------- */

const settingsSchema = z.object({
  autopilot: z.boolean().optional(),
  approvalMode: z.boolean().optional(),
  operationMode: z.enum(["auto", "manual"]).optional(),
  nicheKeywords: z.array(z.string().max(60)).max(30).optional(),
  dailyNicheCommentsLimit: z.number().int().min(0).max(100).optional(),
  activeHoursStart: z.number().int().min(0).max(23).optional(),
  activeHoursEnd: z.number().int().min(0).max(24).optional(),
  recurringSlots: z
    .array(z.object({ time: z.string().regex(/^\d{2}:\d{2}$/), platforms: z.array(z.string().max(60)) }))
    .optional(),
  commentGuidelines: z.string().max(2000).optional(),
  firstComment: z.string().max(500).optional(),
});

settingsRouter.get("/", requireAuth, async (req, res) => {
  const settings = await prisma.appSetting.upsert({
    where: { userId: req.user!.id },
    create: { userId: req.user!.id },
    update: {},
  });
  res.json({ settings });
});

settingsRouter.put("/", requireAuth, async (req, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const data = {
    ...parsed.data,
    ...(parsed.data.operationMode !== undefined
      ? {
          operationMode: parsed.data.operationMode,
          // Manual mode pauses autoposting + drip commenting and routes AI
          // output into the Pending Approval queue; auto is hands-off.
          autopilot: parsed.data.operationMode === "auto",
          approvalMode: parsed.data.operationMode === "manual",
        }
      : {}),
    ...(parsed.data.nicheKeywords !== undefined
      ? { nicheKeywords: parsed.data.nicheKeywords.map((k) => cleanText(k, 60)).filter(Boolean) }
      : {}),
    ...(parsed.data.commentGuidelines !== undefined
      ? { commentGuidelines: cleanText(parsed.data.commentGuidelines, 2000) }
      : {}),
    ...(parsed.data.firstComment !== undefined
      ? { firstComment: cleanText(parsed.data.firstComment, 500) }
      : {}),
  };
  const blockedCheck = await checkProhibitedContent(`${parsed.data.firstComment ?? ""} ${parsed.data.commentGuidelines ?? ""}`, {
    source: "automation comment settings",
    req,
    userId: req.user!.id,
  });
  if (blockedCheck.blocked) {
    res.status(422).json({ error: "This content violates our prohibited content & weapons safety policy and was blocked.", keyword: blockedCheck.keyword });
    return;
  }
  const existingSettings = await prisma.appSetting.findUnique({
    where: { userId: req.user!.id },
    select: { operationMode: true },
  });
  const settings = await prisma.appSetting.upsert({
    where: { userId: req.user!.id },
    create: { userId: req.user!.id, ...data },
    update: data,
  });
  // Same Manual-mode alert trigger as PUT /api/autonomy/mode.
  if (
    parsed.data.operationMode === "manual" &&
    existingSettings?.operationMode !== "manual"
  ) {
    await notifyManualModeActivated({ id: req.user!.id, email: req.user!.email }).catch(() => undefined);
  }
  res.json({ settings });
});
