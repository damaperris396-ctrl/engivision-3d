import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../auth.js";
import { prisma } from "../db.js";
import { decryptSecret, encryptSecret } from "../crypto.js";
import { config } from "../config.js";
import { enqueue, QUEUE_NAMES } from "../messaging.js";
import { CACHE_PREFIX, cacheDel, cacheGet, cachePurge, cacheSet } from "../redis.js";
import { cleanSlug, cleanText, cleanUrl } from "../sanitize.js";
import {
  buildAuthUrl,
  exchangeCode,
  PLATFORMS,
  refreshAccessToken,
  type Platform,
} from "../social/platforms.js";

export const socialRouter = Router();

/* -------------------------------------------------------------------------- */
/*  Account connections                                                        */
/* -------------------------------------------------------------------------- */

socialRouter.get("/accounts", requireAuth, async (req, res) => {
  const accounts = await prisma.socialAccount.findMany({
    where: { userId: req.user!.id },
    orderBy: { connectedAt: "desc" },
  });
  res.json({
    accounts: accounts.map((account) => ({
      id: account.id,
      platform: account.platform,
      accountName: account.accountName,
      accountId: account.accountId,
      status: accountExpired(account) ? "TOKEN_EXPIRED" : account.status,
      connectedAt: account.connectedAt,
      expiresAt: account.expiresAt,
    })),
  });
});

function accountExpired(account: { expiresAt: Date | null; status: string }): boolean {
  return Boolean(account.expiresAt && account.expiresAt.getTime() < Date.now()) &&
    account.status === "CONNECTED";
}

/** Manual credential entry (alternative to OAuth — supports built-in + custom platforms). */
const manualAccountSchema = z.object({
  platform: z.string().min(1).max(60),
  platformId: z.string().optional(),
  accountName: z.string().min(1).max(120),
  accountHandle: z.string().max(120).optional(),
  accountId: z.string().min(1).max(200),
  brandColor: z.string().max(30).optional(),
  connectionMode: z.enum(["OAUTH", "BEARER_TOKEN", "WEBHOOK"]).optional(),
  publishEndpoint: z.string().optional(),
  commentEndpoint: z.string().optional(),
  webhookUrl: z.string().optional(),
  accessToken: z.string().max(4000).optional(),
  refreshToken: z.string().max(4000).optional(),
  expiresAt: z.string().datetime().optional(),
});

socialRouter.post("/accounts", requireAuth, async (req, res) => {
  const parsed = manualAccountSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const data = parsed.data;
  const slug = cleanSlug(data.platform);
  const connectionMode: "OAUTH" | "BEARER_TOKEN" | "WEBHOOK" = data.connectionMode ?? "BEARER_TOKEN";

  if (connectionMode !== "WEBHOOK" && !data.accessToken) {
    res.status(400).json({ error: "An access token is required for this connection mode" });
    return;
  }
  if (connectionMode === "WEBHOOK" && !cleanUrl(data.webhookUrl)) {
    res.status(400).json({ error: "A valid http(s) webhook URL is required" });
    return;
  }

  let platformId = data.platformId ?? null;
  // A custom platform must exist in the definitions table so the worker can dispatch.
  if (!PLATFORMS.includes(slug as Platform)) {
    const definition = platformId
      ? await prisma.socialPlatformDefinition.findUnique({ where: { id: platformId } })
      : await prisma.socialPlatformDefinition.findUnique({ where: { slug } });
    if (!definition) {
      res.status(400).json({ error: "Unknown platform. Create the custom platform first." });
      return;
    }
    platformId = definition.id;
  }

  const account = await prisma.socialAccount.upsert({
    where: {
      userId_platform_accountId: {
        userId: req.user!.id,
        platform: slug,
        accountId: data.accountId,
      },
    },
    create: {
      userId: req.user!.id,
      platform: slug,
      platformId,
      accountName: cleanText(data.accountName, 120),
      accountHandle: cleanText(data.accountHandle, 120) || null,
      accountId: cleanText(data.accountId, 200),
      brandColor: data.brandColor ? cleanText(data.brandColor, 30) : null,
      connectionMode,
      publishEndpoint: cleanUrl(data.publishEndpoint),
      commentEndpoint: cleanUrl(data.commentEndpoint),
      webhookUrl: cleanUrl(data.webhookUrl),
      accessToken: data.accessToken ? encryptSecret(data.accessToken) : encryptSecret(""),
      refreshToken: data.refreshToken ? encryptSecret(data.refreshToken) : null,
      expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      status: "CONNECTED",
    },
    update: {
      platformId,
      accountName: cleanText(data.accountName, 120),
      accountHandle: cleanText(data.accountHandle, 120) || null,
      brandColor: data.brandColor ? cleanText(data.brandColor, 30) : null,
      connectionMode,
      publishEndpoint: cleanUrl(data.publishEndpoint),
      commentEndpoint: cleanUrl(data.commentEndpoint),
      webhookUrl: cleanUrl(data.webhookUrl),
      ...(data.accessToken ? { accessToken: encryptSecret(data.accessToken) } : {}),
      ...(data.refreshToken ? { refreshToken: encryptSecret(data.refreshToken) } : {}),
      expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      status: "CONNECTED",
    },
  });
  res.status(201).json({ account: publicAccount(account) });
});

