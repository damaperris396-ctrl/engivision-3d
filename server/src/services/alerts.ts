import net from "node:net";
import tls from "node:tls";

import { config } from "../config.js";
import { prisma } from "../db.js";
import { cacheGet, cacheSet, getRedis } from "../redis.js";
import { cleanText } from "../sanitize.js";

/**
 * System alert engine
 * ---------------------------------------------------------------------------
 * Creates rows in `SystemAlert` (shown live in the Admin Panel + Navbar bell),
 * pushes a lightweight pub/sub event over Redis so open dashboards refresh
 * instantly (polling `/api/admin/alerts` is the fallback), and dispatches an
 * email to the Admin Alert Email via Resend (HTTP API) or SMTP.
 *
 * Triggers (see callers):
 *   - AI_LIMIT_EXHAUSTED  (high)    every AI model hit its daily limit → sleep mode
 *   - MANUAL_MODE_ACTIVE  (warning) operation mode switched auto → manual
 *   - DAILY_RESET         (info)    00:00 quota + niche comment counter reset
 *   - TOKEN_EXPIRED       (warning) a social account token expired
 *   - SYSTEM              (any)     misc platform alerts
 */

export type AlertType =
  | "AI_LIMIT_EXHAUSTED"
  | "MANUAL_MODE_ACTIVE"
  | "DAILY_RESET"
  | "TOKEN_EXPIRED"
  | "SYSTEM";

export type AlertPriority = "high" | "warning" | "info";

export interface CreateAlertInput {
  type: AlertType;
  priority: AlertPriority;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  /** Set false to create the in-app alert without sending email (e.g. when deduping). */
  notifyEmail?: boolean;
}

export interface AlertRow {
  id: string;
  type: string;
  priority: string;
  title: string;
  message: string;
  metadata: unknown;
  readAt: string | null;
  emailSent: boolean;
  emailError: string | null;
  createdAt: string;
}

const ALERT_CHANNEL = "roomify:alerts:live";
const ALERT_CACHE_KEY = "roomify:cache:alerts:recent";
const ALERT_DEDUPE_PREFIX = "roomify:alerts:dedupe:";

function serialize(row: {
  id: string;
  type: string;
  priority: string;
  title: string;
  message: string;
  metadata: unknown;
  readAt: Date | null;
  emailSent: boolean;
  emailError: string | null;
  createdAt: Date;
}): AlertRow {
  return {
    id: row.id,
    type: row.type,
    priority: row.priority,
    title: row.title,
    message: row.message,
    metadata: row.metadata ?? {},
    readAt: row.readAt ? row.readAt.toISOString() : null,
    emailSent: row.emailSent,
    emailError: row.emailError,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Publishes a "new alert" ping on Redis pub/sub (best-effort). */
async function publishLiveAlert(alert: AlertRow): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.publish(ALERT_CHANNEL, JSON.stringify({ event: "alert", alert }));
  } catch {
    // ignore — clients fall back to polling
  }
}

/**
 * Dedupes identical alert types within a window (e.g. worker ticks that keep
 * seeing exhausted models shouldn't spam the admin every 15 minutes).
 */
export async function wasRecentlyAlerted(type: string, windowSeconds: number): Promise<boolean> {
  if (windowSeconds <= 0) return false;
  const key = `${ALERT_DEDUPE_PREFIX}${type}`;
  const cached = await cacheGet<number>(key);
  if (cached) return true;
  await cacheSet(key, Date.now(), windowSeconds);
  return false;
}

/**
 * Creates a system alert, broadcasts it live, and emails the admin.
 * Never throws — alerting must not break the caller's main work.
 */
