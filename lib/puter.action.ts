import { puter } from "@heyputer/puter.js";
import type { Puter } from "@heyputer/puter.js";

import type { AdminConfig, DesignItem } from "../type";
import {
  ADMIN_CLAIM_KV_KEY,
  ADMIN_CONFIG_KV_KEY,
  ADMIN_LIST_KV_KEY,
  ADMIN_USERNAMES,
  DEFAULT_AI_MODEL,
  DEFAULT_RENDER_PROMPT,
  MAX_FILE_SIZE_MB,
  SUPER_ADMIN_EMAIL,
  SUPER_ADMIN_USERNAME,
} from "./constants";

// Each project is stored under its own key (mirroring the worker's layout)
// so saving a project never rewrites the whole catalog, and large images are
// not rejected by the per-value KV size limit.
const DESIGNS_PREFIX = "roomify_project_";
// Legacy single-array catalog written by earlier builds; still read and
// migrated on the next write.
const LEGACY_DESIGNS_KV_KEY = "roomify_designs";
const HOSTING_CONFIG_KV_KEY = "roomify_hosting_config";

export const DEFAULT_ADMIN_CONFIG: AdminConfig = {
  aiModel: DEFAULT_AI_MODEL,
  renderPrompt: DEFAULT_RENDER_PROMPT,
  maxFileSizeMB: MAX_FILE_SIZE_MB,
  allowUploads: true,
  maintenanceMode: false,
};

function getPuter(): Puter | null {
  if (typeof window === "undefined") return null;
  return puter;
}

/**
 * Passive, non-interactive session check.
 *
 * Calling ANY `puter.*` method (even `auth.getUser()` / `kv.get`) while the
 * visitor is signed out makes Puter.js open its "This website uses Puter..."
 * modal. `puter.auth.isSignedIn()` is the ONLY passive check — read it from
 * the global SDK with a safe try/catch so it never throws or opens a modal.
 */
export function isPuterSignedIn(): boolean {
  try {
    const sdk = (window as unknown as { puter?: { auth?: { isSignedIn?: () => boolean } } }).puter;
    if (!sdk?.auth?.isSignedIn) return false;
    return Boolean(sdk.auth.isSignedIn());
  } catch {
    return false;
  }
}

/** Returns the SDK only when Puter reports a live session (never triggers a popup). */
function getSignedInPuter(): Puter | null {
  if (!isPuterSignedIn()) return null;
  return getPuter();
}

