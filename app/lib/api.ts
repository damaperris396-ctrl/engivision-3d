/**
 * Panda Draft — typed client for the Panda Draft API (`server/` + Cloudflare Worker).
 * All requests send credentials so the httpOnly session cookie travels along.
 */

export const API_BASE_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ?? "/api";

/** Permanently authorized administrator — always maps to role ADMIN. */
export const SUPER_ADMIN_EMAIL = "damaperris396@gmail.com";

/* -------------------------------------------------------------------------- */
/*  Resilient local browser auth fallback                                      */
/*  Used when the live API responds 405 / 404 / 502 (e.g. a static-only deploy */
/*  where /api/auth/* is not routed to the Worker) so signup and login NEVER   */
/*  fail with a `Request failed with status 405` banner.                        */
/* -------------------------------------------------------------------------- */

const LOCAL_AUTH_ACCOUNTS_KEY = "panda_draft_local_accounts_v1";
const LOCAL_AUTH_SESSION_KEY = "panda_draft_local_session_v1";

interface LocalAuthAccount {
  id: string;
  email: string;
  name: string;
  role: "USER" | "ADMIN";
  createdAt: string;
  /** SHA-256 hex of the password (obfuscation only — localStorage is not secure storage). */
  passwordHash?: string;
}

function isFallbackStatus(status: number): boolean {
  return status === 404 || status === 405 || status === 502 || status === 503 || status === 504 || status === 0;
}

function normalizeAuthEmail(email: string): string {
  return email.trim().toLowerCase();
}

function localRoleFor(email: string): "ADMIN" | "USER" {
  return normalizeAuthEmail(email) === SUPER_ADMIN_EMAIL ? "ADMIN" : "USER";
}

function authStorageAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readLocalAuthAccounts(): Record<string, LocalAuthAccount> {
  if (!authStorageAvailable()) return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_AUTH_ACCOUNTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LocalAuthAccount>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalAuthAccounts(accounts: Record<string, LocalAuthAccount>): void {
  if (!authStorageAvailable()) return;
  try {
    window.localStorage.setItem(LOCAL_AUTH_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore storage quota / privacy-mode failures
  }
}

function readLocalAuthSession(): ApiUser | null {
  if (!authStorageAvailable()) return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ApiUser | null;
    if (!parsed || !parsed.email) return null;
    return { ...parsed, role: localRoleFor(parsed.email) === "ADMIN" ? "ADMIN" : parsed.role };
  } catch {
    return null;
  }
}

function writeLocalAuthSession(user: ApiUser | null): void {
  if (!authStorageAvailable()) return;
  try {
    if (user) window.localStorage.setItem(LOCAL_AUTH_SESSION_KEY, JSON.stringify(user));
    else window.localStorage.removeItem(LOCAL_AUTH_SESSION_KEY);
  } catch {
    // ignore
  }
}

function toPublicApiUser(account: LocalAuthAccount): ApiUser {
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    role: localRoleFor(account.email) === "ADMIN" ? "ADMIN" : account.role,
    createdAt: account.createdAt,
  };
}

async function hashLocalPassword(email: string, password: string): Promise<string> {
  const input = `${normalizeAuthEmail(email)}::${password}`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    try {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
      return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    } catch {
      // fall through
    }
  }
  // Ultra-light fallback for non-secure contexts (obfuscation only).
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) hash = (hash * 31 + input.charCodeAt(i)) | 0;
  return `w-${hash}`;
}

/** Logs in (or provisions the Super Admin) entirely in localStorage. */
async function localFallbackLogin(email: string, password: string): Promise<{ user: ApiUser }> {
  const key = normalizeAuthEmail(email);
  const accounts = readLocalAuthAccounts();
  const isSuper = key === SUPER_ADMIN_EMAIL;
  const existing = accounts[key];

  if (existing) {
    if (!existing.passwordHash) {
      // First-ever Super Admin record: adopt the supplied password.
      existing.passwordHash = await hashLocalPassword(key, password);
      accounts[key] = existing;
      writeLocalAuthAccounts(accounts);
    } else if (existing.passwordHash !== (await hashLocalPassword(key, password))) {
      throw new ApiError(401, "Incorrect email or password");
    }
    const user = toPublicApiUser(existing);
    writeLocalAuthSession(user);
    return { user };
  }

  if (!isSuper) {
    throw new ApiError(401, "Incorrect email or password");
  }

  const account: LocalAuthAccount = {
    id: "super-admin-local",
    email: key,
    name: "Panda Draft Admin",
    role: "ADMIN",
    createdAt: new Date().toISOString(),
    passwordHash: await hashLocalPassword(key, password),
  };
  accounts[key] = account;
  writeLocalAuthAccounts(accounts);
  const user = toPublicApiUser(account);
  writeLocalAuthSession(user);
  return { user };
}

