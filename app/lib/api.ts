/**
 * Roomify Studio 2.0 — typed client for the Roomify API (`server/`).
 * All requests send credentials so the httpOnly session cookie travels along.
 */

export const API_BASE_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ?? "/api";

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
const CACHE_PREFIX_KEY = "roomify_api_cache_v1:";

const OFFLINE_DEFAULTS: Array<{ pattern: RegExp; fallback: () => unknown }> = [
  { pattern: /^\/auth\/me$/, fallback: () => ({ user: null }) },
  { pattern: /^\/public\/settings$/, fallback: () => undefined },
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
    throw new ApiError(0, "The Roomify server is unreachable", true);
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
      (unavailable ? "The Roomify server is temporarily unavailable" : `Request failed with status ${response.status}`);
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
    me: () => request<{ user: ApiUser | null }>("/auth/me"),
    login: (email: string, password: string) =>
      request<{ user: ApiUser }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      }),
    register: (
      email: string,
      password: string,
      name?: string,
      extra?: { username?: string; agreeToTerms?: boolean; ageConfirmed?: boolean },
    ) =>
      request<{ user: ApiUser }>("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          email,
          password,
          name,
          agreeToTerms: extra?.agreeToTerms ?? true,
          ageConfirmed: extra?.ageConfirmed ?? true,
          username: extra?.username,
        }),
      }),
    logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }),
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

  /** Public, unauthenticated reads — work for signed-out visitors (no Puter). */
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
