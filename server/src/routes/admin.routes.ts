import { Router } from "express";
import { z } from "zod";

import { requireAdmin, destroyAllUserSessions } from "../auth.js";
import { prisma } from "../db.js";
import { CACHE_PREFIX, cacheDel, cachePurge } from "../redis.js";
import { cleanMultiline, cleanSlug, cleanText, cleanUrl } from "../sanitize.js";
import { deleteObjects } from "../storage.js";
import { encryptSecret } from "../crypto.js";
import { defaultSiteSettings, getSiteSettings, invalidateSiteSettings, type FooterLink, type LegalPolicies } from "../site-settings.js";
import {
  clearAllAlerts,
  createAlert,
  listAlerts,
  markAlertRead,
  markAllAlertsRead,
  resolveAdminAlertEmail,
  unreadAlertCount,
} from "../services/alerts.js";

export const adminRouter = Router();

// Every route in this router is behind server-side RBAC.
adminRouter.use(requireAdmin);

/* -------------------------------------------------------------------------- */
/*  Overview                                                                  */
/* -------------------------------------------------------------------------- */

adminRouter.get("/overview", async (_req, res) => {
  const [users, projects, publicProjects, videos, scheduledPosts, socialAccounts, comments, adminEntries] =
    await Promise.all([
      prisma.user.count(),
      prisma.project.count(),
      prisma.project.count({ where: { isPublic: true } }),
      prisma.socialVideo.count(),
      prisma.scheduledPost.count(),
      prisma.socialAccount.count(),
      prisma.commentLog.count(),
      prisma.adminEntry.count(),
    ]);
  res.json({
    counts: { users, projects, publicProjects, videos, scheduledPosts, socialAccounts, comments, adminEntries },
  });
});

/* -------------------------------------------------------------------------- */
/*  Administrator directory (add / delete admins, persisted + cache invalidated) */
/* -------------------------------------------------------------------------- */

adminRouter.get("/admins", async (_req, res) => {
  const entries = await prisma.adminEntry.findMany({ orderBy: { createdAt: "asc" } });
  res.json({ admins: entries });
});

const adminSchema = z.object({ identifier: z.string().min(1).max(200) });

adminRouter.post("/admins", async (req, res) => {
  const parsed = adminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const identifier = cleanText(parsed.data.identifier, 200).toLowerCase();
  const existing = await prisma.adminEntry.findUnique({ where: { identifier } });
  if (existing) {
    res.json({ admin: existing });
    return;
  }
  const admin = await prisma.adminEntry.create({
    data: { identifier, createdBy: req.user!.id },
  });
  await cacheDel(CACHE_PREFIX.publicSettings);
  res.status(201).json({ admin });
});

adminRouter.delete("/admins/:id", async (req, res) => {
  const entry = await prisma.adminEntry.findUnique({ where: { id: req.params.id } });
  if (!entry) {
    res.status(404).json({ error: "Admin not found" });
    return;
  }
  if (entry.isRoot) {
    res.status(409).json({ error: "Cannot remove the root administrator" });
    return;
  }
  await prisma.adminEntry.delete({ where: { id: entry.id } });
  res.json({ deleted: true });
});

/* -------------------------------------------------------------------------- */
/*  Projects manager (search, paginate, feature/toggle/delete any project)     */
/* -------------------------------------------------------------------------- */

adminRouter.get("/projects", async (req, res) => {
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize ?? 20)));
  const search = cleanText(req.query.search, 100);
  const where = search
    ? { OR: [{ name: { contains: search, mode: "insensitive" as const } }] }
    : {};

  const [items, total] = await Promise.all([
    prisma.project.findMany({
      where,
      orderBy: { createdAt: "desc" },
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
        renderedImage: true,
        sourceImageUrl: true,
        createdAt: true,
        user: { select: { name: true, email: true } },
      },
    }),
    prisma.project.count({ where }),
  ]);

  res.json({ projects: items, total, page, pageSize });
});

const projectPatchSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  isPublic: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  style: z.string().max(60).optional(),
});

adminRouter.patch("/projects/:id", async (req, res) => {
  const parsed = projectPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const data = parsed.data;
  const project = await prisma.project.update({
    where: { id: req.params.id },
    data: {
      ...(data.name !== undefined ? { name: cleanText(data.name, 120) } : {}),
      ...(data.isPublic !== undefined ? { isPublic: data.isPublic } : {}),
      ...(data.isFeatured !== undefined ? { isFeatured: data.isFeatured } : {}),
      ...(data.style !== undefined ? { style: cleanText(data.style, 60) } : {}),
      ...(data.isPublic === false ? { isFeatured: false } : {}),
    },
  });
  await purgeGalleryCache();
  res.json({ project });
});