async function kvGet<T>(key: string, timeoutMs = 8000): Promise<T | null> {
  const sdk = getSignedInPuter();
  if (!sdk) return null;

  let timeoutId: number | null = null;
  try {
    const value = await Promise.race([
      sdk.kv.get<T | null>(key),
      new Promise<null>((resolve) => {
        timeoutId = window.setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    return value ?? null;
  } catch {
    return null;
  } finally {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
  }
}

async function kvSet(key: string, value: unknown): Promise<boolean> {
  const sdk = getSignedInPuter();
  if (!sdk) return false;
  try {
    const saved = await sdk.kv.set(key, value);
    return saved !== false;
  } catch {
    return false;
  }
}

export async function signIn(): Promise<boolean> {
  const sdk = getPuter();
  if (!sdk) return false;
  try {
    const result = await sdk.auth.signIn();
    return Boolean(result?.success || sdk.auth.isSignedIn());
  } catch {
    return false;
  }
}

export async function signOut(): Promise<boolean> {
  // Only call the SDK when a session exists — never open a Puter modal.
  const sdk = getSignedInPuter();
  if (!sdk) return true;
  try {
    sdk.auth.signOut();
    return true;
  } catch {
    return false;
  }
}

export interface CurrentUser {
  username: string;
  uuid: string;
  email: string | null;
  isAdmin: boolean;
}

/**
 * Resolves the signed-in Puter user directly from `puter.auth.getUser()`.
 * Only runs when Puter reports an existing session (see `getSignedInPuter`),
 * so it never opens the Puter modal for signed-out visitors.
 */
export async function getCurrentUser(timeoutMs = 6000): Promise<CurrentUser | null> {
  // Passive gate first: never call `puter.auth.getUser()` when signed out,
  // otherwise Puter.js opens its sign-in modal on page load.
  const sdk = getSignedInPuter();
  if (!sdk) return null;

  let timeoutId: number | null = null;
  try {
    const user = await Promise.race([
      sdk.auth.getUser(),
      new Promise<null>((resolve) => {
        timeoutId = window.setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    if (!user || typeof user.username !== "string" || typeof user.uuid !== "string") {
      return null;
    }

    const rawEmail = (user as Record<string, unknown>).email;
    const email = typeof rawEmail === "string" && rawEmail.trim().length > 0 ? rawEmail : null;
    const isAdmin = await isUserAdmin({
      email: email ?? undefined,
      username: user.username,
      uuid: user.uuid,
    });

    return { username: user.username, uuid: user.uuid, email, isAdmin };
  } catch {
    return null;
  } finally {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
  }
}

function normalizeIdentity(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

export async function resolveIsAdmin(
  username: string | null | undefined,
  userId?: string | null,
): Promise<boolean> {
  return isUserAdmin({ username: username ?? undefined, uuid: userId ?? undefined });
}

export async function getAdminClaimOwner(): Promise<string | null> {
  const claimed = await kvGet<string | null>(ADMIN_CLAIM_KV_KEY);
  return typeof claimed === "string" && claimed.length > 0 ? claimed : null;
}

export async function claimAdminAccess(): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user) return false;
  if (user.isAdmin) return true;

  const existingClaim = normalizeIdentity(await kvGet<string | null>(ADMIN_CLAIM_KV_KEY));
  if (existingClaim !== null) {
    return existingClaim === normalizeIdentity(user.username);
  }
  await kvSet(ADMIN_CLAIM_KV_KEY, normalizeIdentity(user.username) ?? user.username);
  return true;
}

export type AdminConfigPatch = Partial<AdminConfig>;

function sanitizeNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function normalizeAdminConfig(raw: unknown): AdminConfig {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    aiModel:
      typeof source.aiModel === "string" && source.aiModel.trim().length > 0
        ? source.aiModel.trim()
        : DEFAULT_ADMIN_CONFIG.aiModel,
    renderPrompt:
      typeof source.renderPrompt === "string" && source.renderPrompt.trim().length > 0
        ? source.renderPrompt
        : DEFAULT_ADMIN_CONFIG.renderPrompt,
    maxFileSizeMB: sanitizeNumber(source.maxFileSizeMB, DEFAULT_ADMIN_CONFIG.maxFileSizeMB),
    allowUploads:
      typeof source.allowUploads === "boolean"
        ? source.allowUploads
        : DEFAULT_ADMIN_CONFIG.allowUploads,
    maintenanceMode:
      typeof source.maintenanceMode === "boolean"
        ? source.maintenanceMode
        : DEFAULT_ADMIN_CONFIG.maintenanceMode,
  };
}

export async function getAdminConfig(): Promise<AdminConfig> {
  const stored = await kvGet<unknown>(ADMIN_CONFIG_KV_KEY);
  return normalizeAdminConfig(stored);
}

export async function saveAdminConfig(config: Partial<AdminConfig>): Promise<AdminConfig> {
  const current = await getAdminConfig();
  const merged = normalizeAdminConfig({ ...current, ...config });
  await kvSet(ADMIN_CONFIG_KV_KEY, merged);
  return merged;
}

export async function getAdminEmails(): Promise<string[]> {
  const sdk = getPuter();
  if (!sdk) {
    return [SUPER_ADMIN_EMAIL.toLowerCase()];
  }

  // Read the KV list directly (no `isSignedIn()` gate): that flag can be
  // stale right after sign-in, and a failed read simply falls back to the
  // super-admin-only list below.
  let raw: unknown = null;
  try {
    raw = await kvGet<unknown>(ADMIN_LIST_KV_KEY, 4000);
  } catch {
    raw = null;
  }

  let emails: string[] = [];
  if (typeof raw === "string" && raw.trim().length > 0) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        emails = parsed.filter((item): item is string => typeof item === "string");
      }
    } catch {
      emails = [];
    }
  } else if (Array.isArray(raw)) {
    emails = raw.filter((item): item is string => typeof item === "string");
  }

  const normalized = emails
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 0)
    .filter((e, idx, arr) => arr.indexOf(e) === idx);

  if (!normalized.includes(SUPER_ADMIN_EMAIL.toLowerCase())) {
    normalized.unshift(SUPER_ADMIN_EMAIL.toLowerCase());
  }
  return normalized;
}

export async function saveAdminEmails(emails: string[]): Promise<void> {
  const cleaned = emails
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 0)
    .filter((e, idx, arr) => arr.indexOf(e) === idx);

  if (!cleaned.includes(SUPER_ADMIN_EMAIL.toLowerCase())) {
    cleaned.unshift(SUPER_ADMIN_EMAIL.toLowerCase());
  }
  await kvSet(ADMIN_LIST_KV_KEY, JSON.stringify(cleaned));
}

export async function isUserAdmin(user: {
  email?: string;
  username?: string;
  uuid?: string;
}): Promise<boolean> {
  const candidates = [user?.email, user?.username, user?.uuid]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  if (candidates.length === 0) return false;

  if (
    candidates.includes(SUPER_ADMIN_EMAIL.toLowerCase()) ||
    candidates.includes(SUPER_ADMIN_USERNAME.toLowerCase()) ||
    candidates.some((c) => ADMIN_USERNAMES.includes(c))
  ) {
    return true;
  }

  const adminList = await getAdminEmails();
  if (candidates.some((c) => adminList.includes(c))) {
    return true;
  }

  const claimed = normalizeIdentity(await kvGet<string | null>(ADMIN_CLAIM_KV_KEY));
  return claimed !== null && candidates.includes(claimed);
}

async function kvDel(key: string): Promise<boolean> {
  const sdk = getSignedInPuter();
  if (!sdk) return false;
  try {
    const result = await sdk.kv.del(key);
    return result !== false;
  } catch {
    return false;
  }
}

function designKey(id: string): string {
  return `${DESIGNS_PREFIX}${id}`;
}

function normalizeDesign(raw: unknown): DesignItem | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  if (typeof source.id !== "string" || typeof source.name !== "string") return null;
  if (typeof source.sourceImage !== "string") return null;

  return {
    id: source.id,
    name: source.name,
    sourceImage: source.sourceImage,
    renderedImage: typeof source.renderedImage === "string" ? source.renderedImage : undefined,
    timestamp:
      typeof source.timestamp === "number" && Number.isFinite(source.timestamp)
        ? source.timestamp
        : Date.now(),
    ownerId: typeof source.ownerId === "string" ? source.ownerId : undefined,
    username: typeof source.username === "string" ? source.username : undefined,
    isPublic: source.isPublic === true,
    isFeatured: source.isFeatured === true,
  };
}

