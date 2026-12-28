import { prisma } from "../db.js";
import { decryptSecret, encryptSecret } from "../crypto.js";
import { cleanUrl } from "../sanitize.js";
import type { PublishInput, PublishResult, IncomingComment } from "./platforms.js";
import type { Platform } from "./platforms.js";

/**
 * Custom social platform dispatcher.
 *
 * A SocialAccount can reference a SocialPlatformDefinition by slug (platform)
 * or id (platformId). Custom platforms publish via either:
 *   - BEARER_TOKEN: POST JSON to `publishEndpoint` with `Authorization: Bearer <token>`
 *   - WEBHOOK:      POST JSON to `webhookUrl` (Make/Zapier/n8n compatible)
 */

export const BUILT_IN_PLATFORMS = new Set(["TIKTOK", "INSTAGRAM", "YOUTUBE", "X"]);

export interface CustomAccountConfig {
  connectionMode: string;
  accessToken: string; // ciphertext
  publishEndpoint: string | null;
  commentEndpoint: string | null;
  webhookUrl: string | null;
  accountId: string;
}

async function loadDefinition(slug: string, platformId: string | null) {
  return prisma.socialPlatformDefinition.findFirst({
    where: platformId ? { id: platformId } : { slug },
  });
}

export async function publishCustom(input: PublishInput & { definition?: { slug: string; name: string; publishEndpoint?: string | null; webhookUrl?: string | null; connectionMode?: string } }): Promise<PublishResult> {
  const definition =
    input.definition ??
    (await prisma.socialPlatformDefinition.findUnique({ where: { slug: input.platform } }));
  if (!definition) throw new Error(`Unknown social platform: ${input.platform}`);

  const caption = `${input.caption}\n\n${input.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")}`.trim();

  const payload = {
    platform: definition.slug,
    accountId: input.accountId,
    title: input.title,
    caption,
    hashtags: input.hashtags,
    videoUrl: input.videoUrl,
  };

  const target =
    definition.connectionMode === "WEBHOOK"
      ? cleanUrl(definition.webhookUrl)
      : cleanUrl(definition.publishEndpoint);
  if (!target) throw new Error(`No publish endpoint configured for ${definition.name}`);

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (definition.connectionMode !== "WEBHOOK" && input.accessToken) {
    headers.Authorization = `Bearer ${input.accessToken}`;
  }

  const response = await fetch(target, { method: "POST", headers, body: JSON.stringify(payload) });
  if (!response.ok) throw new Error(`${definition.name} publish failed (${response.status})`);

  const data = (await response.json().catch(() => ({}))) as { id?: string; postId?: string; url?: string; postUrl?: string };
  const postId = data.id ?? data.postId ?? `custom-${Date.now()}`;
  const postUrl = data.url ?? data.postUrl ?? `https://${definition.slug.toLowerCase()}.example/${postId}`;

  return { platformPostId: postId, postUrl };
}

export async function postCustomComment(
  definition: { commentEndpoint: string | null; webhookUrl: string | null; connectionMode: string },
  accessToken: string,
  targetId: string,
  text: string,
): Promise<string> {
  const endpoint =
    definition.connectionMode === "WEBHOOK"
      ? cleanUrl(definition.webhookUrl)
      : cleanUrl(definition.commentEndpoint);
  if (!endpoint) throw new Error("No comment endpoint configured");

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (definition.connectionMode !== "WEBHOOK" && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ targetId, comment: text }),
  });
  if (!response.ok) throw new Error(`Custom comment failed (${response.status})`);
  const data = (await response.json().catch(() => ({}))) as { id?: string };
  return data.id ?? `custom-comment-${Date.now()}`;
}

export async function fetchCustomComments(
  definition: { commentEndpoint: string | null },
  accessToken: string,
  postId: string,
): Promise<IncomingComment[]> {
  const endpoint = cleanUrl(definition.commentEndpoint);
  if (!endpoint) return [];
  const url = new URL(endpoint);
  url.searchParams.set("postId", postId);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) return [];
  const data = (await response.json().catch(() => ({}))) as { comments?: IncomingComment[] };
  return Array.isArray(data.comments) ? data.comments : [];
}

/** Resolves a custom account's decrypted token plus its platform definition. */
export async function resolveCustomAccount(accountId: string) {
  const account = await prisma.socialAccount.findUnique({ where: { id: accountId } });
  if (!account) throw new Error("Social account not found");
  const definition = await loadDefinition(account.platform, account.platformId);
  return {
    account,
    definition,
    token: decryptSecret(account.accessToken),
  };
}

export function encryptAccountToken(token: string): string {
  return encryptSecret(token);
}

export type { Platform };