adminRouter.delete("/projects/:id", async (req, res) => {
  const existing = await prisma.project.findUnique({
    where: { id: req.params.id },
    include: { videos: { select: { videoFileKey: true } } },
  });
  if (!existing) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  await deleteObjects([
    existing.sourceFileKey,
    existing.outputFileKey,
    ...existing.videos.map((video) => video.videoFileKey),
  ]);
  await prisma.project.delete({ where: { id: existing.id } });
  await purgeGalleryCache();
  res.json({ deleted: true, id: existing.id });
});

async function purgeGalleryCache() {
  await cachePurge(CACHE_PREFIX.gallery);
}

/* -------------------------------------------------------------------------- */
/*  AI models & prompt presets manager                                        */
/* -------------------------------------------------------------------------- */

const presetSchema = z.object({
  name: z.string().min(1).max(120),
  provider: z.string().max(40).default("gemini"),
  model: z.string().min(1).max(120),
  prompt: z.string().max(20000).default("Render the 2D floor plan as a photorealistic top-down 3D architectural visualization."),
  style: z.string().max(60).default("*"),
  type: z.enum(["RENDER", "VIDEO", "TEXT"]).optional(),
  endpointUrl: z.string().max(500).optional(),
  apiKey: z.string().max(500).optional(),
  priority: z.number().int().min(1).max(999).optional(),
  dailyLimit: z.number().int().min(0).max(100000).optional(),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});

function publicPreset(preset: {
  id: string;
  name: string;
  provider: string;
  model: string;
  prompt: string;
  style: string;
  type: string;
  endpointUrl: string | null;
  apiKey: string | null;
  priority: number;
  dailyLimit: number;
  requestsToday: number;
  status: string;
  quotaResetAt: Date | null;
  isActive: boolean;
  isDefault: boolean;
  isBuiltIn: boolean;
}) {
  return {
    id: preset.id,
    name: preset.name,
    provider: preset.provider,
    model: preset.model,
    prompt: preset.prompt,
    style: preset.style,
    type: preset.type,
    endpointUrl: preset.endpointUrl,
    hasApiKey: Boolean(preset.apiKey),
    priority: preset.priority,
    dailyLimit: preset.dailyLimit,
    requestsToday: preset.requestsToday,
    status: preset.status,
    quotaResetAt: preset.quotaResetAt ? preset.quotaResetAt.toISOString() : null,
    isActive: preset.isActive,
    isDefault: preset.isDefault,
    isBuiltIn: preset.isBuiltIn,
  };
}

adminRouter.get("/ai-presets", async (_req, res) => {
  const presets = await prisma.aiModelPreset.findMany({ orderBy: [{ type: "asc" }, { createdAt: "asc" }] });
  res.json({ presets: presets.map(publicPreset) });
});

adminRouter.post("/ai-presets", async (req, res) => {
  const parsed = presetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const data = parsed.data;
  if (data.isDefault) {
    await prisma.aiModelPreset.updateMany({ data: { isDefault: false } });
  }
  const preset = await prisma.aiModelPreset.create({
    data: {
      name: cleanText(data.name, 120),
      provider: cleanText(data.provider, 40),
      model: cleanText(data.model, 120),
      prompt: cleanMultiline(data.prompt, 20000),
      style: cleanText(data.style, 60) || "*",
      type: data.type ?? "RENDER",
      endpointUrl: cleanUrl(data.endpointUrl),
      apiKey: data.apiKey ? encryptSecret(data.apiKey) : null,
      priority: data.priority ?? 10,
      dailyLimit: data.dailyLimit ?? 100,
      isActive: data.isActive ?? true,
      isDefault: data.isDefault ?? false,
    },
  });
  await cacheDel(CACHE_PREFIX.aiModels);
  await cacheDel(CACHE_PREFIX.aiPresetsPublic);
  res.status(201).json({ preset: publicPreset(preset) });
});