export async function getDesigns(): Promise<DesignItem[]> {
  const seen = new Map<string, DesignItem>();
  const add = (design: DesignItem | null) => {
    if (design && !seen.has(design.id)) seen.set(design.id, design);
  };

  // Preferred path: list every per-project key in one call.
  const sdk = getSignedInPuter();
  if (sdk) {
    try {
      const pairs = await sdk.kv.list(DESIGNS_PREFIX, true);
      if (Array.isArray(pairs)) {
        for (const pair of pairs) add(normalizeDesign(pair?.value));
      }
    } catch {
      // Listing is unavailable: fall back to the legacy catalog below.
    }
  }

  // Legacy catalog (array of designs under a single key) for older data.
  const legacy = await kvGet<unknown>(LEGACY_DESIGNS_KV_KEY);
  if (Array.isArray(legacy)) {
    for (const item of legacy) add(normalizeDesign(item));
  }

  return Array.from(seen.values()).sort((a, b) => b.timestamp - a.timestamp);
}

export async function getDesign(id: string): Promise<DesignItem | null> {
  const direct = normalizeDesign(await kvGet<unknown>(designKey(id)));
  if (direct) return direct;
  const legacy = await kvGet<unknown>(LEGACY_DESIGNS_KV_KEY);
  if (Array.isArray(legacy)) {
    for (const item of legacy) {
      const design = normalizeDesign(item);
      if (design?.id === id) return design;
    }
  }
  return null;
}

export async function saveDesign(design: DesignItem): Promise<DesignItem> {
  await kvSet(designKey(design.id), design);
  return design;
}

export async function deleteDesign(id: string): Promise<DesignItem[]> {
  await kvDel(designKey(id));

  // Also prune the id from the legacy catalog if it is still around.
  const legacy = await kvGet<unknown>(LEGACY_DESIGNS_KV_KEY);
  if (Array.isArray(legacy) && legacy.some((item) => normalizeDesign(item)?.id === id)) {
    const next = legacy.filter((item) => normalizeDesign(item)?.id !== id);
    await kvSet(LEGACY_DESIGNS_KV_KEY, next);
  }

  return getDesigns();
}

