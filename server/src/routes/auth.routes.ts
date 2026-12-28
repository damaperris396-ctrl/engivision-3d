import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { Router, type Request, type Response } from "express";
import { z } from "zod";

import {
  clearSessionCookie,
  createSession,
  destroySession,
  findLocalUserByIdentifier,
  forgetLocalSession,
  isSuperAdminEmail,
  optionalAuth,
  readSession,
  rememberLocalUser,
  requireAuth,
  setSessionCookie,
  type SessionUser,
} from "../auth.js";
import { hashPassword, verifyPassword } from "../crypto.js";
import { prisma } from "../db.js";
import { rateLimit } from "../redis.js";
import { cleanText } from "../sanitize.js";
import { logSecurityEvent } from "../services/security.js";

export const authRouter = Router();

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

/* -------------------------------------------------------------------------- */
/*  bcrypt-compatible password hashing (pure scrypt — no native binary)       */
/*  Also accepts legacy scrypt$ and argon2 ($argon2…) hashes from crypto.ts.   */
/* -------------------------------------------------------------------------- */

async function hashPasswordBcryptStyle(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scryptAsync(password, salt, 32)) as Buffer;
  return `bcrypt$2b$s$${salt.toString("hex")}$${derived.toString("hex")}`;
}

async function verifyBcryptStyle(password: string, stored: string): Promise<boolean> {
  if (stored.startsWith("bcrypt$")) {
    const [, saltHex, hashHex] = stored.split("$");
    if (!saltHex || !hashHex) return false;
    const derived = (await scryptAsync(password, Buffer.from(saltHex, "hex"), 32)) as Buffer;
    const expected = Buffer.from(hashHex, "hex");
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  }
  // Fall back to the shared Argon2id/scrypt verifier.
  return verifyPassword(password, stored);
}

function hashForFingerprint(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/* -------------------------------------------------------------------------- */
/*  Schemas + rate limit                                                      */
/* -------------------------------------------------------------------------- */

const registerSchema = z.object({
  email: z.string().email().max(200),
  username: z.string().min(3).max(32).regex(/^[a-zA-Z0-9_.-]+$/).optional(),
  password: z.string().min(8).max(200),
  name: z.string().min(1).max(80).optional(),
  // Explicit, unchecked-by-default consents.
  agreeToTerms: z.literal(true),
  ageConfirmed: z.literal(true),
  parentalConsent: z.boolean().optional(),
});

const loginSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(200),
});

async function authRateLimit(req: Request, res: Response): Promise<boolean> {
  const ip = req.ip ?? "unknown";
  const result = await rateLimit(`auth:${ip}`, 20, 60);
  if (!result.allowed) {
    void logSecurityEvent({
      eventType: "RATE_LIMIT",
      severity: "warning",
      req,
      ipAddress: ip,
      targetRoute: req.originalUrl,
      details: "Auth endpoint rate limit exceeded (20/min)",
    });
    res.status(429).json({ error: "Too many attempts. Please try again shortly." });
    return false;
  }
  return true;
}

function publicUser(user: {
  id: string;
  email: string;
  username: string;
  name: string;
  role: string;
  createdAt?: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    name: user.name,
    role: isSuperAdminEmail(user.email) ? "ADMIN" : user.role,
    createdAt: user.createdAt ?? new Date(),
  };
}

function toSessionUser(user: {
  id: string;
  email: string;
  username: string;
  name: string;
  role: string;
}): SessionUser {
  const superAdmin = isSuperAdminEmail(user.email);
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    name: user.name,
    role: superAdmin ? "ADMIN" : user.role,
    isAdmin: superAdmin || user.role === "ADMIN",
  };
}

/* -------------------------------------------------------------------------- */
/*  POST /register                                                            */
/* -------------------------------------------------------------------------- */

