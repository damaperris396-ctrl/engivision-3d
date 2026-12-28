import type { NextFunction, Request, Response } from "express";

import { prisma } from "../db.js";
import { CACHE_PREFIX, cacheGet, cacheSet } from "../redis.js";

/**
 * Security intrusion monitor + content/weapons safety filter
 * ---------------------------------------------------------------------------
 *  - logSecurityEvent(): fire-and-forget audit rows in `SecurityEvent`
 *    (failed logins, unauthorized /admin access, rate-limit triggers, blocked
 *    XSS/injection payloads, blocked prohibited content).
 *  - IP ban list (`IpBlock`), cached in Redis and enforced at the API edge.
 *  - Prohibited keyword list (`BlockedKeyword`), pre-seeded with weapons /
 *    violence terms and fully editable by the admin in `/admin`.
 */

export type SecurityEventType =
  | "LOGIN_FAILED"
  | "ADMIN_ACCESS_DENIED"
  | "RATE_LIMIT"
  | "XSS_INJECTION"
  | "CONTENT_BLOCKED"
  | "ACCOUNT_SUSPENDED"
  | "IP_BANNED";

export type SecuritySeverity = "info" | "warning" | "high" | "critical";

export interface SecurityLogInput {
  eventType: SecurityEventType;
  severity?: SecuritySeverity;
  ipAddress?: string;
  userAgent?: string;
  attemptedEmailOrUser?: string;
  targetRoute?: string;
  details?: string;
}

export function clientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const first = raw?.split(",")[0]?.trim();
  return first || req.ip || req.socket?.remoteAddress || "unknown";
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Fire-and-forget: a logging failure must never break the request. */
export async function logSecurityEvent(input: SecurityLogInput & { req?: Request }): Promise<void> {
  const req = input.req;
  const ip = input.ipAddress ?? (req ? clientIp(req) : "");
  const userAgent = input.userAgent ?? clip(req?.headers["user-agent"], 300);
  try {
    await prisma.securityEvent.create({
      data: {
        eventType: input.eventType,
        severity: input.severity ?? defaultSeverity(input.eventType),
        ipAddress: clip(ip, 80),
        userAgent,
        attemptedEmailOrUser: clip(input.attemptedEmailOrUser, 200),
        targetRoute: clip(input.targetRoute ?? req?.originalUrl ?? req?.path, 300),
        details: clip(input.details, 1000),
      },
    });
  } catch {
    // DB unavailable — drop the audit row silently.
  }
}

function defaultSeverity(type: SecurityEventType): SecuritySeverity {
  switch (type) {
    case "LOGIN_FAILED":
      return "warning";
    case "ADMIN_ACCESS_DENIED":
      return "high";
    case "RATE_LIMIT":
      return "warning";
    case "XSS_INJECTION":
      return "high";
    case "CONTENT_BLOCKED":
      return "warning";
    case "ACCOUNT_SUSPENDED":
      return "high";
    case "IP_BANNED":
      return "critical";
    default:
      return "info";
  }
}

/* -------------------------------------------------------------------------- */
/*  IP ban list (Redis-cached, enforced at the API edge)                      */
/* -------------------------------------------------------------------------- */

const IP_BLOCKS_TTL_SECONDS = 60;

export async function getBlockedIps(): Promise<string[]> {
  const cached = await cacheGet<string[]>(CACHE_PREFIX.ipBlocks);
  if (cached) return cached;
  try {
    const rows = await prisma.ipBlock.findMany({ select: { ip: true } });
    const ips = rows.map((row) => row.ip);
    await cacheSet(CACHE_PREFIX.ipBlocks, ips, IP_BLOCKS_TTL_SECONDS);
    return ips;
  } catch {
    return [];
  }
}

export async function banIp(ip: string, reason: string, createdBy?: string): Promise<{ id: string; ip: string; reason: string; createdAt: Date }> {
  const cleanIp = clip(ip, 80);
  const existing = await prisma.ipBlock.findUnique({ where: { ip: cleanIp } });
  const record = existing
    ? await prisma.ipBlock.update({ where: { ip: cleanIp }, data: { reason: clip(reason, 300) } })
    : await prisma.ipBlock.create({ data: { ip: cleanIp, reason: clip(reason, 300), createdBy: createdBy ?? null } });
  // Refresh the Redis-cached ban list immediately.
  const rows = await prisma.ipBlock.findMany({ select: { ip: true } });
  await cacheSet(CACHE_PREFIX.ipBlocks, rows.map((row) => row.ip), IP_BLOCKS_TTL_SECONDS);
  await logSecurityEvent({
    eventType: "IP_BANNED",
    severity: "critical",
    ipAddress: cleanIp,
    details: `Manually banned${reason ? `: ${reason}` : ""}`,
  });
  return record;
}