/* -------------------------------------------------------------------------- */
/*  Platform definitions (built-in presets + custom platforms)                */
/* -------------------------------------------------------------------------- */

socialRouter.get("/platforms", async (_req, res) => {
  const cached = await cacheGet<unknown[]>(CACHE_PREFIX.platformDefs);
  if (cached) {
    res.json({ platforms: cached });
    return;
  }
  const definitions = await prisma.socialPlatformDefinition.findMany({
    where: { enabled: true },
    orderBy: [{ isBuiltIn: "desc" }, { name: "asc" }],
    select: {
      id: true,
      slug: true,
      name: true,
      isBuiltIn: true,
      brandColor: true,
      connectionMode: true,
      enabled: true,
    },
  });
  await cacheSet(CACHE_PREFIX.platformDefs, definitions, config.cache.ttlSeconds);
  res.json({ platforms: definitions });
});

/** Creates a custom platform definition owned by the signed-in user (idempotent by slug). */
const customPlatformSchema = z.object({
  slug: z.string().min(1).max(60),
  name: z.string().min(1).max(80),
  brandColor: z.string().max(30).optional(),
  connectionMode: z.enum(["OAUTH", "BEARER_TOKEN", "WEBHOOK"]).default("BEARER_TOKEN"),
  publishEndpoint: z.string().optional(),
  commentEndpoint: z.string().optional(),
  webhookUrl: z.string().optional(),
});

socialRouter.post("/platforms", requireAuth, async (req, res) => {
  const parsed = customPlatformSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const data = parsed.data;
  const slug = cleanSlug(data.slug);
  if (!slug) {
    res.status(400).json({ error: "A valid platform slug is required" });
    return;
  }
  const existing = await prisma.socialPlatformDefinition.findUnique({ where: { slug } });
  if (existing) {
    res.json({ platform: existing });
    return;
  }
  const platform = await prisma.socialPlatformDefinition.create({
    data: {
      slug,
      name: cleanText(data.name, 80),
      brandColor: cleanText(data.brandColor ?? "#5B4FE9", 30),
      connectionMode: data.connectionMode,
      publishEndpoint: cleanUrl(data.publishEndpoint),
      commentEndpoint: cleanUrl(data.commentEndpoint),
      webhookUrl: cleanUrl(data.webhookUrl),
      enabled: true,
      createdBy: req.user!.id,
    },
  });
  await cacheDel(CACHE_PREFIX.platformDefs);
  res.status(201).json({ platform });
});

socialRouter.delete("/accounts/:id", requireAuth, async (req, res) => {
  const account = await prisma.socialAccount.findUnique({ where: { id: req.params.id } });
  if (!account || account.userId !== req.user!.id) {
    res.status(404).json({ error: "Account not found" });
    return;
  }
  await prisma.socialAccount.delete({ where: { id: account.id } });
  await cacheDelPrefix(CACHE_PREFIX.gallery);
  res.json({ deleted: true });
});

async function cacheDelPrefix(prefix: string) {
  await cachePurge(prefix);
}

/* -------------------------------------------------------------------------- */
/*  OAuth 2.0 flow (state stored in Redis so it works behind the load balancer) */
/* -------------------------------------------------------------------------- */

const OAUTH_STATE_TTL_SECONDS = 10 * 60;

socialRouter.get("/oauth/:platform/start", requireAuth, async (req, res) => {
  const platform = String(req.params.platform).toUpperCase() as Platform;
  if (!PLATFORMS.includes(platform)) {
    res.status(400).json({ error: "Unsupported platform" });
    return;
  }
  const state = crypto.randomUUID().replace(/-/g, "");
  const { cacheSet: setState } = await import("../redis.js");
  await setState(`roomify:oauth:state:${state}`, { userId: req.user!.id, platform }, OAUTH_STATE_TTL_SECONDS);
  res.json({ url: buildAuthUrl(platform, state), state });
});

socialRouter.get("/oauth/:platform/callback", async (req, res) => {
  const platform = String(req.params.platform).toUpperCase() as Platform;
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const entry = await cacheGet<{ userId: string; platform: Platform }>(`roomify:oauth:state:${state}`);
  if (entry) await cachePurge(`roomify:oauth:state:${state}`);

  const redirect = (params: Record<string, string>) => {
    const url = new URL("/social", config.frontendUrl);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    res.redirect(url.toString());
  };

  if (!PLATFORMS.includes(platform) || !code || !entry || entry.platform !== platform) {
    redirect({ connected: "error", platform, message: "OAuth state is invalid or expired" });
    return;
  }

  try {
    const result = await exchangeCode(platform, code);
    await prisma.socialAccount.upsert({
      where: { userId_platform_accountId: { userId: entry.userId, platform, accountId: result.accountId } },
      create: {
        userId: entry.userId,
        platform,
        accountName: result.accountName,
        accountId: result.accountId,
        accessToken: encryptSecret(result.accessToken),
        refreshToken: result.refreshToken ? encryptSecret(result.refreshToken) : null,
        expiresAt: result.expiresAt ?? null,
        scopes: result.scopes,
        status: "CONNECTED",
      },
      update: {
        accountName: result.accountName,
        accessToken: encryptSecret(result.accessToken),
        refreshToken: result.refreshToken ? encryptSecret(result.refreshToken) : null,
        expiresAt: result.expiresAt ?? null,
        scopes: result.scopes,
        status: "CONNECTED",
      },
    });
    redirect({ connected: "success", platform });
  } catch (error) {
    console.error(`[roomify] OAuth callback failed for ${platform}`, error);
    redirect({
      connected: "error",
      platform,
      message: error instanceof Error ? error.message : "Token exchange failed",
    });
  }
});

