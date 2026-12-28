import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";

import { config } from "./config.js";
import { prisma } from "./db.js";
import { authRouter } from "./routes/auth.routes.js";
import { projectsRouter } from "./routes/projects.routes.js";
import {
  commentsRouter,
  postsRouter,
  settingsRouter,
  videosRouter,
} from "./routes/automation.routes.js";
import { socialRouter } from "./routes/social.routes.js";
import { adminRouter } from "./routes/admin.routes.js";
import { publicRouter } from "./routes/public.routes.js";
import { autonomyRouter, adminModelRouter } from "./routes/autonomy.routes.js";
import { paymentsRouter } from "./routes/payments.routes.js";
import { modelsRouter, adminModelsRouter } from "./routes/models.routes.js";
import { registerJobs } from "./worker/jobs.js";
import { rateLimit } from "./redis.js";
import { clientIp, ipBanMiddleware, logSecurityEvent } from "./services/security.js";

const app = express();

// Behind Nginx load balancer: trust X-Forwarded-* so rate limiting sees real IPs.
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        mediaSrc: ["'self'", "blob:", "https:"],
        fontSrc: ["'self'", "data:"],
        connectSrc: ["'self'", ...config.allowedOrigins],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
      },
    },
    crossOriginResourcePolicy: { policy: "cross-origin" },
    xFrameOptions: { action: "deny" },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    hsts: config.env === "production" ? { maxAge: 15552000, includeSubDomains: true } : false,
    xContentTypeOptions: true,
  }),
);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow same-origin / server-to-server (no Origin header).
      if (!origin) return callback(null, true);
      if (config.allowedOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  }),
);
app.use(cookieParser());
// Capture raw JSON bytes for payment webhook HMAC verification (Paystack/PayPal).
app.use(
  express.json({
    limit: "25mb",
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
    },
  }),
);
// Reject requests from one-click banned IPs (Security tab → Ban IP).
app.use(ipBanMiddleware);

// Load balancer / container healthcheck + readiness indicator.
app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "panda-draft-api", pid: process.pid, time: new Date().toISOString() });
});
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "panda-draft-api", time: new Date().toISOString() });
});

// Redis-backed API rate limiting (auth endpoints add a tighter per-IP limit).
app.use("/api", async (req, res, next) => {
  const ip = clientIp(req);
  const result = await rateLimit(`api:${ip}`, config.rateLimit.apiMax, config.rateLimit.windowSeconds);
  res.setHeader("X-RateLimit-Remaining", String(result.remaining));
  if (!result.allowed) {
    res.setHeader("Retry-After", String(result.retryAfterSeconds));
    // Security intrusion monitor: log rate-limit triggers.
    void logSecurityEvent({
      eventType: "RATE_LIMIT",
      severity: "warning",
      req,
      ipAddress: ip,
      targetRoute: req.originalUrl,
      details: `API rate limit exceeded (${config.rateLimit.apiMax}/${config.rateLimit.windowSeconds}s)`,
    });
    res.status(429).json({ error: "Too many requests. Please slow down." });
    return;
  }
  next();
});

app.use("/api/public", publicRouter);
app.use("/api/models", modelsRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/auth", authRouter);
app.use("/api/projects", projectsRouter);
app.use("/api/social", socialRouter);
app.use("/api/autonomy", autonomyRouter);
app.use("/api/admin/models", adminModelsRouter);
app.use("/api/admin", adminModelRouter);
app.use("/api/videos", videosRouter);
app.use("/api/posts", postsRouter);
app.use("/api/comments", commentsRouter);
app.use("/api/settings", settingsRouter);
app.use("/api/admin", adminRouter);

app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[panda-draft-api] unhandled error", error);
  res.status(500).json({ error: config.env === "production" ? "Internal server error" : error.message });
});

// `dev:all` sets ROOMIFY_DISABLE_WORKER=1 so the API process does not also run
// BullMQ consumers; the dedicated worker process handles those. The autonomous
// cron engine still runs inside the API process unless explicitly disabled, so
// automatic mode works out of the box in local dev (no Redis / worker needed).
if (process.env.ROOMIFY_DISABLE_WORKER !== "1") {
  registerJobs();
}
if (process.env.ROOMIFY_DISABLE_AUTONOMOUS !== "1") {
  import("./workers/autonomousWorker.js")
    .then((mod) => mod.registerAutonomousWorker())
    .catch((error) => console.warn("[panda-draft-api] autonomous worker not started", error));
}

const server = app.listen(config.port, () => {
  console.log(`[panda-draft-api] listening on http://localhost:${config.port}`);
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
}
process.on("SIGINT", () => void shutdown().then(() => process.exit(0)));
process.on("SIGTERM", () => void shutdown().then(() => process.exit(0)));