adminRouter.patch("/ai-presets/:id", async (req, res) => {
  const parsed = presetSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const data = parsed.data;
  if (data.isDefault) {
    await prisma.aiModelPreset.updateMany({ data: { isDefault: false } });
  }
  const preset = await prisma.aiModelPreset.update({
    where: { id: req.params.id },
    data: {
      ...(data.name !== undefined ? { name: cleanText(data.name, 120) } : {}),
      ...(data.provider !== undefined ? { provider: cleanText(data.provider, 40) } : {}),
      ...(data.model !== undefined ? { model: cleanText(data.model, 120) } : {}),
      ...(data.prompt !== undefined ? { prompt: cleanMultiline(data.prompt, 20000) } : {}),
      ...(data.style !== undefined ? { style: cleanText(data.style, 60) || "*" } : {}),
      ...(data.type !== undefined ? { type: data.type } : {}),
      ...(data.endpointUrl !== undefined ? { endpointUrl: cleanUrl(data.endpointUrl) } : {}),
      ...(data.apiKey !== undefined && data.apiKey.length > 0 ? { apiKey: encryptSecret(data.apiKey) } : {}),
      ...(data.priority !== undefined ? { priority: data.priority } : {}),
      ...(data.dailyLimit !== undefined ? { dailyLimit: data.dailyLimit } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      ...(data.isDefault !== undefined ? { isDefault: data.isDefault } : {}),
    },
  });
  await cacheDel(CACHE_PREFIX.aiModels);
  await cacheDel(CACHE_PREFIX.aiPresetsPublic);
  res.json({ preset: publicPreset(preset) });
});

adminRouter.delete("/ai-presets/:id", async (req, res) => {
  const existing = await prisma.aiModelPreset.findUnique({ where: { id: req.params.id } });
  if (!existing) {
    res.status(404).json({ error: "Preset not found" });
    return;
  }
  await prisma.aiModelPreset.delete({ where: { id: existing.id } });
  await cacheDel(CACHE_PREFIX.aiModels);
  await cacheDel(CACHE_PREFIX.aiPresetsPublic);
  res.json({ deleted: true });
});

/* -------------------------------------------------------------------------- */
/*  Social platforms manager (built-in + custom)                              */
/* -------------------------------------------------------------------------- */

const platformSchema = z.object({
  slug: z.string().min(1).max(60),
  name: z.string().min(1).max(80),
  brandColor: z.string().max(30).optional(),
  connectionMode: z.enum(["OAUTH", "BEARER_TOKEN", "WEBHOOK"]).default("BEARER_TOKEN"),
  authUrl: z.string().optional(),
  tokenUrl: z.string().optional(),
  publishEndpoint: z.string().optional(),
  commentEndpoint: z.string().optional(),
  webhookUrl: z.string().optional(),
  enabled: z.boolean().optional(),
});

adminRouter.get("/platforms", async (_req, res) => {
  const platforms = await prisma.socialPlatformDefinition.findMany({
    orderBy: [{ isBuiltIn: "desc" }, { name: "asc" }],
  });
  res.json({ platforms });
});

adminRouter.post("/platforms", async (req, res) => {
  const parsed = platformSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const data = parsed.data;
  const slug = cleanSlug(data.slug);
  const existing = await prisma.socialPlatformDefinition.findUnique({ where: { slug } });
  if (existing) {
    res.status(409).json({ error: "A platform with that slug already exists" });
    return;
  }
  const platform = await prisma.socialPlatformDefinition.create({
    data: {
      slug,
      name: cleanText(data.name, 80),
      brandColor: cleanText(data.brandColor ?? "#5B4FE9", 30),
      connectionMode: data.connectionMode,
      authUrl: cleanUrl(data.authUrl),
      tokenUrl: cleanUrl(data.tokenUrl),
      publishEndpoint: cleanUrl(data.publishEndpoint),
      commentEndpoint: cleanUrl(data.commentEndpoint),
      webhookUrl: cleanUrl(data.webhookUrl),
      enabled: data.enabled ?? true,
      createdBy: req.user!.id,
    },
  });
  await cacheDel(CACHE_PREFIX.platformDefs);
  res.status(201).json({ platform });
});

adminRouter.patch("/platforms/:id", async (req, res) => {
  const parsed = platformSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const data = parsed.data;
  const platform = await prisma.socialPlatformDefinition.update({
    where: { id: req.params.id },
    data: {
      ...(data.name !== undefined ? { name: cleanText(data.name, 80) } : {}),
      ...(data.brandColor !== undefined ? { brandColor: cleanText(data.brandColor, 30) } : {}),
      ...(data.connectionMode !== undefined ? { connectionMode: data.connectionMode } : {}),
      ...(data.authUrl !== undefined ? { authUrl: cleanUrl(data.authUrl) } : {}),
      ...(data.tokenUrl !== undefined ? { tokenUrl: cleanUrl(data.tokenUrl) } : {}),
      ...(data.publishEndpoint !== undefined ? { publishEndpoint: cleanUrl(data.publishEndpoint) } : {}),
      ...(data.commentEndpoint !== undefined ? { commentEndpoint: cleanUrl(data.commentEndpoint) } : {}),
      ...(data.webhookUrl !== undefined ? { webhookUrl: cleanUrl(data.webhookUrl) } : {}),
      ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
    },
  });
  await cacheDel(CACHE_PREFIX.platformDefs);
  res.json({ platform });
});

adminRouter.delete("/platforms/:id", async (req, res) => {
  const platform = await prisma.socialPlatformDefinition.findUnique({ where: { id: req.params.id } });
  if (!platform) {
    res.status(404).json({ error: "Platform not found" });
    return;
  }
  if (platform.isBuiltIn) {
    res.status(409).json({ error: "Built-in platforms cannot be deleted (disable instead)" });
    return;
  }
  await prisma.socialPlatformDefinition.delete({ where: { id: platform.id } });
  await cacheDel(CACHE_PREFIX.platformDefs);
  res.json({ deleted: true });
});

/* -------------------------------------------------------------------------- */
/*  Social videos / scheduled posts / comments (moderation)                   */
/* -------------------------------------------------------------------------- */

adminRouter.get("/videos", async (req, res) => {
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize ?? 20)));
  const [videos, total] = await Promise.all([
    prisma.socialVideo.findMany({
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        title: true,
        status: true,
        videoUrl: true,
        createdAt: true,
        user: { select: { name: true, email: true } },
      },
    }),
    prisma.socialVideo.count(),
  ]);
  res.json({ videos, total, page, pageSize });
});

