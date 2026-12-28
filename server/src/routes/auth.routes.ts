import { Router, type Request, type Response } from "express";
import { z } from "zod";

import {
  clearSessionCookie,
  createSession,
  destroySession,
  optionalAuth,
  readSession,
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

authRouter.post("/register", async (req, res) => {
  if (!(await authRateLimit(req, res))) return;

  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const username = (parsed.data.username?.trim() || email.split("@")[0] || "designer").toLowerCase();

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { username }] },
    select: { id: true, email: true, username: true },
  });
  if (existing) {
    res.status(409).json({
      error: existing.email === email ? "An account with this email already exists" : "That username is taken",
    });
    return;
  }

  const user = await prisma.user.create({
    data: {
      email,
      username,
      name: cleanText(parsed.data.name, 80) || username,
      passwordHash: await hashPassword(parsed.data.password),
      ageConfirmed: true,
      termsAcceptedAt: new Date(),
    },
  });
  await prisma.appSetting.create({ data: { userId: user.id } });

  const sessionUser: SessionUser = {
    id: user.id,
    email: user.email,
    username: user.username,
    name: user.name,
    role: user.role,
    isAdmin: user.role === "ADMIN",
  };
  const sessionId = await createSession(sessionUser);
  setSessionCookie(res, sessionId);
  res.status(201).json({ user: publicUser(user) });
});

authRouter.post("/login", async (req, res) => {
  if (!(await authRateLimit(req, res))) return;

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
    // Security intrusion monitor: log every failed login attempt.
    void logSecurityEvent({
      eventType: "LOGIN_FAILED",
      severity: "warning",
      req,
      attemptedEmailOrUser: email,
      targetRoute: req.originalUrl,
      details: user ? "Incorrect password" : "Unknown account email",
    });
    res.status(401).json({ error: "Incorrect email or password" });
    return;
  }
  if (user.status !== "ACTIVE") {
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
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  const sessionUser: SessionUser = {
    id: user.id,
    email: user.email,
    username: user.username,
    name: user.name,
    role: user.role,
    isAdmin: user.role === "ADMIN",
  };
  const sessionId = await createSession(sessionUser);
  setSessionCookie(res, sessionId);
  res.json({ user: publicUser(user) });
});

authRouter.post("/logout", async (req, res) => {
  const user = await readSession(req);
  if (user && req.sessionId) await destroySession(req.sessionId);
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get("/me", optionalAuth, (req, res) => {
  res.json({ user: req.user ?? null });
});

/** Self-service account + data deletion (GDPR/CCPA erasure). */
authRouter.delete("/me", requireAuth, async (req, res) => {
  const userId = req.user!.id;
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
  if (req.sessionId) await destroySession(req.sessionId);
  clearSessionCookie(res);
  res.json({ deleted: true });
});

function publicUser(user: {
  id: string;
  email: string;
  username: string;
  name: string;
  role: string;
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
  };
}
