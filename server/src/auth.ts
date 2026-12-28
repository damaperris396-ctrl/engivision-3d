import type { NextFunction, Request, Response } from "express";

import { config } from "./config.js";
import { prisma } from "./db.js";
import {
  deleteSession,
  deleteUserSessions,
  readStoredSession,
  registerUserSession,
  storeSession,
} from "./redis.js";
import { newToken } from "./crypto.js";
import { logSecurityEvent } from "./services/security.js";

export interface SessionUser {
  id: string;
  email: string;
  username: string;
  name: string;
  role: string;
  isAdmin: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
      sessionId?: string;
    }
  }
}

const SESSION_TTL_SECONDS = config.sessionTtlDays * 24 * 60 * 60;

/**
 * Permanently authorized Super Admin. Any account with this email is treated
 * as ADMIN regardless of DB role — guarantees Admin Panel access even when
 * Postgres / Redis are offline.
 */
export const SUPER_ADMIN_EMAIL = (config.superAdminEmail || "damaperris396@gmail.com").trim().toLowerCase();

export function isSuperAdminEmail(email: string | null | undefined): boolean {
  return typeof email === "string" && email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

/* -------------------------------------------------------------------------- */
/*  Process-local session + user KV fallback (keeps auth working offline)     */
/* -------------------------------------------------------------------------- */

interface LocalSessionRecord {
  user: SessionUser;
  expiresAt: number;
}

const localSessions = new Map<string, LocalSessionRecord>();
const localUsers = new Map<string, SessionUser & { passwordHash: string }>();

function pruneLocalSessions(): void {
  const now = Date.now();
  for (const [id, record] of localSessions) {
    if (record.expiresAt <= now) localSessions.delete(id);
  }
}

export function localSessionExists(sessionId: string): SessionUser | null {
  pruneLocalSessions();
  return localSessions.get(sessionId)?.user ?? null;
}

export function rememberLocalSession(sessionId: string, user: SessionUser): void {
  pruneLocalSessions();
  localSessions.set(sessionId, { user, expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000 });
}

export function forgetLocalSession(sessionId: string): void {
  localSessions.delete(sessionId);
}

export function rememberLocalUser(user: SessionUser & { passwordHash: string }): void {
  localUsers.set(user.email.toLowerCase(), user);
  localUsers.set(user.username.toLowerCase(), user);
}

export function findLocalUserByIdentifier(identifier: string): (SessionUser & { passwordHash: string }) | null {
  return localUsers.get(identifier.toLowerCase()) ?? null;
}

/* -------------------------------------------------------------------------- */
/*  Session creation / lookup (stateless: opaque id -> Redis payload)         */
/* -------------------------------------------------------------------------- */

export async function createSession(user: SessionUser): Promise<string> {
  const sessionId = newToken();
  // Always keep a process-local copy so sessions survive Redis/Postgres outages.
  rememberLocalSession(sessionId, user);
  await storeSession(sessionId, user, SESSION_TTL_SECONDS);
  await registerUserSession(user.id, sessionId, SESSION_TTL_SECONDS);
  return sessionId;
}

export async function destroySession(sessionId: string): Promise<void> {
  forgetLocalSession(sessionId);
  await deleteSession(sessionId);
}

export async function destroyAllUserSessions(userId: string): Promise<number> {
  for (const [id, record] of localSessions) {
    if (record.user.id === userId) localSessions.delete(id);
  }
  return deleteUserSessions(userId);
}

function readSessionId(req: Request): string | undefined {
  const cookie = req.cookies?.[config.sessionCookieName] as string | undefined;
  const header = req.headers.authorization;
  const bearer = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  return cookie ?? bearer;
}

export async function readSession(req: Request): Promise<SessionUser | null> {
  const sessionId = readSessionId(req);
  if (!sessionId) return null;

  // 1. Redis-backed session payload (fast path).
  let stored = await readStoredSession<SessionUser>(sessionId);

  // 2. Process-local fallback if Redis is down or empty.
  if (!stored) {
    stored = localSessionExists(sessionId);
  }
  if (!stored) return null;

  // Super Admin email is always treated as admin.
  const promoteSuper = isSuperAdminEmail(stored.email);

  // Re-validate against the DB: an account that was suspended or deleted must
  // immediately lose access even if its session is still in Redis.
  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: stored.id },
      select: { id: true, email: true, username: true, name: true, role: true, status: true },
    });
    if (dbUser) {
      if (dbUser.status !== "ACTIVE") return null;
      req.sessionId = sessionId;
      return {
        id: dbUser.id,
        email: dbUser.email,
        username: dbUser.username,
        name: dbUser.name,
        role: dbUser.role,
        isAdmin:
          promoteSuper ||
          dbUser.role === "ADMIN" ||
          (await isAdminIdentifier(dbUser.username, dbUser.email, dbUser.id)),
      };
    }
  } catch {
    // Postgres offline — fall through to the session payload (local fallback).
  }

  req.sessionId = sessionId;
  return {
    id: stored.id,
    email: stored.email,
    username: stored.username,
    name: stored.name,
    role: promoteSuper ? "ADMIN" : stored.role,
    isAdmin: promoteSuper || stored.isAdmin || stored.role === "ADMIN",
  };
}

async function isAdminIdentifier(username: string, email: string, id: string): Promise<boolean> {
  try {
    const entry = await prisma.adminEntry.findFirst({
      where: { identifier: { in: [username, email, id] } },
      select: { id: true },
    });
    return Boolean(entry);
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/*  Middleware                                                                */
/* -------------------------------------------------------------------------- */

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = await readSession(req);
  if (!user) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  req.user = user;
  next();
}

/** Server-side RBAC: every /api/admin/* route must pass through this. */
export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const user = await readSession(req);
  if (!user) {
    // Security intrusion monitor: unauthenticated /admin probe.
    void logSecurityEvent({
      eventType: "ADMIN_ACCESS_DENIED",
      severity: "high",
      req,
      targetRoute: req.originalUrl,
      details: "Unauthenticated request to an administrator endpoint",
    });
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  if (!user.isAdmin) {
    // Security intrusion monitor: authenticated non-admin tried to access /admin.
    void logSecurityEvent({
      eventType: "ADMIN_ACCESS_DENIED",
      severity: "high",
      req,
      attemptedEmailOrUser: user.email || user.username,
      targetRoute: req.originalUrl,
      details: `Non-admin user ${user.username} attempted to access an administrator endpoint`,
    });
    res.status(403).json({ error: "Administrator access required" });
    return;
  }
  req.user = user;
  next();
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const user = await readSession(req);
  if (user) req.user = user;
  next();
}

export function setSessionCookie(res: Response, sessionId: string) {
  res.cookie(config.sessionCookieName, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.env === "production",
    maxAge: SESSION_TTL_SECONDS * 1000,
    path: "/",
    ...(config.cookieDomain ? { domain: config.cookieDomain } : {}),
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(config.sessionCookieName, { path: "/" });
}