import { puter } from "@heyputer/puter.js";

import type { HostingConfig } from "../type";
import { createHostingSlug, dataUrlToBlob, getHostedUrl } from "./utils";
import { isPuterSignedIn } from "./puter.action";

/** Puter KV key that stores the {@link HostingConfig} for this app. */
export const HOSTING_CONFIG_KV_KEY = "roomify_hosting_config";

type HostingSubdomain = {
  subdomain: string;
  uid?: string;
  root_dir?: unknown;
};

function createDefaultHostingConfig(subdomain: string): HostingConfig {
  return {
    enabled: true,
    subdomain,
    domain: `${subdomain}.puter.site`,
    rootDirectory: ".",
    entryFile: "index.html",
    assets: [],
  };
}

function hasSubdomain(value: unknown): value is { subdomain: string } {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    typeof (value as { subdomain?: unknown }).subdomain === "string" &&
    (value as { subdomain: string }).subdomain.trim().length > 0
  );
}

async function readStoredHostingConfig(): Promise<HostingConfig | null> {
  if (!isPuterSignedIn()) return null;
  try {
    const stored = await puter.kv.get<unknown>(HOSTING_CONFIG_KV_KEY);
    return stored && typeof stored === "object" ? (stored as HostingConfig) : null;
  } catch (error) {
    console.error("Roomify: Unable to read hosting config", error);
    return null;
  }
}

async function writeStoredHostingConfig(config: HostingConfig): Promise<void> {
  if (!isPuterSignedIn()) return;
  try {
    await puter.kv.set(HOSTING_CONFIG_KV_KEY, config);
  } catch (error) {
    console.error("Roomify: Unable to persist hosting config", error);
  }
}

/**
 * Returns the app's Puter hosting configuration, creating a new hosting
 * subdomain on first use.
 *
 * 1. Reads `roomify_hosting_config` from Puter KV.
 * 2. If it exists and has a `subdomain`, it is returned as-is.
 * 3. Otherwise a fresh slug is generated, `puter.hosting.create(slug, ".")`
 *    is called, and the result is saved back to Puter KV before returning.
 */
export async function getOrCreateHostingConfig(): Promise<HostingConfig | null> {
  const existing = await readStoredHostingConfig();
  if (existing && hasSubdomain(existing)) {
    return existing;
  }

  const subdomain = createHostingSlug();
  try {
    const created = (await puter.hosting.create(subdomain, ".")) as
      | HostingSubdomain
      | HostingSubdomain[]
      | null;
    const site = Array.isArray(created) ? created[0] : created;
    const resolvedSubdomain = hasSubdomain(site) ? site.subdomain : subdomain;

    const config = createDefaultHostingConfig(resolvedSubdomain);
    await writeStoredHostingConfig(config);
    return config;
  } catch (error) {
    console.error("Roomify: Unable to create Puter hosting site", error);
    return null;
  }
}

export interface UploadImageToHostingOptions {
  /** Hosting configuration returned by {@link getOrCreateHostingConfig}. */
  hosting: Pick<HostingConfig, "subdomain">;
  /** The image to upload — a Base64 data URL or an existing remote URL. */
  url: string;
  /** Project id used to group files under `projects/${projectId}`. */
  projectId: string;
  /** Short label describing the image (e.g. `"source"` or `"rendered"`). */
  label: string;
}

export interface UploadImageToHostingResult {
  /** Public URL of the uploaded file on the Puter hosting subdomain. */
  url: string;
  /** Path of the file relative to the hosting subdomain root. */
  path: string;
}

const MIME_EXTENSION_MAP: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};

function extensionForMime(mimeType: string): string {
  return MIME_EXTENSION_MAP[mimeType.toLowerCase()] ?? "png";
}

function sanitizeSegment(value: string, fallback: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Converts an image URL (Base64 data URL or remote URL) into a `File` ready
 * for `puter.fs.write`.
 */
export async function imageUrlToFile(url: string, fileName: string): Promise<File> {
  if (url.startsWith("data:")) {
    const blob = dataUrlToBlob(url);
    return new File([blob], fileName, { type: blob.type || "image/png" });
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Unable to fetch image (${response.status})`);
  }
  const blob = await response.blob();
  return new File([blob], fileName, { type: blob.type || "image/png" });
}

/**
 * Uploads a Base64 data URL (or remote image URL) into the app's Puter
 * hosting site under `projects/${projectId}/` and returns the public URL.
 */
export async function uploadImageToHosting({
  hosting,
  url,
  projectId,
  label,
}: UploadImageToHostingOptions): Promise<UploadImageToHostingResult | null> {
  if (!hasSubdomain(hosting)) {
    console.error("Roomify: uploadImageToHosting called without a valid hosting config");
    return null;
  }
  if (typeof url !== "string" || url.trim().length === 0) return null;

  const safeProjectId = sanitizeSegment(projectId, "project");
  const safeLabel = sanitizeSegment(label, "image");

  try {
    // Resolve the file (and its MIME type) before building the target path so
    // the extension matches the actual bytes being written.
    const probe = await imageUrlToFile(url, `${safeLabel}.png`);
    const extension = extensionForMime(probe.type);
    const fileName = `${safeLabel}.${extension}`;
    const file = probe.name.endsWith(`.${extension}`)
      ? probe
      : new File([probe], fileName, { type: probe.type || "image/png" });

    // Puter resolves relative FS paths against the app's root directory, so
    // the hosted site's root ("the current folder") is addressed with ".".
    const directory = `./projects/${safeProjectId}`;
    const filePath = `${directory}/${fileName}`;

    await puter.fs.write(filePath, file, { createMissingParents: true, overwrite: true });

    return {
      url: getHostedUrl(hosting.subdomain, `projects/${safeProjectId}/${fileName}`),
      path: `projects/${safeProjectId}/${fileName}`,
    };
  } catch (error) {
    console.error("Roomify: Unable to upload image to Puter hosting", error);
    return null;
  }
}