adminRouter.delete("/videos/:id", async (req, res) => {
  const video = await prisma.socialVideo.findUnique({ where: { id: req.params.id } });
  if (!video) {
    res.status(404).json({ error: "Video not found" });
    return;
  }
  await deleteObjects([video.videoFileKey]);
  await prisma.socialVideo.delete({ where: { id: video.id } });
  res.json({ deleted: true });
});

adminRouter.get("/posts", async (req, res) => {
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize ?? 20)));
  const [posts, total] = await Promise.all([
    prisma.scheduledPost.findMany({
      orderBy: { scheduledFor: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        platform: true,
        caption: true,
        status: true,
        scheduledFor: true,
        postUrl: true,
        user: { select: { name: true, email: true } },
      },
    }),
    prisma.scheduledPost.count(),
  ]);
  res.json({ posts, total, page, pageSize });
});

adminRouter.patch("/posts/:id", async (req, res) => {
  const parsed = z.object({ status: z.enum(["DRAFT", "QUEUED", "PENDING_APPROVAL", "CANCELLED", "FAILED"]) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const post = await prisma.scheduledPost.update({
    where: { id: req.params.id },
    data: { status: parsed.data.status },
  });
  res.json({ post });
});

adminRouter.delete("/posts/:id", async (req, res) => {
  await prisma.scheduledPost.delete({ where: { id: req.params.id } });
  res.json({ deleted: true });
});

adminRouter.get("/comments", async (req, res) => {
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize ?? 20)));
  const [comments, total] = await Promise.all([
    prisma.commentLog.findMany({
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        platform: true,
        authorName: true,
        text: true,
        classification: true,
        replyText: true,
        replyStatus: true,
        createdAt: true,
      },
    }),
    prisma.commentLog.count(),
  ]);
  res.json({ comments, total, page, pageSize });
});

adminRouter.delete("/comments/:id", async (req, res) => {
  await prisma.commentLog.delete({ where: { id: req.params.id } });
  res.json({ deleted: true });
});

/* -------------------------------------------------------------------------- */
/*  Users & data governance (real accounts only)                               */
/* -------------------------------------------------------------------------- */