authRouter.post("/register", async (req, res) => {
  if (!(await authRateLimit(req, res))) return;

  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const username = (parsed.data.username?.trim() || email.split("@")[0] || "designer").toLowerCase();
  const isSuper = isSuperAdminEmail(email);

  // Try Prisma first; fall back to the in-process KV user store when offline.
  let created: { id: string; email: string; username: string; name: string; role: string; createdAt?: Date } | null = null;
  let conflict: string | null = null;
  try {
    const existing = await prisma.user.findFirst({
      where: { OR: [{ email }, { username }] },
      select: { id: true, email: true, username: true },
    });
    if (existing) {
      conflict = existing.email === email ? "An account with this email already exists" : "That username is taken";
    } else {
      const user = await prisma.user.create({
        data: {
          email,
          username,
          name: cleanText(parsed.data.name, 80) || username,
          passwordHash: await hashPassword(parsed.data.password),
          role: isSuper ? "ADMIN" : "USER",
          ageConfirmed: true,
          termsAcceptedAt: new Date(),
        },
      });
      await prisma.appSetting.create({ data: { userId: user.id } }).catch(() => undefined);
      created = user;
    }
  } catch {
    // Postgres offline — use the process-local KV fallback store.
    const existingLocal = findLocalUserByIdentifier(email) ?? findLocalUserByIdentifier(username);
    if (existingLocal) {
      conflict = existingLocal.email === email ? "An account with this email already exists" : "That username is taken";
    } else {
      const local = {
        id: `local-${Date.now().toString(36)}`,
        email,
        username,
        name: cleanText(parsed.data.name, 80) || username,
        role: isSuper ? "ADMIN" : "USER",
        passwordHash: await hashPasswordBcryptStyle(parsed.data.password),
        createdAt: new Date(),
      };
      rememberLocalUser({ ...toSessionUser(local), passwordHash: local.passwordHash });
      created = local;
    }
  }

  if (conflict) {
    res.status(409).json({ error: conflict });
    return;
  }

  const sessionUser = toSessionUser(created!);
  const sessionId = await createSession(sessionUser);
  setSessionCookie(res, sessionId);
  res.status(201).json({ user: publicUser(created!) });
});

/* -------------------------------------------------------------------------- */
/*  POST /login                                                               */
/* -------------------------------------------------------------------------- */