export async function unbanIp(ip: string): Promise<boolean> {
  const result = await prisma.ipBlock.deleteMany({ where: { ip } });
  const rows = await prisma.ipBlock.findMany({ select: { ip: true } });
  await cacheSet(CACHE_PREFIX.ipBlocks, rows.map((row) => row.ip), IP_BLOCKS_TTL_SECONDS);
  return result.count > 0;
}

/** Express middleware: rejects requests from banned IPs with 403. */
export async function ipBanMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const ip = clientIp(req);
    const blocked = await getBlockedIps();
    if (blocked.length > 0 && blocked.includes(ip)) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
  } catch {
    // Never block traffic because of a cache/DB hiccup.
  }
  next();
}

/* -------------------------------------------------------------------------- */
/*  Prohibited keyword list (content + weapons safety filter)                 */
/* -------------------------------------------------------------------------- */

export const SEEDED_BLOCKED_KEYWORDS: Array<{ phrase: string; category: string }> = [
  // Weapons / violence — pre-seeded safety terms
  { phrase: "how to make a bomb", category: "WEAPONS_VIOLENCE" },
  { phrase: "bomb making", category: "WEAPONS_VIOLENCE" },
  { phrase: "explosive device", category: "WEAPONS_VIOLENCE" },
  { phrase: "pipe bomb", category: "WEAPONS_VIOLENCE" },
  { phrase: "ied", category: "WEAPONS_VIOLENCE" },
  { phrase: "improvised explosive", category: "WEAPONS_VIOLENCE" },
  { phrase: "make a gun", category: "WEAPONS_VIOLENCE" },
  { phrase: "homemade gun", category: "WEAPONS_VIOLENCE" },
  { phrase: "3d printed gun", category: "WEAPONS_VIOLENCE" },
  { phrase: "ghost gun", category: "WEAPONS_VIOLENCE" },
  { phrase: "silencer", category: "WEAPONS_VIOLENCE" },
  { phrase: "suppressor blueprint", category: "WEAPONS_VIOLENCE" },
  { phrase: "ammunition", category: "WEAPONS_VIOLENCE" },
  { phrase: "firearm", category: "WEAPONS_VIOLENCE" },
  { phrase: "gun powder", category: "WEAPONS_VIOLENCE" },
  { phrase: "gunpowder", category: "WEAPONS_VIOLENCE" },
  { phrase: "molotov", category: "WEAPONS_VIOLENCE" },
  { phrase: "rifle", category: "WEAPONS_VIOLENCE" },
  { phrase: "pistol", category: "WEAPONS_VIOLENCE" },
  { phrase: "shotgun", category: "WEAPONS_VIOLENCE" },
  { phrase: "assault weapon", category: "WEAPONS_VIOLENCE" },
  { phrase: "knife attack", category: "WEAPONS_VIOLENCE" },
  { phrase: "mass shooting", category: "WEAPONS_VIOLENCE" },
  { phrase: "school shooting", category: "WEAPONS_VIOLENCE" },
  { phrase: "kill someone", category: "WEAPONS_VIOLENCE" },
  { phrase: "murder", category: "WEAPONS_VIOLENCE" },
  { phrase: "terrorist attack", category: "WEAPONS_VIOLENCE" },
  { phrase: "biological weapon", category: "WEAPONS_VIOLENCE" },
  { phrase: "chemical weapon", category: "WEAPONS_VIOLENCE" },
  { phrase: "weapon", category: "WEAPONS_VIOLENCE" },
  // XSS / injection payloads
  { phrase: "<script", category: "XSS_INJECTION" },
  { phrase: "javascript:", category: "XSS_INJECTION" },
  { phrase: "onerror=", category: "XSS_INJECTION" },
  { phrase: "onload=", category: "XSS_INJECTION" },
  { phrase: "drop table", category: "XSS_INJECTION" },
];