adminRouter.get("/users", async (req, res) => {
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize ?? 20)));
  const search = cleanText(req.query.search, 100);
  const where = search
    ? {
      OR: [
        { email: { contains: search, mode: "insensitive" as const } },
        { username: { contains: search, mode: "insensitive" as const } },
        { name: { contains: search, mode: "insensitive" as const } },
      ],
    }
    : {};

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        email: true,
        username: true,
        name: true,
        role: true,
        status: true,
        ageConfirmed: true,
        lastLoginAt: true,
        createdAt: true,
        _count: { select: { projects: true, socialAccounts: true } },
      },
    }),
    prisma.user.count({ where }),
  ]);
  res.json({ users, total, page, pageSize });
});

adminRouter.patch("/users/:id", async (req, res) => {
  const parsed = z
    .object({
      role: z.enum(["USER", "ADMIN"]).optional(),
      status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  if (req.params.id === req.user!.id && parsed.data.status === "SUSPENDED") {
    res.status(409).json({ error: "You cannot suspend your own account" });
    return;
  }
  const user = await prisma.user.update({
    where: { id: req.params.id },
    data: parsed.data,
    select: { id: true, email: true, username: true, role: true, status: true },
  });
  if (parsed.data.status === "SUSPENDED") {
    await destroyAllUserSessions(user.id);
  }
  res.json({ user });
});

/** Admin-triggered permanent deletion of a user and all their data/files. */
adminRouter.delete("/users/:id", async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.params.id },
    include: {
      projects: {
        select: {
          sourceFileKey: true,
          outputFileKey: true,
          videos: { select: { videoFileKey: true } },
        },
      },
    },
  });
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  if (user.id === req.user!.id) {
    res.status(409).json({ error: "You cannot delete your own account from the admin panel" });
    return;
  }
  const keys = user.projects.flatMap((project) => [
    project.sourceFileKey,
    project.outputFileKey,
    ...project.videos.map((video) => video.videoFileKey),
  ]);
  await deleteObjects(keys);
  await destroyAllUserSessions(user.id);
  await prisma.user.delete({ where: { id: user.id } });
  await purgeGalleryCache();
  res.json({ deleted: true });
});

/* -------------------------------------------------------------------------- */
/*  Footer & site settings (brand, business details, links, legal policies)   */
/* -------------------------------------------------------------------------- */

const footerLinkSchema = z.object({
  label: z.string().min(1).max(60),
  href: z.string().min(1).max(300),
});

const siteSettingsSchema = z.object({
  brandTitle: z.string().max(80).optional(),
  tagline: z.string().max(240).optional(),
  businessName: z.string().max(120).optional(),
  address: z.string().max(300).optional(),
  registrationId: z.string().max(80).optional(),
  supportEmail: z.string().email().max(200).optional(),
  copyrightLine: z.string().max(240).optional(),
  adminAlertEmail: z.union([z.string().email().max(200), z.literal("")]).optional(),
  footerLinks: z.array(footerLinkSchema).max(12).optional(),
  legalPolicies: z
    .object({
      privacy: z.string().max(20000).optional(),
      terms: z.string().max(20000).optional(),
      refund: z.string().max(20000).optional(),
      cookies: z.string().max(20000).optional(),
    })
    .optional(),
});

adminRouter.get("/site-settings", async (_req, res) => {
  res.json({ settings: await getSiteSettings() });
});