export async function createAlert(input: CreateAlertInput): Promise<AlertRow | null> {
  try {
    const title = cleanText(input.title, 160);
    const message = cleanText(input.message, 2000);
    const row = await prisma.systemAlert.create({
      data: {
        type: input.type,
        priority: input.priority,
        title,
        message,
        metadata: (input.metadata ?? {}) as object,
      },
    });
    let alert = serialize(row);

    if (input.notifyEmail !== false) {
      const result = await sendAlertEmail(alert).catch((error: unknown) => ({
        sent: false,
        error: error instanceof Error ? error.message : "email failed",
      }));
      if (result.sent) {
        const updated = await prisma.systemAlert
          .update({ where: { id: row.id }, data: { emailSent: true } })
          .catch(() => null);
        if (updated) alert = serialize(updated);
      } else if (result.error) {
        const updated = await prisma.systemAlert
          .update({ where: { id: row.id }, data: { emailError: cleanText(result.error, 500) } })
          .catch(() => null);
        if (updated) alert = serialize(updated);
      }
    }

    await publishLiveAlert(alert);
    await invalidateAlertCache();
    return alert;
  } catch (error) {
    console.warn("[Panda Draft-alerts] failed to create alert", error);
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*  Read / mutate helpers used by the API + UI                                */
/* -------------------------------------------------------------------------- */

/** Recent alerts + unread count for the Admin Panel and Navbar bell. */
export async function listAlerts(options?: { limit?: number; unreadOnly?: boolean }): Promise<{
  alerts: AlertRow[];
  unreadCount: number;
  total: number;
}> {
  const limit = Math.min(100, Math.max(1, options?.limit ?? 25));
  const [rows, unreadCount, total] = await Promise.all([
    prisma.systemAlert.findMany({
      where: options?.unreadOnly ? { readAt: null } : undefined,
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
    prisma.systemAlert.count({ where: { readAt: null } }),
    prisma.systemAlert.count(),
  ]);
  return { alerts: rows.map(serialize), unreadCount, total };
}

/** Fast unread count for the navbar badge (cached briefly in Redis). */
export async function unreadAlertCount(): Promise<number> {
  const cached = await cacheGet<number>(ALERT_CACHE_KEY);
  if (typeof cached === "number") return cached;
  const count = await prisma.systemAlert.count({ where: { readAt: null } }).catch(() => 0);
  await cacheSet(ALERT_CACHE_KEY, count, 5);
  return count;
}

export async function invalidateAlertCache(): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.del(ALERT_CACHE_KEY);
  } catch {
    // ignore
  }
}

export async function markAlertRead(id: string): Promise<AlertRow | null> {
  const updated = await prisma.systemAlert
    .update({ where: { id }, data: { readAt: new Date() } })
    .catch(() => null);
  await invalidateAlertCache();
  return updated ? serialize(updated) : null;
}

export async function markAllAlertsRead(): Promise<number> {
  const result = await prisma.systemAlert.updateMany({
    where: { readAt: null },
    data: { readAt: new Date() },
  });
  await invalidateAlertCache();
  await publishLiveAlert({ ...emptyPing(), type: "SYSTEM", title: "alerts-read" });
  return result.count;
}

export async function clearAllAlerts(): Promise<number> {
  const result = await prisma.systemAlert.deleteMany({});
  await invalidateAlertCache();
  return result.count;
}

function emptyPing(): AlertRow {
  return {
    id: "read-ping",
    type: "SYSTEM",
    priority: "info",
    title: "",
    message: "",
    metadata: {},
    readAt: new Date().toISOString(),
    emailSent: false,
    emailError: null,
    createdAt: new Date().toISOString(),
  };
}

/* -------------------------------------------------------------------------- */
/*  Email delivery — Resend HTTP API or generic SMTP                          */
/* -------------------------------------------------------------------------- */

/** Resolves the recipient: persisted SiteSetting.adminAlertEmail, else env. */
export async function resolveAdminAlertEmail(): Promise<string> {
  try {
    const row = await prisma.siteSetting.findUnique({
      where: { id: "default" },
      select: { adminAlertEmail: true, supportEmail: true },
    });
    const saved = (row?.adminAlertEmail ?? "").trim();
    if (saved) return saved;
  } catch {
    // fall through to env
  }
  return config.alerts.adminEmail.trim();
}

function isEmailConfigured(): boolean {
  if (config.alerts.resendApiKey) return true;
  return Boolean(config.alerts.smtp.host && config.alerts.smtp.user && config.alerts.smtp.pass);
}

export async function sendAlertEmail(
  alert: Pick<AlertRow, "type" | "priority" | "title" | "message" | "createdAt">,
): Promise<{ sent: boolean; error?: string }> {
  const to = await resolveAdminAlertEmail();
  if (!to) return { sent: false, error: "No ADMIN_ALERT_EMAIL configured" };
  if (!isEmailConfigured()) return { sent: false, error: "Email transport not configured (set RESEND_API_KEY or SMTP_*)" };

  const subject = `[Panda Draft ${alert.priority.toUpperCase()}] ${alert.title}`;
  const dashboard = `${config.frontendUrl}/admin`;
  const text = [
    `Panda Draft Studio 2.0 — System Alert`,
    ``,
    `Type: ${alert.type}`,
    `Priority: ${alert.priority}`,
    `Time: ${alert.createdAt}`,
    ``,
    alert.message,
    ``,
    `Open the Admin Panel: ${dashboard}`,
  ].join("\n");
  const html = `<p><strong>${escapeHtml(alert.title)}</strong></p><p>${escapeHtml(alert.message)}</p><p style="color:#666">Type: ${escapeHtml(alert.type)} · Priority: ${escapeHtml(alert.priority)} · ${escapeHtml(alert.createdAt)}</p><p><a href="${escapeHtml(dashboard)}">Open the Admin Panel</a></p>`;

  try {
    if (config.alerts.resendApiKey) {
      const from = config.alerts.resendFrom || config.alerts.fromEmail || "Roomify Alerts <onboarding@resend.dev>";
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.alerts.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
      });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        return { sent: false, error: `Resend HTTP ${response.status}: ${body.slice(0, 200)}` };
      }
      return { sent: true };
    }
    const from = config.alerts.fromEmail || config.alerts.smtp.user;
    await sendSmtp({ from, to, subject, text });
    return { sent: true };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : "email transport error" };
  }
}