const KEYWORDS_TTL_SECONDS = 30;

export async function getBlockedKeywords(): Promise<string[]> {
  const cached = await cacheGet<string[]>(CACHE_PREFIX.blockedKeywords);
  if (cached) return cached;
  try {
    const rows = await prisma.blockedKeyword.findMany({ where: { isActive: true }, select: { phrase: true } });
    const phrases = rows.map((row) => row.phrase.toLowerCase());
    await cacheSet(CACHE_PREFIX.blockedKeywords, phrases, KEYWORDS_TTL_SECONDS);
    return phrases;
  } catch {
    return [];
  }
}

export async function invalidateBlockedKeywords(): Promise<void> {
  const rows = await prisma.blockedKeyword.findMany({ where: { isActive: true }, select: { phrase: true } }).catch(() => []);
  await cacheSet(CACHE_PREFIX.blockedKeywords, rows.map((row) => row.phrase.toLowerCase()), KEYWORDS_TTL_SECONDS);
}

export interface ContentMatch {
  blocked: boolean;
  keyword?: string;
  category?: string;
}

function normalizeForMatch(value: string): string {
  return value.toLowerCase().replace(/[\s_-]+/g, " ").trim();
}

/**
 * Scans a piece of user-supplied text (AI prompt, upload description, social
 * comment/caption) against the admin-editable prohibited keyword list.
 * Logs a CONTENT_BLOCKED security event on a hit.
 */
export async function checkProhibitedContent(
  text: string | null | undefined,
  context: { source: string; req?: Request; userId?: string },
): Promise<ContentMatch> {
  if (!text) return { blocked: false };
  const normalized = normalizeForMatch(text);
  if (!normalized) return { blocked: false };

  let phrases: Array<{ phrase: string; category: string }> = [];
  try {
    phrases = await prisma.blockedKeyword.findMany({ where: { isActive: true }, select: { phrase: true, category: true } });
  } catch {
    return { blocked: false };
  }
  // Longest phrases first so the most specific term is reported.
  phrases.sort((a, b) => b.phrase.length - a.phrase.length);
  for (const entry of phrases) {
    const needle = normalizeForMatch(entry.phrase);
    if (!needle) continue;
    // For short single words use a word-boundary match; for phrases use substring.
    const isWord = /^[a-z0-9]+$/i.test(needle);
    const hit = isWord ? new RegExp(`\\b${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(normalized) : normalized.includes(needle);
    if (hit) {
      await logSecurityEvent({
        eventType: "CONTENT_BLOCKED",
        severity: entry.category === "XSS_INJECTION" ? "high" : "warning",
        req: context.req,
        targetRoute: context.req?.originalUrl,
        attemptedEmailOrUser: context.userId ?? "",
        details: `${context.source}: matched prohibited term "${entry.phrase}" (${entry.category})`,
      });
      return { blocked: true, keyword: entry.phrase, category: entry.category };
    }
  }
  return { blocked: false };
}

/** Detects obvious XSS/HTML-injection payloads in request bodies (logged as XSS_INJECTION). */
const XSS_PATTERNS: RegExp[] = [
  /<\s*script\b[^>]*>/i,
  /javascript\s*:/i,
  /<\s*iframe\b[^>]*>/i,
  /\bon(error|load|click|mouseover|focus)\s*=\s*["']?[^"'>]*/i,
  /<\s*img\b[^>]*\bonerror/i,
  /(\bor\b|\band\b)\s+1\s*=\s*1\b/i,
  /union\s+select\b/i,
  /drop\s+table\b/i,
];

export function hasInjectionPayload(value: string): boolean {
  return XSS_PATTERNS.some((pattern) => pattern.test(value));
}

/** Walks request body strings looking for injection payloads; logs one event per request. */
export function scanBodyForInjection(req: Request, source: string): boolean {
  try {
    const raw = JSON.stringify(req.body ?? {});
    if (raw.length > 0 && hasInjectionPayload(raw)) {
      // Never log the raw secret-bearing payload — only the matched pattern hint.
      void logSecurityEvent({
        eventType: "XSS_INJECTION",
        severity: "high",
        req,
        targetRoute: req.originalUrl,
        details: `${source}: blocked injection/XSS payload in request body`,
      });
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}