adminRouter.put("/site-settings", async (req, res) => {
  const parsed = siteSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const data = parsed.data;
  const defaults = defaultSiteSettings();

  const links: FooterLink[] =
    data.footerLinks?.map((link) => ({
      label: cleanText(link.label, 60),
      href: cleanUrl(link.href) ?? `/${cleanText(link.href, 200).replace(/^\/+/, "")}`,
    })) ?? defaults.footerLinks;

  const policies: LegalPolicies = {};
  for (const key of ["privacy", "terms", "refund", "cookies"] as const) {
    const value = data.legalPolicies?.[key];
    if (typeof value === "string" && value.trim().length > 0) {
      policies[key] = cleanMultiline(value, 20000);
    }
  }

  const saved = await prisma.siteSetting.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      brandTitle: cleanText(data.brandTitle, 80) || defaults.brandTitle,
      tagline: cleanText(data.tagline, 240) || defaults.tagline,
      businessName: cleanText(data.businessName, 120) || defaults.businessName,
      address: cleanText(data.address, 300),
      registrationId: cleanText(data.registrationId, 80),
      supportEmail: cleanText(data.supportEmail, 200) || defaults.supportEmail,
      copyrightLine: cleanText(data.copyrightLine, 240),
      adminAlertEmail: cleanText(data.adminAlertEmail, 200),
      footerLinks: links as unknown as object,
      legalPolicies: policies as unknown as object,
    },
    update: {
      ...(data.brandTitle !== undefined ? { brandTitle: cleanText(data.brandTitle, 80) || defaults.brandTitle } : {}),
      ...(data.tagline !== undefined ? { tagline: cleanText(data.tagline, 240) || defaults.tagline } : {}),
      ...(data.businessName !== undefined ? { businessName: cleanText(data.businessName, 120) || defaults.businessName } : {}),
      ...(data.address !== undefined ? { address: cleanText(data.address, 300) } : {}),
      ...(data.registrationId !== undefined ? { registrationId: cleanText(data.registrationId, 80) } : {}),
      ...(data.supportEmail !== undefined ? { supportEmail: cleanText(data.supportEmail, 200) || defaults.supportEmail } : {}),
      ...(data.copyrightLine !== undefined ? { copyrightLine: cleanText(data.copyrightLine, 240) } : {}),
      ...(data.adminAlertEmail !== undefined ? { adminAlertEmail: cleanText(data.adminAlertEmail, 200) } : {}),
      ...(data.footerLinks !== undefined ? { footerLinks: links as unknown as object } : {}),
      ...(data.legalPolicies !== undefined ? { legalPolicies: policies as unknown as object } : {}),
    },
  });
  await invalidateSiteSettings();
  res.json({ settings: await getSiteSettings(), savedAt: saved.updatedAt.toISOString() });
});

/* -------------------------------------------------------------------------- */
/*  System alerts (Admin Panel notification hub + navbar bell)                 */
/* -------------------------------------------------------------------------- */

adminRouter.get("/alerts", async (req, res) => {
  const limit = Number(req.query.limit ?? 25);
  const unreadOnly = req.query.unreadOnly === "1" || req.query.unreadOnly === "true";
  const [result, emailRecipient] = await Promise.all([
    listAlerts({ limit: Number.isFinite(limit) ? limit : 25, unreadOnly }),
    resolveAdminAlertEmail(),
  ]);
  res.json({
    alerts: result.alerts,
    unreadCount: result.unreadCount,
    total: result.total,
    adminAlertEmail: emailRecipient,
  });
});

adminRouter.get("/alerts/unread-count", async (_req, res) => {
  res.json({ unreadCount: await unreadAlertCount() });
});

adminRouter.post("/alerts", async (req, res) => {
  const parsed = z
    .object({
      type: z.enum(["AI_LIMIT_EXHAUSTED", "MANUAL_MODE_ACTIVE", "DAILY_RESET", "TOKEN_EXPIRED", "SYSTEM"]).optional(),
      priority: z.enum(["high", "warning", "info"]).optional(),
      title: z.string().min(1).max(160),
      message: z.string().min(1).max(2000),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const alert = await createAlert({
    type: parsed.data.type ?? "SYSTEM",
    priority: parsed.data.priority ?? "info",
    title: parsed.data.title,
    message: parsed.data.message,
    metadata: { createdBy: req.user!.id },
  });
  res.status(201).json({ alert });
});

adminRouter.post("/alerts/read-all", async (_req, res) => {
  const updated = await markAllAlertsRead();
  res.json({ updated, unreadCount: 0 });
});

adminRouter.post("/alerts/:id/read", async (req, res) => {
  const alert = await markAlertRead(req.params.id);
  if (!alert) {
    res.status(404).json({ error: "Alert not found" });
    return;
  }
  res.json({ alert, unreadCount: await unreadAlertCount() });
});

adminRouter.delete("/alerts", async (_req, res) => {
  const deleted = await clearAllAlerts();
  res.json({ deleted, unreadCount: 0 });
});

/* -------------------------------------------------------------------------- */
/*  Cache maintenance                                                         */
/* -------------------------------------------------------------------------- */

adminRouter.post("/cache/purge", async (req, res) => {
  const namespace = typeof req.body?.namespace === "string" ? req.body.namespace : "all";
  const prefix =
    namespace === "gallery"
      ? CACHE_PREFIX.gallery
      : namespace === "platforms"
        ? CACHE_PREFIX.platformDefs
        : namespace === "ai"
          ? CACHE_PREFIX.aiModels
          : "roomify:cache:";
  const removed = await cachePurge(prefix);
  res.json({ purged: removed, namespace });
});