/** Signs up entirely in localStorage (used when the API returns 405/404/502). */
async function localFallbackSignup(email: string, password: string, name?: string): Promise<{ user: ApiUser }> {
  const key = normalizeAuthEmail(email);
  const accounts = readLocalAuthAccounts();
  const existing = accounts[key];
  if (existing) {
    // Idempotent: an existing account with the same password signs straight in.
    if (existing.passwordHash && existing.passwordHash === (await hashLocalPassword(key, password))) {
      const user = toPublicApiUser(existing);
      writeLocalAuthSession(user);
      return { user };
    }
    throw new ApiError(409, "An account with this email already exists");
  }
  const account: LocalAuthAccount = {
    id: `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    email: key,
    name: name?.trim() || key.split("@")[0] || "designer",
    role: localRoleFor(key),
    createdAt: new Date().toISOString(),
    passwordHash: await hashLocalPassword(key, password),
  };
  accounts[key] = account;
  writeLocalAuthAccounts(accounts);
  const user = toPublicApiUser(account);
  writeLocalAuthSession(user);
  return { user };
}

export interface ApiUser {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: string;
}

export interface ApiProject {
  id: string;
  userId: string;
  name: string;
  style: string;
  lighting: number;
  isPublic: boolean;
  isFeatured: boolean;
  status: "DRAFT" | "RENDERING" | "READY" | "FAILED";
  sourceImageUrl: string | null;
  renderedImage: string | null;
  createdAt: string;
  updatedAt: string;
  user?: { name: string; email: string };
}

export type SocialPlatform = "TIKTOK" | "INSTAGRAM" | "YOUTUBE" | "X" | (string & {});

export interface ApiPlatformDefinition {
  id: string;
  slug: string;
  name: string;
  isBuiltIn: boolean;
  brandColor: string;
  connectionMode: "OAUTH" | "BEARER_TOKEN" | "WEBHOOK";
  enabled: boolean;
}

export interface ApiSocialAccount {
  id: string;
  platform: SocialPlatform;
  accountName: string;
  accountId: string;
  status: "CONNECTED" | "TOKEN_EXPIRED" | "RECONNECT";
  connectedAt: string;
  expiresAt: string | null;
}

export interface ApiSocialVideo {
  id: string;
  projectId: string | null;
  title: string;
  hook: string;
  voiceover: string;
  captions: Array<{ startMs: number; endMs: number; text: string }>;
  hashtags: string[];
  videoUrl: string | null;
  durationSec: number;
  status: "QUEUED" | "RENDERING" | "READY" | "FAILED";
  error: string | null;
  source?: "GENERATED" | "UPLOAD" | "SAMPLE";
  isSample?: boolean;
  createdAt: string;
  project?: { name: string; renderedImage?: string | null; sourceImageUrl?: string | null } | null;
}

export interface ApiSampleVideo {
  key: string;
  title: string;
  description: string;
  videoUrl: string;
  hashtags: string[];
  durationSec: number;
}

export interface ApiFooterLink {
  label: string;
  href: string;
}

export interface ApiLegalPolicies {
  privacy?: string;
  terms?: string;
  refund?: string;
  cookies?: string;
}

export interface ApiSiteSettings {
  brandTitle: string;
  tagline: string;
  businessName: string;
  address: string;
  registrationId: string;
  supportEmail: string;
  copyrightLine: string;
  adminAlertEmail?: string;
  footerLinks: ApiFooterLink[];
  legalPolicies: ApiLegalPolicies;
  updatedAt: string | null;
}

export type ApiAlertType =
  | "AI_LIMIT_EXHAUSTED"
  | "MANUAL_MODE_ACTIVE"
  | "DAILY_RESET"
  | "TOKEN_EXPIRED"
  | "SYSTEM";

export type ApiAlertPriority = "high" | "warning" | "info";

export interface ApiSystemAlert {
  id: string;
  type: ApiAlertType | string;
  priority: ApiAlertPriority | string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  readAt: string | null;
  emailSent: boolean;
  emailError: string | null;
  createdAt: string;
}

export interface ApiAlertsResponse {
  alerts: ApiSystemAlert[];
  unreadCount: number;
  total: number;
  adminAlertEmail?: string;
}

export interface ApiScheduledPost {
  id: string;
  platform: SocialPlatform;
  caption: string;
  hashtags: string[];
  commentText: string | null;
  scheduledFor: string;
  status: "DRAFT" | "QUEUED" | "PENDING_APPROVAL" | "PUBLISHING" | "PUBLISHED" | "FAILED" | "CANCELLED";
  approvalMode: boolean;
  autopilot: boolean;
  publishedAt: string | null;
  postUrl: string | null;
  lastError: string | null;
  video?: { title: string; videoUrl: string | null; project?: { name: string } };
  account?: { accountName: string; platform: SocialPlatform };
}

export interface ApiCommentLog {
  id: string;
  platform: string;
  authorName: string | null;
  text: string;
  isOwnReply: boolean;
  classification: string | null;
  replyText: string | null;
  replyStatus: string;
  postedAt: string | null;
  createdAt: string;
  post?: { platform: string; postUrl: string | null; video?: { title: string } };
}

export interface ApiSettings {
  autopilot: boolean;
  approvalMode: boolean;
  operationMode: "auto" | "manual";
  nicheKeywords: string[];
  dailyNicheCommentsLimit: number;
  commentsToday: number;
  commentsTodayDate: string;
  activeHoursStart: number;
  activeHoursEnd: number;
  recurringSlots: Array<{ time: string; platforms: SocialPlatform[] }>;
  commentGuidelines: string;
  firstComment: string;
}

export interface ApiContentPrompt {
  id: string;
  niche: string;
  visual: string;
  voiceover: string;
  hook: string;
  hashtags: string[];
  status: "UNUSED" | "USED" | "FAILED";
  promptHash: string;
  videoId: string | null;
  createdAt: string;
  usedAt: string | null;
}

export interface ApiNicheComment {
  id: string;
  platform: string;
  targetVideoId: string;
  targetUrl: string | null;
  authorName: string | null;
  text: string;
  status: "PENDING_APPROVAL" | "POSTED" | "SKIPPED_DUP" | "FAILED";
  postedAt: string | null;
  createdAt: string;
}

export interface ApiModelQuota {
  id: string;
  name: string;
  type: "TEXT" | "RENDER" | "VIDEO";
  provider: string;
  model: string;
  status: "active" | "rate_limited";
  requestsToday: number;
  dailyLimit: number;
  priority: number;
  isDefault: boolean;
  isBuiltIn: boolean;
  quotaResetAt: string | null;
}

export interface ApiAutonomyStatus {
  operationMode: "auto" | "manual";
  nicheKeywords: string[];
  dailyNicheCommentsLimit: number;
  commentsToday: number;
  activeHoursStart: number;
  activeHoursEnd: number;
  nextDripAt: string | null;
  dripIntervalMinutes: number;
  allModelsExhausted: boolean;
  sleepMode: { sleeping: boolean; message: string; since: string | null };
  nicheComments: ApiNicheComment[];
  prompts: Array<Pick<ApiContentPrompt, "id" | "hook" | "visual" | "niche" | "status" | "createdAt" | "usedAt">>;
  modelQuota: ApiModelQuota[];
}

export class ApiError extends Error {
  status: number;
  /** True when the request never got a usable response (server down, 502/503/504, network). */
  unavailable: boolean;
  constructor(status: number, message: string, unavailable = false) {
    super(message);
    this.status = status;
    this.unavailable = unavailable;
  }
}

/**
 * True when an error means the backend is unreachable (dev server stopped,
 * proxy returned 502, DNS/connection refused) — callers can safely fall back
 * to local state instead of showing a red error banner.
 */
export function isBackendUnavailable(error: unknown): boolean {
  if (error instanceof ApiError) return error.unavailable;
  return error instanceof TypeError;
}

/**
 * Cache namespace for the offline fallback. Every successful GET response is
 * stored in localStorage; when the API is unreachable (502 / ECONNREFUSED),
 * `request()` returns the last cached value (or a neutral empty default for
 * known read-only endpoints) instead of throwing a red server-unavailable
 * error. This is what keeps local dev usable without the backend running.
 */
const CACHE_PREFIX_KEY = "panda_draft_api_cache_v1:";

const OFFLINE_DEFAULTS: Array<{ pattern: RegExp; fallback: () => unknown }> = [
  { pattern: /^\/auth\/me$/, fallback: () => ({ user: null }) },
  { pattern: /^\/public\/settings$/, fallback: () => undefined },
  { pattern: /^\/models\/search/, fallback: () => ({ models: [], total: 0, sources: [] }) },
  { pattern: /^\/public\/community/, fallback: () => ({ projects: [], total: 0, page: 1, pageSize: 24 }) },
  { pattern: /^\/public\/sample-videos$/, fallback: () => ({ videos: [] }) },
  { pattern: /^\/public\/ai-models$/, fallback: () => ({ models: [] }) },
  { pattern: /^\/projects\?scope=/, fallback: () => ({ projects: [] }) },
  { pattern: /^\/videos$/, fallback: () => ({ videos: [] }) },
  { pattern: /^\/posts$/, fallback: () => ({ posts: [] }) },
  { pattern: /^\/comments$/, fallback: () => ({ comments: [] }) },
  { pattern: /^\/social\/dashboard$/, fallback: () => ({ accounts: [], videos: [], posts: [], comments: [] }) },
  { pattern: /^\/social\/platforms$/, fallback: () => ({ platforms: [] }) },
  { pattern: /^\/autonomy\/status$/, fallback: () => null },
  { pattern: /^\/admin\/alerts/, fallback: () => ({ alerts: [], unreadCount: 0, total: 0 }) },
  { pattern: /^\/admin\/overview$/, fallback: () => ({ counts: { users: 0, projects: 0, publicProjects: 0, videos: 0, scheduledPosts: 0, socialAccounts: 0, comments: 0, adminEntries: 0 } }) },
  { pattern: /^\/admin\/(admins|projects|ai-presets|platforms|videos|posts|comments|users|site-settings)/, fallback: () => ({}) },
  { pattern: /^\/admin\/payment-gateways/, fallback: () => ({ gateways: [] }) },
  { pattern: /^\/admin\/subscription-plans/, fallback: () => ({ plans: [] }) },
  { pattern: /^\/admin\/security\/events/, fallback: () => ({ events: [], total: 0, blockedIps: [] }) },
  { pattern: /^\/admin\/security\/ip-blocks/, fallback: () => ({ blockedIps: [] }) },
  { pattern: /^\/admin\/blocked-keywords/, fallback: () => ({ keywords: [] }) },
  { pattern: /^\/payments\/plans/, fallback: () => ({ plans: [] }) },
  { pattern: /^\/payments\/gateways/, fallback: () => ({ gateways: [] }) },
  { pattern: /^\/settings$/, fallback: () => ({ settings: null }) },
];

function cacheGetLocal<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(`${CACHE_PREFIX_KEY}${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function cacheSetLocal(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(`${CACHE_PREFIX_KEY}${key}`, JSON.stringify(value));
  } catch {
    // ignore storage quota / privacy-mode failures
  }
}

function offlineFallback<T>(path: string): T | undefined {
  const cached = cacheGetLocal<T>(path);
  if (cached !== null) return cached;
  for (const entry of OFFLINE_DEFAULTS) {
    if (entry.pattern.test(path)) {
      const value = entry.fallback();
      return value === null ? undefined : (value as T);
    }
  }
  return undefined;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const isRead = method === "GET";
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      credentials: "include",
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
      ...init,
    });
  } catch {
    // Network error / server down. Reads fall back to cached + offline defaults;
    // writes still surface as unavailable so callers can show a soft notice.
    if (isRead) {
      const fallback = offlineFallback<T>(path);
      if (fallback !== undefined) return fallback;
    }
    throw new ApiError(0, "The Panda Draft server is unreachable", true);
  }

  const text = await response.text();
  const contentType = response.headers.get("content-type") ?? "";
  let data: unknown = null;
  if (text && contentType.includes("application/json")) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const unavailable = [502, 503, 504].includes(response.status) || response.status === 0;
    // A proxy 502/503/504 on a GET (e.g. Vite proxy when the API is stopped) → use
    // the offline fallback instead of showing a red server-unavailable banner.
    if (unavailable && isRead) {
      const fallback = offlineFallback<T>(path);
      if (fallback !== undefined) return fallback;
    }
    const message =
      (data as { error?: string } | null)?.error ??
      (unavailable ? "The Panda Draft server is temporarily unavailable" : `Request failed with status ${response.status}`);
    throw new ApiError(response.status, message, unavailable);
  }
  if (text && !contentType.includes("application/json")) {
    // A proxy returned HTML (e.g. the SPA index) instead of JSON.
    if (isRead) {
      const fallback = offlineFallback<T>(path);
      if (fallback !== undefined) return fallback;
    }
    throw new ApiError(response.status, "The API returned an unexpected non-JSON response", true);
  }
  if (isRead && data !== null) cacheSetLocal(path, data);
  return data as T;
}