export async function getHostingConfig<T = unknown>(): Promise<T | null> {
  return kvGet<T>(HOSTING_CONFIG_KV_KEY);
}

export async function saveHostingConfig<T = unknown>(config: T): Promise<boolean> {
  return kvSet(HOSTING_CONFIG_KV_KEY, config);
}

const WORKER_URL = String(import.meta.env.VITE_PUTER_WORKER_URL ?? "")
  .trim()
  .replace(/\/+$/, "");

export function isWorkerConfigured(): boolean {
  return WORKER_URL.length > 0;
}
interface WorkerRequestOptions {
  method: "GET" | "POST" | "DELETE";
  path: string;
  query?: Record<string, string | undefined>;
  body?: unknown;
}

async function callWorker<T>(options: WorkerRequestOptions): Promise<T | null> {
  const sdk = getPuter();
  if (!sdk || !WORKER_URL) return null;

  const url = new URL(`${WORKER_URL}${options.path}`);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (typeof value === "string" && value.length > 0) {
      url.searchParams.set(key, value);
    }
  }

  try {
    const init: RequestInit = { method: options.method };
    if (options.body !== undefined) {
      init.headers = { "Content-Type": "application/json" };
      init.body = JSON.stringify(options.body);
    }

    const response = (await sdk.workers.exec(
      url.toString(),
      init as unknown as Parameters<typeof sdk.workers.exec>[1],
    )) as Response;
    if (!response || typeof response.ok !== "boolean" || !response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export async function createProject(
  project: DesignItem,
): Promise<Pick<DesignItem, "id"> & { saved: boolean }> {
  const saved = await callWorker<{ saved?: boolean; id?: string }>({
    method: "POST",
    path: "/api/projects/save",
    body: { project },
  });
  if (saved && saved.id) {
    return { id: saved.id, saved: saved.saved !== false };
  }

  await saveDesign(project);
  return { id: project.id, saved: true };
}

export async function getProjects(options?: {
  ownerId?: string;
  publicOnly?: boolean;
}): Promise<DesignItem[]> {
  const result = await callWorker<{ projects?: unknown[] }>({
    method: "GET",
    path: "/api/projects/list",
    query: {
      ownerId: options?.ownerId,
      publicOnly: options?.publicOnly ? "true" : undefined,
    },
  });

  if (result && Array.isArray(result.projects)) {
    return result.projects
      .map(normalizeDesign)
      .filter((item): item is DesignItem => item !== null)
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  const designs = await getDesigns();
  return designs
    .filter((design) => (options?.ownerId ? design.ownerId === options.ownerId : true))
    .filter((design) => (options?.publicOnly ? design.isPublic : true));
}

export async function getProjectById(id: string): Promise<DesignItem | null> {
  const result = await callWorker<{ project?: unknown }>({
    method: "GET",
    path: "/api/projects/get",
    query: { id },
  });
  if (result && result.project) {
    return normalizeDesign(result.project);
  }
  return getDesign(id);
}

export async function deleteProject(id: string): Promise<boolean> {
  const result = await callWorker<{ deleted?: boolean }>({
    method: "DELETE",
    path: "/api/projects/delete",
    query: { id },
    body: { id },
  });
  if (result && result.deleted) return true;

  await deleteDesign(id);
  return true;
}

export async function updateProjectVisibility(
  id: string,
  changes: { isPublic?: boolean; isFeatured?: boolean },
): Promise<DesignItem | null> {
  const result = await callWorker<{ project?: unknown }>({
    method: "POST",
    path: "/api/projects/toggle-visibility",
    body: { id, ...changes },
  });
  if (result && result.project) {
    return normalizeDesign(result.project);
  }

  const existing = await getDesign(id);
  if (!existing) return null;

  const isPublic =
    typeof changes.isPublic === "boolean" ? changes.isPublic : !existing.isPublic;
  const isFeatured =
    typeof changes.isFeatured === "boolean" ? changes.isFeatured : existing.isFeatured === true;

  const updated: DesignItem = {
    ...existing,
    isPublic,
    isFeatured: isPublic ? isFeatured : false,
  };

  await saveDesign(updated);
  return updated;
}