/* -------------------------------------------------------------------------- */
/*  Access-token helper shared with the worker                                */
/* -------------------------------------------------------------------------- */

export async function getAccessToken(accountId: string): Promise<{ token: string; accountId: string; platform: Platform }> {
  const account = await prisma.socialAccount.findUnique({ where: { id: accountId } });
  if (!account) throw new Error("Social account not found");
  const platform = account.platform as Platform;

  if (account.expiresAt && account.expiresAt.getTime() < Date.now() + 60_000 && account.refreshToken) {
    try {
      const refreshed = await refreshAccessToken(platform, decryptSecret(account.refreshToken));
      await prisma.socialAccount.update({
        where: { id: account.id },
        data: {
          accessToken: encryptSecret(refreshed.accessToken),
          refreshToken: refreshed.refreshToken ? encryptSecret(refreshed.refreshToken) : account.refreshToken,
          expiresAt: refreshed.expiresAt ?? null,
          status: "CONNECTED",
        },
      });
      return { token: refreshed.accessToken, accountId: account.accountId, platform };
    } catch {
      await prisma.socialAccount.update({ where: { id: account.id }, data: { status: "TOKEN_EXPIRED" } });
      await import("../services/alerts.js")
        .then((mod) =>
          mod.notifyTokenExpired({
            userId: account.userId,
            platform,
            accountName: account.accountName,
            accountId: account.accountId,
          }),
        )
        .catch(() => undefined);
      throw new Error(`${platform} token expired — reconnect the account`);
    }
  }
  // Expired without a refresh token: flag it + raise a TOKEN_EXPIRED info/warning alert once.
  if (account.expiresAt && account.expiresAt.getTime() < Date.now() && account.status !== "TOKEN_EXPIRED") {
    await prisma.socialAccount.update({ where: { id: account.id }, data: { status: "TOKEN_EXPIRED" } }).catch(() => undefined);
    await import("../services/alerts.js")
      .then((mod) =>
        mod.notifyTokenExpired({
          userId: account.userId,
          platform,
          accountName: account.accountName,
          accountId: account.accountId,
        }),
      )
      .catch(() => undefined);
    throw new Error(`${platform} token expired — reconnect the account`);
  }
  return { token: decryptSecret(account.accessToken), accountId: account.accountId, platform };
}

/* -------------------------------------------------------------------------- */
/*  Social dashboard aggregation                                              */
/* -------------------------------------------------------------------------- */

socialRouter.get("/dashboard", requireAuth, async (req, res) => {
  const userId = req.user!.id;
  // Ensure the 5 playable sample test videos exist for this user so the
  // Social Videos library, calendar and auto-commenter can be tested at once.
  await import("../seed-bootstrap.js")
    .then((mod) => mod.seedSampleVideosForUser(userId))
    .catch(() => undefined);
  // Surface expired platform tokens as admin alerts (deduped per account).
  await import("../services/alerts.js")
    .then((mod) => mod.sweepExpiredTokens())
    .catch(() => undefined);
  const [accounts, videos, posts, comments] = await Promise.all([
    prisma.socialAccount.findMany({ where: { userId }, orderBy: { connectedAt: "desc" } }),
    prisma.socialVideo.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, include: { project: { select: { name: true } } } }),
    prisma.scheduledPost.findMany({
      where: { userId },
      orderBy: { scheduledFor: "asc" },
      include: {
        video: { include: { project: { select: { name: true } } } },
        account: { select: { accountName: true, platform: true } },
      },
    }),
    prisma.commentLog.findMany({
      where: { post: { userId } },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { post: { select: { platform: true } } },
    }),
  ]);

  res.json({
    accounts: accounts.map((account) => ({
      ...publicAccount(account),
      status: accountExpired(account) ? "TOKEN_EXPIRED" : account.status,
    })),
    videos,
    posts,
    comments,
  });
});

function publicAccount(account: {
  id: string;
  platform: string;
  accountName: string;
  accountId: string;
  status: string;
  connectedAt: Date;
  expiresAt: Date | null;
}) {
  return {
    id: account.id,
    platform: account.platform,
    accountName: account.accountName,
    accountId: account.accountId,
    status: account.status,
    connectedAt: account.connectedAt,
    expiresAt: account.expiresAt,
  };
}

export { enqueue, QUEUE_NAMES };