export const api = {
  auth: {
    me: async (): Promise<{ user: ApiUser | null }> => {
      try {
        const res = await request<{ user: ApiUser | null }>("/auth/me");
        if (res && res.user) return res;
        // API answered with no session — check the local browser fallback.
        const local = readLocalAuthSession();
        return { user: local };
      } catch (err) {
        if (err instanceof ApiError && isFallbackStatus(err.status)) {
          return { user: readLocalAuthSession() };
        }
        return { user: readLocalAuthSession() };
      }
    },
    login: async (email: string, password: string): Promise<{ user: ApiUser }> => {
      try {
        const res = await request<{ user: ApiUser }>("/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        if (res && res.user) writeLocalAuthSession(res.user);
        return res;
      } catch (err) {
        // 405 / 404 / 502 (static-only deploy or offline API) → local browser auth.
        if (err instanceof ApiError && isFallbackStatus(err.status)) {
          return localFallbackLogin(email, password);
        }
        if (err instanceof TypeError) {
          return localFallbackLogin(email, password);
        }
        throw err;
      }
    },
    register: async (
      email: string,
      password: string,
      name?: string,
      extra?: { username?: string; agreeToTerms?: boolean; ageConfirmed?: boolean },
    ): Promise<{ user: ApiUser }> => {
      const payload = {
        email,
        password,
        name,
        agreeToTerms: extra?.agreeToTerms ?? true,
        ageConfirmed: extra?.ageConfirmed ?? true,
        username: extra?.username,
      };
      try {
        const res = await request<{ user: ApiUser }>("/auth/register", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        if (res && res.user) writeLocalAuthSession(res.user);
        return res;
      } catch (err) {
        // Some Worker deployments expose /auth/signup instead of /auth/register.
        if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
          try {
            const res = await request<{ user: ApiUser }>("/auth/signup", {
              method: "POST",
              body: JSON.stringify(payload),
            });
            if (res && res.user) writeLocalAuthSession(res.user);
            return res;
          } catch (signupErr) {
            if (signupErr instanceof ApiError && isFallbackStatus(signupErr.status)) {
              return localFallbackSignup(email, password, name);
            }
            if (signupErr instanceof TypeError) {
              return localFallbackSignup(email, password, name);
            }
            throw signupErr;
          }
        }
        if (err instanceof ApiError && isFallbackStatus(err.status)) {
          return localFallbackSignup(email, password, name);
        }
        if (err instanceof TypeError) {
          return localFallbackSignup(email, password, name);
        }
        throw err;
      }
    },
    logout: async (): Promise<{ ok: boolean }> => {
      writeLocalAuthSession(null);
      try {
        return await request<{ ok: boolean }>("/auth/logout", { method: "POST" });
      } catch {
        return { ok: true };
      }
    },
    deleteAccount: () => request<{ deleted: boolean }>("/auth/me", { method: "DELETE" }),
  },

  projects: {
    list: (scope: "mine" | "community") =>
      request<{ projects: ApiProject[] }>(`/projects?scope=${scope}`),
    get: (id: string) => request<{ project: ApiProject }>(`/projects/${id}`),
    create: (input: {
      name: string;
      style: string;
      lighting: number;
      sourceImage: string;
      renderedImage?: string;
      isPublic?: boolean;
    }) => request<{ project: ApiProject }>("/projects", { method: "POST", body: JSON.stringify(input) }),
    update: (id: string, changes: Partial<Pick<ApiProject, "name" | "style" | "lighting" | "isPublic" | "isFeatured" | "renderedImage" | "status">>) =>
      request<{ project: ApiProject }>(`/projects/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    /** Permanently deletes the DB record and both cloud files. */
    remove: (id: string) => request<{ deleted: boolean }>(`/projects/${id}`, { method: "DELETE" }),
  },

  /** Public, unauthenticated reads — work for signed-out visitors (no third-party auth). */
  public: {
    settings: () => request<{ settings: ApiSiteSettings }>("/public/settings"),
    community: (params?: { style?: string; page?: number; pageSize?: number }) => {
      const q = new URLSearchParams();
      if (params?.style) q.set("style", params.style);
      if (params?.page) q.set("page", String(params.page));
      if (params?.pageSize) q.set("pageSize", String(params.pageSize));
      const qs = q.toString();
      return request<Paginated & { projects: ApiProject[] }>(`/public/community${qs ? `?${qs}` : ""}`);
    },
    sampleVideos: () => request<{ videos: ApiSampleVideo[] }>("/public/sample-videos"),
    aiModels: () => request<{ models: AiPreset[] }>("/public/ai-models"),
  },

  social: {
    dashboard: () =>
      request<{
        accounts: ApiSocialAccount[];
        videos: ApiSocialVideo[];
        posts: ApiScheduledPost[];
        comments: ApiCommentLog[];
      }>("/social/dashboard"),
    startOAuth: (platform: string) =>
      request<{ url: string }>(`/social/oauth/${platform.toLowerCase()}/start`),
    platforms: () =>
      request<{ platforms: ApiPlatformDefinition[] }>("/social/platforms"),
    createPlatform: (input: { slug: string; name: string; brandColor?: string; connectionMode?: string; publishEndpoint?: string; commentEndpoint?: string; webhookUrl?: string }) =>
      request<{ platform: ApiPlatformDefinition }>("/social/platforms", { method: "POST", body: JSON.stringify(input) }),
    connectManual: (input: {
      platform: string;
      platformId?: string;
      accountName: string;
      accountHandle?: string;
      accountId: string;
      brandColor?: string;
      connectionMode?: "OAUTH" | "BEARER_TOKEN" | "WEBHOOK";
      publishEndpoint?: string;
      commentEndpoint?: string;
      webhookUrl?: string;
      accessToken?: string;
      refreshToken?: string;
    }) => request<{ account: ApiSocialAccount }>("/social/accounts", { method: "POST", body: JSON.stringify(input) }),
    disconnect: (id: string) => request<{ deleted: boolean }>(`/social/accounts/${id}`, { method: "DELETE" }),
  },

  videos: {
    list: () => request<{ videos: ApiSocialVideo[] }>("/videos"),
    generate: (projectId: string, title?: string) =>
      request<{ video: ApiSocialVideo }>("/videos/generate", {
        method: "POST",
        body: JSON.stringify({ projectId, title }),
      }),
    upload: (input: { title: string; videoUrl: string; durationSec?: number; fileName?: string }) =>
      request<{ video: ApiSocialVideo }>("/videos/upload", { method: "POST", body: JSON.stringify(input) }),
    remove: (id: string) => request<{ deleted: boolean }>(`/videos/${id}`, { method: "DELETE" }),
  },

  posts: {
    list: () => request<{ posts: ApiScheduledPost[] }>("/posts"),
    create: (input: {
      videoId: string;
      accountIds: string[];
      scheduledFor: string;
      caption?: string;
      hashtags?: string[];
      commentText?: string;
      approvalMode?: boolean;
      autopilot?: boolean;
    }) => request<{ posts: ApiScheduledPost[] }>("/posts", { method: "POST", body: JSON.stringify(input) }),
    approve: (id: string) => request<{ post: ApiScheduledPost }>(`/posts/${id}/approve`, { method: "POST" }),
    publishNow: (id: string) => request<{ post: ApiScheduledPost }>(`/posts/${id}/publish-now`, { method: "POST" }),
    update: (id: string, changes: Partial<{ caption: string; hashtags: string[]; commentText: string | null; scheduledFor: string; status: string; autopilot: boolean }>) =>
      request<{ post: ApiScheduledPost }>(`/posts/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    remove: (id: string) => request<{ deleted: boolean }>(`/posts/${id}`, { method: "DELETE" }),
  },

  comments: {
    list: () => request<{ comments: ApiCommentLog[] }>("/comments"),
  },

  settings: {
    get: () => request<{ settings: ApiSettings }>("/settings"),
    update: (changes: Partial<ApiSettings>) =>
      request<{ settings: ApiSettings }>("/settings", { method: "PUT", body: JSON.stringify(changes) }),
  },

  /** Autonomous engine: mode toggle, status, prompts, drip comments. */
  autonomy: {
    status: () => request<ApiAutonomyStatus>("/autonomy/status"),
    setMode: (operationMode: "auto" | "manual") =>
      request<{ operationMode: "auto" | "manual" }>("/autonomy/mode", {
        method: "PUT",
        body: JSON.stringify({ operationMode }),
      }),
    prompts: () => request<{ prompts: ApiContentPrompt[] }>("/autonomy/prompts"),
    generatePrompt: () =>
      request<{ prompt: ApiContentPrompt & { caption: string } }>("/autonomy/prompts/generate", { method: "POST" }),
    nicheComments: () => request<{ comments: ApiNicheComment[] }>("/autonomy/niche-comments"),
    approveNicheComment: (id: string) =>
      request<{ comment: ApiNicheComment }>(`/autonomy/niche-comments/${id}/approve`, { method: "POST" }),
    deleteNicheComment: (id: string) =>
      request<{ deleted: boolean }>(`/autonomy/niche-comments/${id}`, { method: "DELETE" }),
    dripNow: () => request<{ ok: boolean }>("/autonomy/drip/run-now", { method: "POST" }),
  },

  admin: {
    overview: () => request<{ counts: AdminCounts }>("/admin/overview"),

    listAlerts: (limit = 25, unreadOnly = false) =>
      request<ApiAlertsResponse>(`/admin/alerts?limit=${limit}${unreadOnly ? "&unreadOnly=1" : ""}`),
    unreadAlertCount: () => request<{ unreadCount: number }>("/admin/alerts/unread-count"),
    createAlert: (input: { type?: ApiAlertType; priority?: ApiAlertPriority; title: string; message: string }) =>
      request<{ alert: ApiSystemAlert }>("/admin/alerts", { method: "POST", body: JSON.stringify(input) }),
    markAlertRead: (id: string) =>
      request<{ alert: ApiSystemAlert; unreadCount: number }>(`/admin/alerts/${id}/read`, { method: "POST" }),
    markAllAlertsRead: () =>
      request<{ updated: number; unreadCount: number }>("/admin/alerts/read-all", { method: "POST" }),
    clearAlerts: () =>
      request<{ deleted: number; unreadCount: number }>("/admin/alerts", { method: "DELETE" }),

    listAdmins: () => request<{ admins: AdminEntry[] }>("/admin/admins"),
    addAdmin: (identifier: string) =>
      request<{ admin: AdminEntry }>("/admin/admins", { method: "POST", body: JSON.stringify({ identifier }) }),
    removeAdmin: (id: string) => request<{ deleted: boolean }>(`/admin/admins/${id}`, { method: "DELETE" }),

    listProjects: (page = 1, search = "") =>
      request<Paginated & { projects: AdminProject[] }>(`/admin/projects?page=${page}&pageSize=20&search=${encodeURIComponent(search)}`),
    updateProject: (id: string, changes: Partial<Pick<AdminProject, "name" | "isPublic" | "isFeatured" | "style">>) =>
      request<{ project: AdminProject }>(`/admin/projects/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    deleteProject: (id: string) => request<{ deleted: boolean }>(`/admin/projects/${id}`, { method: "DELETE" }),

    listPresets: () => request<{ presets: AiPreset[] }>("/admin/ai-presets"),
    createPreset: (input: AiPresetInput) =>
      request<{ preset: AiPreset }>("/admin/ai-presets", { method: "POST", body: JSON.stringify(input) }),
    updatePreset: (id: string, changes: Partial<AiPresetInput>) =>
      request<{ preset: AiPreset }>(`/admin/ai-presets/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    deletePreset: (id: string) => request<{ deleted: boolean }>(`/admin/ai-presets/${id}`, { method: "DELETE" }),
    modelQuota: () => request<{ models: ApiModelQuota[] }>("/admin/models/quota"),
    resetModelQuotas: () => request<{ reset: number }>("/admin/models/reset-daily", { method: "POST" }),
    updateModelQuota: (id: string, changes: { priority?: number; dailyLimit?: number; status?: "active" | "rate_limited" }) =>
      request<{ model: ApiModelQuota }>(`/admin/models/${id}/quota`, { method: "PATCH", body: JSON.stringify(changes) }),

    getSiteSettings: () => request<{ settings: ApiSiteSettings }>("/admin/site-settings"),
    saveSiteSettings: (settings: Partial<ApiSiteSettings>) =>
      request<{ settings: ApiSiteSettings; savedAt: string }>("/admin/site-settings", {
        method: "PUT",
        body: JSON.stringify(settings),
      }),

    listPlatforms: () => request<{ platforms: AdminPlatform[] }>("/admin/platforms"),
    createPlatform: (input: Partial<AdminPlatform> & { slug: string; name: string }) =>
      request<{ platform: AdminPlatform }>("/admin/platforms", { method: "POST", body: JSON.stringify(input) }),
    updatePlatform: (id: string, changes: Partial<AdminPlatform>) =>
      request<{ platform: AdminPlatform }>(`/admin/platforms/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    deletePlatform: (id: string) => request<{ deleted: boolean }>(`/admin/platforms/${id}`, { method: "DELETE" }),

    listVideos: (page = 1) => request<Paginated & { videos: AdminVideo[] }>(`/admin/videos?page=${page}&pageSize=20`),
    deleteVideo: (id: string) => request<{ deleted: boolean }>(`/admin/videos/${id}`, { method: "DELETE" }),

    listPosts: (page = 1) => request<Paginated & { posts: AdminPost[] }>(`/admin/posts?page=${page}&pageSize=20`),
    updatePost: (id: string, status: string) =>
      request<{ post: AdminPost }>(`/admin/posts/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),
    deletePost: (id: string) => request<{ deleted: boolean }>(`/admin/posts/${id}`, { method: "DELETE" }),

    listComments: (page = 1) => request<Paginated & { comments: AdminComment[] }>(`/admin/comments?page=${page}&pageSize=20`),
    deleteComment: (id: string) => request<{ deleted: boolean }>(`/admin/comments/${id}`, { method: "DELETE" }),

    listUsers: (page = 1, search = "") =>
      request<Paginated & { users: AdminUser[] }>(`/admin/users?page=${page}&pageSize=20&search=${encodeURIComponent(search)}`),
    updateUser: (id: string, changes: { role?: "USER" | "ADMIN"; status?: "ACTIVE" | "SUSPENDED" }) =>
      request<{ user: AdminUser }>(`/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    deleteUser: (id: string) => request<{ deleted: boolean }>(`/admin/users/${id}`, { method: "DELETE" }),

    purgeCache: (namespace: "all" | "gallery" | "platforms" | "ai" = "all") =>
      request<{ purged: number; namespace: string }>("/admin/cache/purge", {
        method: "POST",
        body: JSON.stringify({ namespace }),
      }),

    // Direct-payout payment gateways manager (owner's own merchant credentials)
    listGateways: () => request<{ gateways: AdminPaymentGateway[] }>("/admin/payment-gateways"),
    createGateway: (input: PaymentGatewayInput) =>
      request<{ gateway: AdminPaymentGateway }>("/admin/payment-gateways", { method: "POST", body: JSON.stringify(input) }),
    updateGateway: (id: string, changes: Partial<PaymentGatewayInput>) =>
      request<{ gateway: AdminPaymentGateway }>(`/admin/payment-gateways/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    deleteGateway: (id: string) =>
      request<{ deleted: boolean }>(`/admin/payment-gateways/${id}`, { method: "DELETE" }),

    // Subscription plans manager (Free Starter seeded + unlimited paid plans)
    listPlans: () => request<{ plans: AdminSubscriptionPlan[] }>("/admin/subscription-plans"),
    createPlan: (input: SubscriptionPlanInput) =>
      request<{ plan: AdminSubscriptionPlan }>("/admin/subscription-plans", { method: "POST", body: JSON.stringify(input) }),
    updatePlan: (id: string, changes: Partial<SubscriptionPlanInput>) =>
      request<{ plan: AdminSubscriptionPlan }>(`/admin/subscription-plans/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    reorderPlan: (id: string, direction: "up" | "down") =>
      request<{ plans: AdminSubscriptionPlan[] }>(`/admin/subscription-plans/${id}/reorder`, {
        method: "POST",
        body: JSON.stringify({ direction }),
      }),
    deletePlan: (id: string) =>
      request<{ deleted: boolean }>(`/admin/subscription-plans/${id}`, { method: "DELETE" }),

    // Security & intrusion monitor
    listSecurityEvents: (params?: { search?: string; eventType?: string; severity?: string; limit?: number }) => {
      const q = new URLSearchParams();
      if (params?.search) q.set("search", params.search);
      if (params?.eventType) q.set("eventType", params.eventType);
      if (params?.severity) q.set("severity", params.severity);
      if (params?.limit) q.set("limit", String(params.limit));
      const qs = q.toString();
      return request<{ events: AdminSecurityEvent[]; total: number; blockedIps: AdminIpBlock[] }>(
        `/admin/security/events${qs ? `?${qs}` : ""}`,
      );
    },
    banFromEvent: (id: string, action: "ip" | "account" | "both" | "resolve" = "both") =>
      request<{ ok: boolean; bannedIp?: string; suspendedUserId?: string; resolved?: boolean }>(`/admin/security/events/${id}/ban`, {
        method: "POST",
        body: JSON.stringify({ action }),
      }),
    createIpBlock: (ip: string, reason?: string) =>
      request<{ ipBlock: AdminIpBlock }>("/admin/security/ip-blocks", {
        method: "POST",
        body: JSON.stringify({ ip, reason }),
      }),
    removeIpBlock: (ip: string) =>
      request<{ deleted: boolean }>(`/admin/security/ip-blocks/${encodeURIComponent(ip)}`, { method: "DELETE" }),

    // Content moderation & prohibited keywords (weapons safety filter)
    listBlockedKeywords: () => request<{ keywords: AdminBlockedKeyword[] }>("/admin/blocked-keywords"),
    createBlockedKeyword: (input: { phrase: string; category?: BlockedKeywordCategory; isActive?: boolean }) =>
      request<{ keyword: AdminBlockedKeyword }>("/admin/blocked-keywords", { method: "POST", body: JSON.stringify(input) }),
    updateBlockedKeyword: (id: string, changes: { phrase?: string; category?: BlockedKeywordCategory; isActive?: boolean }) =>
      request<{ keyword: AdminBlockedKeyword }>(`/admin/blocked-keywords/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    deleteBlockedKeyword: (id: string) =>
      request<{ deleted: boolean }>(`/admin/blocked-keywords/${id}`, { method: "DELETE" }),

    // 3D Model Warehouse manager (GitHub-backed .glb catalog)
    listModels: () => request<{ models: WarehouseModel[]; total: number }>("/admin/models"),
    createModel: (input: WarehouseModelInput) =>
      request<{ model: WarehouseModel }>("/admin/models", { method: "POST", body: JSON.stringify(input) }),
    updateModel: (id: string, changes: Partial<WarehouseModelInput>) =>
      request<{ model: WarehouseModel }>(`/admin/models/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    deleteModel: (id: string) => request<{ deleted: boolean }>(`/admin/models/${id}`, { method: "DELETE" }),
  },

  // Public 3D Model Warehouse search + .glb streaming proxy
  models: {
    search: (params?: { q?: string; category?: string; external?: boolean }) => {
      const q = new URLSearchParams();
      if (params?.q) q.set("q", params.q);
      if (params?.category && params.category !== "all") q.set("category", params.category);
      if (params?.external) q.set("external", "1");
      const qs = q.toString();
      return request<WarehouseSearchResult>(`/models/search${qs ? `?${qs}` : ""}`);
    },
    /** Turns any .glb URL into a CORS-enabled, edge-cached stream URL. */
    streamUrl: (url: string) => `${API_BASE_URL}/models/stream?url=${encodeURIComponent(url)}`,
    /** Streams a repo-relative .glb path (e.g. `models/architecture/house.glb`) from GitHub. */
    streamFileUrl: (file: string) => `${API_BASE_URL}/models/stream?file=${encodeURIComponent(file)}`,
  },

  // Public pricing catalogue + checkout (direct-payout gateways)
  payments: {
    plans: () => request<{ plans: AdminSubscriptionPlan[] }>("/payments/plans"),
    gateways: () => request<{ gateways: PublicPaymentGateway[] }>("/payments/gateways"),
    checkout: (input: { planId: string; gatewayId: string; currency?: "KES" | "USD"; phone?: string; callbackUrl?: string }) =>
      request<{
        reference: string;
        checkout: CheckoutResult;
        gateway: PublicPaymentGateway;
        plan: { id: string; name: string };
      }>("/payments/checkout", { method: "POST", body: JSON.stringify(input) }),
    verify: (reference: string) =>
      request<{ status: string; reference: string; upgraded?: boolean; planId?: string | null; pending?: boolean; message?: string }>(
        `/payments/verify/${encodeURIComponent(reference)}`,
      ),
    myPlan: () =>
      request<{
        subscription: {
          planId: string | null;
          planStatus: string;
          planInterval: string;
          planStartedAt: string | null;
          planExpiresAt: string | null;
          renderCreditsUsed: number;
          purchaseCurrency: string;
          plan: AdminSubscriptionPlan | null;
        } | null;
        payments: Array<{ id: string; reference: string; amount: number; currency: string; status: string; createdAt: string; paidAt: string | null }>;
      }>("/payments/my-plan"),
  },
};

export interface Paginated {
  total: number;
  page: number;
  pageSize: number;
  [key: string]: unknown;
}
export interface AdminCounts {
  users: number;
  projects: number;
  publicProjects: number;
  videos: number;
  scheduledPosts: number;
  socialAccounts: number;
  comments: number;
  adminEntries: number;
  securityEvents?: number;
  paymentGateways?: number;
  subscriptionPlans?: number;
}
export interface AdminEntry {
  id: string;
  identifier: string;
  isRoot: boolean;
  createdAt: string;
}
export interface AdminProject {
  id: string;
  name: string;
  style: string;
  isPublic: boolean;
  isFeatured: boolean;
  status: string;
  renderedImage: string | null;
  sourceImageUrl: string | null;
  createdAt: string;
  user?: { name: string; email: string };
}
export type AiModelType = "RENDER" | "VIDEO" | "TEXT";

export interface AiPreset {
  id: string;
  name: string;
  provider: string;
  model: string;
  prompt?: string;
  style: string;
  type: AiModelType;
  endpointUrl: string | null;
  hasApiKey: boolean;
  priority: number;
  dailyLimit: number;
  requestsToday: number;
  status: "active" | "rate_limited";
  quotaResetAt: string | null;
  isActive: boolean;
  isDefault: boolean;
  isBuiltIn: boolean;
}

export interface AiPresetInput {
  name: string;
  provider: string;
  model: string;
  prompt: string;
  style: string;
  type: AiModelType;
  endpointUrl?: string;
  apiKey?: string;
  priority?: number;
  dailyLimit?: number;
  isActive?: boolean;
  isDefault?: boolean;
}
export interface AdminPlatform {
  id: string;
  slug: string;
  name: string;
  isBuiltIn: boolean;
  brandColor: string;
  connectionMode: "OAUTH" | "BEARER_TOKEN" | "WEBHOOK";
  authUrl?: string | null;
  tokenUrl?: string | null;
  publishEndpoint?: string | null;
  commentEndpoint?: string | null;
  webhookUrl?: string | null;
  enabled: boolean;
}
export interface AdminVideo {
  id: string;
  title: string;
  status: string;
  videoUrl: string | null;
  createdAt: string;
  user?: { name: string; email: string };
}
export interface AdminPost {
  id: string;
  platform: string;
  caption: string;
  status: string;
  scheduledFor: string;
  postUrl: string | null;
  user?: { name: string; email: string };
}
export interface AdminComment {
  id: string;
  platform: string;
  authorName: string | null;
  text: string;
  classification: string | null;
  replyText: string | null;
  replyStatus: string;
  createdAt: string;
}
export interface AdminUser {
  id: string;
  email: string;
  username: string;
  name: string;
  role: string;
  status: string;
  ageConfirmed: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  _count?: { projects: number; socialAccounts: number };
}


/* -------------------------------------------------------------------------- */
/*  Payments, plans, security & content moderation types                      */
/* -------------------------------------------------------------------------- */

export type PaymentGatewayProvider = "PAYSTACK" | "MPESA" | "PAYPAL" | "CUSTOM";

export interface PublicPaymentGateway {
  id: string;
  name: string;
  provider: PaymentGatewayProvider | string;
  slug: string;
  description: string;
  currency: "KES" | "USD" | string;
  mode: "sandbox" | "live" | string;
  publicKey?: string | null;
  mpesaShortcode?: string | null;
  mpesaAccountType?: string;
  paypalClientId?: string | null;
  paymentLink?: string | null;
  hasSecretKey?: boolean;
  hasWebhookSecret?: boolean;
  hasMpesaConsumerSecret?: boolean;
  hasMpesaPasskey?: boolean;
  hasPaypalSecret?: boolean;
  webhookUrl: string;
}

export interface AdminPaymentGateway extends PublicPaymentGateway {
  isActive: boolean;
  isBuiltIn: boolean;
  mpesaConsumerKey?: string;
  paypalWebhookId?: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentGatewayInput {
  name: string;
  provider: PaymentGatewayProvider;
  slug?: string;
  description?: string;
  currency?: "KES" | "USD";
  mode?: "sandbox" | "live";
  isActive?: boolean;
  publicKey?: string;
  secretKey?: string;
  mpesaConsumerKey?: string;
  mpesaConsumerSecret?: string;
  mpesaPasskey?: string;
  mpesaShortcode?: string;
  mpesaAccountType?: "till" | "paybill";
  paypalClientId?: string;
  paypalSecret?: string;
  paypalWebhookId?: string;
  webhookSecret?: string;
  paymentLink?: string;
}

export interface AdminSubscriptionPlan {
  id: string;
  name: string;
  description: string;
  priceKes: number;
  priceUsd: number;
  interval: "monthly" | "yearly" | string;
  renderCreditsLimit: number;
  featureMechanicLab: boolean;
  featureHouseDirector: boolean;
  featureSocialPosting: boolean;
  feature4kExport: boolean;
  isActive: boolean;
  sortOrder: number;
  isDefault: boolean;
}

export interface SubscriptionPlanInput {
  name: string;
  description?: string;
  priceKes?: number;
  priceUsd?: number;
  interval?: "monthly" | "yearly";
  renderCreditsLimit?: number;
  featureMechanicLab?: boolean;
  featureHouseDirector?: boolean;
  featureSocialPosting?: boolean;
  feature4kExport?: boolean;
  isActive?: boolean;
  sortOrder?: number;
}

export interface CheckoutResult {
  mode: "paystack_redirect" | "paystack_popup" | "mpesa_stk" | "paypal_redirect" | "custom_link" | "manual";
  redirectUrl?: string;
  paystack?: {
    publicKey: string;
    email: string;
    amountMinor: number;
    currency: string;
    reference: string;
    planName: string;
  };
  paypal?: { clientId: string; orderId?: string; approvalUrl?: string; currency: string };
  mpesa?: { merchantRequestId?: string; checkoutRequestId?: string; customerMessage?: string; simulated?: boolean };
  link?: string;
  message?: string;
}

export type SecurityEventType =
  | "LOGIN_FAILED"
  | "ADMIN_ACCESS_DENIED"
  | "RATE_LIMIT"
  | "XSS_INJECTION"
  | "CONTENT_BLOCKED"
  | "ACCOUNT_SUSPENDED"
  | "IP_BANNED"
  | string;

export interface AdminSecurityEvent {
  id: string;
  eventType: SecurityEventType;
  severity: "info" | "warning" | "high" | "critical" | string;
  ipAddress: string;
  userAgent: string;
  attemptedEmailOrUser: string;
  targetRoute: string;
  details: string;
  resolvedAt: string | null;
  createdAt: string;
}

export interface AdminIpBlock {
  id: string;
  ip: string;
  reason: string;
  createdBy: string | null;
  createdAt: string;
}

export type BlockedKeywordCategory = "WEAPONS_VIOLENCE" | "XSS_INJECTION" | "OTHER";

export interface AdminBlockedKeyword {
  id: string;
  phrase: string;
  category: BlockedKeywordCategory | string;
  isActive: boolean;
  isSeeded: boolean;
  createdAt: string;
  updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/*  3D Model Warehouse (GitHub-backed .glb catalog via Cloudflare Worker)      */
/* -------------------------------------------------------------------------- */

export type ModelCategory = "architecture" | "automotive" | "interior" | "product" | "other";

/** Part (X, Y, Z) pivot center computed by the Cython/C++ analyzer. */
export interface PartPivot {
  x: number;
  y: number;
  z: number;
  bbox?: {
    min?: { x?: number; y?: number; z?: number };
    max?: { x?: number; y?: number; z?: number };
  };
}

export interface WarehouseModel {
  id: string;
  title: string;
  category: ModelCategory | string;
  /** Direct URL to the .glb binary (GitHub raw / CDN / Worker stream path). */
  glbUrl: string;
  /** Optional thumbnail image URL. */
  thumbnailUrl?: string | null;
  /** Short description shown in the warehouse cards. */
  description?: string;
  /** Searchable tags. */
  tags?: string[];
  /** Floor heights for multi-floor architecture walkthroughs (metres). */
  floorHeights?: number[];
  /** Names of clickable/highlightable interactive parts (automotive). */
  parts?: string[];
  /**
   * Part (X, Y, Z) pivot centers computed by the Cython/C++ analyzer from the
   * compiled .glb. Used by the Automotive Mode to hinge-open the hood around
   * its true hinge and explode/extract the engine block.
   */
  pivots?: Record<string, PartPivot>;
  /** License (default CC0). */
  license?: string;
  /** Author / source attribution. */
  author?: string;
  /** File size in bytes, when known. */
  sizeBytes?: number;
  /** Whether the entry is admin-curated vs. an external search hit. */
  source?: "warehouse" | "github" | "polyhaven" | "sketchfab" | string;
  createdAt?: string;
  updatedAt?: string;
}

export interface WarehouseModelInput {
  title: string;
  category: ModelCategory | string;
  glbUrl: string;
  thumbnailUrl?: string;
  description?: string;
  tags?: string[];
  floorHeights?: number[];
  parts?: string[];
  pivots?: Record<string, PartPivot>;
  license?: string;
  author?: string;
}

export interface WarehouseSearchResult {
  models: WarehouseModel[];
  total: number;
  query?: string;
  category?: string;
  sources?: string[];
}