/** Minimal SMTP client (EHLO → STARTTLS when offered → AUTH LOGIN → send). */
function sendSmtp(input: { from: string; to: string; subject: string; text: string }): Promise<void> {
  const { host, port, secure, user, pass } = config.alerts.smtp;
  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });
    let buffer = "";
    let active: net.Socket = socket;
    const waiters: Array<(line: string) => void> = [];

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      let idx: number;
      while ((idx = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        // Multi-line replies have "-" after the code; the final line has a space.
        if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
          const waiter = waiters.shift();
          if (waiter) waiter(line);
        }
      }
    };

    const attach = (sock: net.Socket) => {
      active = sock;
      sock.on("data", onData);
      sock.on("error", (err) => reject(err));
      sock.on("timeout", () => reject(new Error("SMTP timeout")));
    };
    attach(socket);
    socket.setTimeout(15_000);

    const expect = () =>
      new Promise<string>((res, rej) => {
        const timer = setTimeout(() => rej(new Error("SMTP response timeout")), 15_000);
        waiters.push((line) => {
          clearTimeout(timer);
          res(line);
        });
      });

    const send = (line: string) => active.write(`${line}\r\n`);
    const b64 = (value: string) => Buffer.from(value, "utf8").toString("base64");
    const command = async (line: string, expectCode: string) => {
      send(line);
      const reply = await expect();
      if (!reply.startsWith(expectCode)) throw new Error(`SMTP error for "${line.split(" ")[0]}": ${reply}`);
      return reply;
    };

    void (async () => {
      try {
        const greeting = await expect();
        if (!greeting.startsWith("220")) throw new Error(`SMTP greeting failed: ${greeting}`);
        await command("EHLO pandadraft.studio", "250");
        if (!secure && port === 587) {
          await command("STARTTLS", "220");
          const secured = tls.connect({ socket: active, servername: host });
          attach(secured);
          await command("EHLO pandadraft.studio", "250");
        }
        await command("AUTH LOGIN", "334");
        await command(b64(user), "334");
        await command(b64(pass), "235");
        await command(`MAIL FROM:<${input.from}>`, "250");
        await command(`RCPT TO:<${input.to}>`, "250");
        await command("DATA", "354");
        const body = [
          `From: ${input.from}`,
          `To: ${input.to}`,
          `Subject: =?UTF-8?B?${b64(input.subject)}?=`,
          `MIME-Version: 1.0`,
          `Content-Type: text/plain; charset=UTF-8`,
          ``,
          input.text.replace(/\r?\n/g, "\r\n").replace(/^\./gm, ".."),
        ].join("\r\n");
        // Terminate the DATA section with a single dot line.
        send(`${body}\r\n.`);
        const done = await expect();
        if (!done.startsWith("250")) throw new Error(`SMTP DATA rejected: ${done}`);
        send("QUIT");
        socket.end();
        resolve();
      } catch (error) {
        socket.destroy();
        reject(error instanceof Error ? error : new Error("SMTP failed"));
      }
    })();
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* -------------------------------------------------------------------------- */
/*  Trigger helpers                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Trigger 2 — Operation Mode switched from Automatic (auto) to Manual.
 * Raises a warning alert + emails the admin so automated posting isn't left
 * paused by accident.
 */
