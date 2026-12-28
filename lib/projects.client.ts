/**
 * Panda Draft — client-side project & admin-config store.
 *
 * Replaces the old Puter KV store with a zero-dependency localStorage store.
 * The cloud API (`server/`) remains the source of truth whenever it is online;
 * this store is the resilient offline fallback so the studio keeps working
 * with Postgres/API offline — no third-party popups, ever.
 */

import type { AdminConfig, DesignItem } from "../type";
import {
  DEFAULT_AI_MODEL,
  DEFAULT_RENDER_PROMPT,
  MAX_FILE_SIZE_MB,
} from "./constants";

const DESIGNS_PREFIX = "panda_draft_project_";
const ADMIN_CONFIG_KEY = "panda_draft_admin_config";

export const DEFAULT_ADMIN_CONFIG: AdminConfig = {
  aiModel: DEFAULT_AI_MODEL,
  renderPrompt: DEFAULT_RENDER_PROMPT,
  maxFileSizeMB: MAX_FILE_SIZE_MB,
  allowUploads: true,
  maintenanceMode: false,
};

function safeParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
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

/* -------------------------------------------------------------------------- */
/*  Offline project catalog                                                   */
/* -------------------------------------------------------------------------- */

export function getLocalDesigns(): DesignItem[] {
  if (typeof window === "undefined") return [];
  const out: DesignItem[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(DESIGNS_PREFIX)) continue;
      const design = normalizeDesign(safeParse<unknown>(window.localStorage.getItem(key)));
      if (design) out.push(design);
    }
  } catch {
    // localStorage unavailable — return empty catalog.
  }
  return out.sort((a, b) => b.timestamp - a.timestamp);
}

export function getLocalDesign(id: string): DesignItem | null {
  if (typeof window === "undefined") return null;
  try {
    return normalizeDesign(safeParse<unknown>(window.localStorage.getItem(`${DESIGNS_PREFIX}${id}`)));
  } catch {
    return null;
  }
}

export function saveLocalDesign(design: DesignItem): DesignItem {
  if (typeof window === "undefined") return design;
  try {
    window.localStorage.setItem(`${DESIGNS_PREFIX}${design.id}`, JSON.stringify(design));
  } catch {
    // Quota exceeded — caller keeps in-memory state.
  }
  return design;
}

export function deleteLocalDesign(id: string): DesignItem[] {
  if (typeof window === "undefined") return [];
  try {
    window.localStorage.removeItem(`${DESIGNS_PREFIX}${id}`);
  } catch {
    // ignore
  }
  return getLocalDesigns();
}

export function updateLocalProjectVisibility(
  id: string,
  changes: { isPublic?: boolean; isFeatured?: boolean },
): DesignItem | null {
  const existing = getLocalDesign(id);
  if (!existing) return null;
  const isPublic = typeof changes.isPublic === "boolean" ? changes.isPublic : !existing.isPublic;
  const isFeatured = typeof changes.isFeatured === "boolean" ? changes.isFeatured : existing.isFeatured === true;
  const updated: DesignItem = { ...existing, isPublic, isFeatured: isPublic ? isFeatured : false };
  saveLocalDesign(updated);
  return updated;
}

/* -------------------------------------------------------------------------- */
/*  Admin config (offline)                                                    */
/* -------------------------------------------------------------------------- */

function normalizeAdminConfig(raw: unknown): AdminConfig {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const size = typeof source.maxFileSizeMB === "number" && source.maxFileSizeMB > 0
    ? source.maxFileSizeMB
    : DEFAULT_ADMIN_CONFIG.maxFileSizeMB;
  return {
    aiModel: typeof source.aiModel === "string" && source.aiModel.trim().length > 0 ? source.aiModel.trim() : DEFAULT_ADMIN_CONFIG.aiModel,
    renderPrompt: typeof source.renderPrompt === "string" && source.renderPrompt.trim().length > 0 ? source.renderPrompt : DEFAULT_ADMIN_CONFIG.renderPrompt,
    maxFileSizeMB: size,
    allowUploads: typeof source.allowUploads === "boolean" ? source.allowUploads : DEFAULT_ADMIN_CONFIG.allowUploads,
    maintenanceMode: typeof source.maintenanceMode === "boolean" ? source.maintenanceMode : DEFAULT_ADMIN_CONFIG.maintenanceMode,
  };
}

export function getLocalAdminConfig(): AdminConfig {
  if (typeof window === "undefined") return DEFAULT_ADMIN_CONFIG;
  try {
    return normalizeAdminConfig(safeParse<unknown>(window.localStorage.getItem(ADMIN_CONFIG_KEY)));
  } catch {
    return DEFAULT_ADMIN_CONFIG;
  }
}

export function saveLocalAdminConfig(config: Partial<AdminConfig>): AdminConfig {
  const merged = normalizeAdminConfig({ ...getLocalAdminConfig(), ...config });
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(ADMIN_CONFIG_KEY, JSON.stringify(merged));
    } catch {
      // ignore
    }
  }
  return merged;
}

/* -------------------------------------------------------------------------- */
/*  Image persistence helper (data URL → Blob URL fallback)                   */
/* -------------------------------------------------------------------------- */

/**
 * Converts a remote URL or raw path into a Base64 data URL.
 * Used by the offline render pipeline so images are self-contained.
 */
export async function fetchImageAsDataUrl(source: string): Promise<string> {
  if (source.startsWith("data:")) return source;
  const response = await fetch(source);
  if (!response.ok) throw new Error(`Unable to load image (${response.status})`);
  const blob = await response.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("FileReader did not return a data URL"));
    reader.onerror = () => reject(new Error("Unable to read image blob"));
    reader.readAsDataURL(blob);
  });
}