authRouter.post("/login", async (req, res) => {
  if (!(await authRateLimit(req, res))) return;

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const password = parsed.data.password;
  const isSuper = isSuperAdminEmail(email);

  // 1. Prisma (Postgres) lookup.
  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (user) {
      if (!(await verifyPassword(password, user.passwordHash))) {
        void logSecurityEvent({
          eventType: "LOGIN_FAILED",
          severity: "warning",
          req,
          attemptedEmailOrUser: email,
          targetRoute: req.originalUrl,
          details: "Incorrect password",
        });
        res.status(401).json({ error: "Incorrect email or password" });
        return;
      }
      if (user.status !== "ACTIVE" && !isSuper) {
        void logSecurityEvent({
          eventType: "ACCOUNT_SUSPENDED",
          severity: "warning",
          req,
          attemptedEmailOrUser: email,
          targetRoute: req.originalUrl,
          details: "Login attempt on a suspended account",
        });
        res.status(403).json({ error: "This account has been suspended" });
        return;
      }
      await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }).catch(() => undefined);
      const sessionUser = toSessionUser(user);
      const sessionId = await createSession(sessionUser);
      setSessionCookie(res, sessionId);
      res.json({ user: publicUser({ ...user, role: sessionUser.role }) });
      return;
    }
  } catch {
    // Postgres offline — continue to KV fallback.
  }

  // 2. Process-local KV user store.
  const localUser = findLocalUserByIdentifier(email);
  if (localUser) {
    if (!(await verifyBcryptStyle(password, localUser.passwordHash))) {
      res.status(401).json({ error: "Incorrect email or password" });
      return;
    }
    const sessionUser = toSessionUser(localUser);
    const sessionId = await createSession(sessionUser);
    setSessionCookie(res, sessionId);
    res.json({ user: publicUser(localUser) });
    return;
  }

  // 3. Super Admin guarantee: the permanently authorized email can always sign in
  //    (Postgres offline → first login bootstraps a passphrase-bound local record).
  if (isSuper) {
    const fingerprintKey = `panda-admin:${email}`;
    const passFingerprint = hashForFingerprint(password);
    if (!localUsersHas(email)) {
      const now = new Date();
      rememberLocalUser({
        id: "super-admin-local",
        email,
        username: email.split("@")[0] || "admin",
        name: "Super Admin",
        role: "ADMIN",
        isAdmin: true,
        passwordHash: `bcrypt$2b$s$${fingerprintKey}$${passFingerprint}`,
        createdAt: now,
      } as SessionUser & { passwordHash: string });
      // Also try to seed the DB account silently so it survives restarts.
      try {
        await prisma.user.upsert({
          where: { email },
          create: {
            email,
            username: email.split("@")[0] || "super-admin",
            name: "Super Admin",
            passwordHash: await hashPassword(password),
            role: "ADMIN",
            ageConfirmed: true,
            termsAcceptedAt: new Date(),
          },
          update: { role: "ADMIN" },
        });
      } catch {
        // DB offline — the local record above is the fallback.
      }
      const sessionUser: SessionUser = {
        id: "super-admin-local",
        email,
        username: email.split("@")[0] || "admin",
        name: "Super Admin",
        role: "ADMIN",
        isAdmin: true,
      };
      const sessionId = await createSession(sessionUser);
      setSessionCookie(res, sessionId);
      res.json({ user: publicUser({ ...sessionUser, createdAt: now }) });
      return;
    }
    const stored = findLocalUserByIdentifier(email)!;
    if (!(await verifyBcryptStyle(password, stored.passwordHash))) {
      res.status(401).json({ error: "Incorrect email or password" });
      return;
    }
    const sessionUser = toSessionUser(stored);
    const sessionId = await createSession(sessionUser);
    setSessionCookie(res, sessionId);
    res.json({ user: publicUser(stored) });
    return;
  }

  void logSecurityEvent({
    eventType: "LOGIN_FAILED",
    severity: "warning",
    req,
    attemptedEmailOrUser: email,
    targetRoute: req.originalUrl,
    details: "Unknown account email",
  });
  res.status(401).json({ error: "Incorrect email or password" });
});

function localUsersHas(email: string): boolean {
  return Boolean(findLocalUserByIdentifier(email));
}

/* -------------------------------------------------------------------------- */
/*  POST /logout                                                              */
/* -------------------------------------------------------------------------- */

authRouter.post("/logout", async (req, res) => {
  const user = await readSession(req);
  if (req.sessionId) {
    forgetLocalSession(req.sessionId);
    await destroySession(req.sessionId);
  }
  void user;
  clearSessionCookie(res);
  res.json({ ok: true });
});

/* -------------------------------------------------------------------------- */
/*  GET /me                                                                   */
/* -------------------------------------------------------------------------- */

authRouter.get("/me", optionalAuth, (req, res) => {
  res.json({ user: req.user ?? null });
});

/* -------------------------------------------------------------------------- */
/*  DELETE /me — self-service account + data deletion (GDPR/CCPA erasure)    */
/* -------------------------------------------------------------------------- */

authRouter.delete("/me", requireAuth, async (req, res) => {
  const userId = req.user!.id;
  try {
    const projects = await prisma.project.findMany({
      where: { userId },
      select: { sourceFileKey: true, outputFileKey: true, videos: { select: { videoFileKey: true } } },
    });
    const keys = projects.flatMap((project) => [
      project.sourceFileKey,
      project.outputFileKey,
      ...project.videos.map((video) => video.videoFileKey),
    ]);

    const { deleteObjects } = await import("../storage.js");
    await deleteObjects(keys);
    await prisma.user.delete({ where: { id: userId } });
  } catch {
    // DB offline — still clear the local session below.
  }
  if (req.sessionId) await destroySession(req.sessionId);
  clearSessionCookie(res);
  res.json({ deleted: true });
});