export async function notifyManualModeActivated(actor: { id?: string; email?: string }): Promise<void> {
  await createAlert({
    type: "MANUAL_MODE_ACTIVE",
    priority: "warning",
    title: "Automation switched to Manual mode",
    message:
      "Operation Mode was switched from Automatic to Manual. Autonomous posting, video generation and drip commenting are paused and new AI output waits in the Pending Approval queue until you approve it or switch back to Automatic.",
    metadata: { actorId: actor.id ?? null, actorEmail: actor.email ?? null },
  });
}

/**
 * Trigger 3b — A social platform access token expired / could not be refreshed.
 */
export async function notifyTokenExpired(input: {
  userId: string;
  platform: string;
  accountName?: string;
  accountId?: string;
}): Promise<void> {
  await createAlert({
    type: "TOKEN_EXPIRED",
    priority: "warning",
    title: `${input.platform} token expired — reconnect required`,
    message: `The ${input.platform} account${input.accountName ? ` "${input.accountName}"` : ""} has an expired access token and can no longer publish or comment. Reconnect it from Social Automation → Social Accounts.`,
    metadata: { userId: input.userId, platform: input.platform, accountId: input.accountId ?? null },
  });
}

/**
 * Sweeps for connected accounts whose token has already expired and raises a
 * TOKEN_EXPIRED alert once per account (deduped by accountId in metadata).
 * Called from the worker and on dashboard load so the admin is notified even
 * when no publish attempt is made.
 */
export async function sweepExpiredTokens(): Promise<number> {
  let alerted = 0;
  try {
    const expired = await prisma.socialAccount.findMany({
      where: {
        status: "CONNECTED",
        expiresAt: { lt: new Date() },
      },
      select: { id: true, userId: true, platform: true, accountName: true, accountId: true },
      take: 50,
    });
    for (const account of expired) {
      const existing = await prisma.systemAlert.findFirst({
        where: {
          type: "TOKEN_EXPIRED",
          metadata: { path: ["accountId"], equals: account.accountId },
        },
        select: { id: true },
      });
      await prisma.socialAccount
        .update({ where: { id: account.id }, data: { status: "TOKEN_EXPIRED" } })
        .catch(() => undefined);
      if (existing) continue;
      await notifyTokenExpired({
        userId: account.userId,
        platform: account.platform,
        accountName: account.accountName,
        accountId: account.accountId,
      });
      alerted += 1;
    }
  } catch (error) {
    console.warn("[Panda Draft-alerts] token expiry sweep failed", error);
  }
  return alerted;
}
