/**
 * Roomify — small, dependency-free helpers shared across the client bundle.
 */

/**
 * Generates a unique, DNS-safe subdomain slug for a Puter hosting site.
 * Example: `roomify-m2k1x9-4f8a2b`.
 */
export function createHostingSlug(): string {
  return `roomify-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Returns `true` when a URL points at a hosted Puter site
 * (e.g. `https://roomify-xxxx.puter.site/projects/..`).
 */
export function isHostedUrl(url: string | null | undefined): boolean {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (trimmed.length === 0) return false;

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && parsed.hostname.endsWith(".puter.site");
  } catch {
    return false;
  }
}

/**
 * Converts a Base64 data URL (or a plain Base64 string) into a `Blob`.
 * Throws when the input is not a valid data URL.
 */
export function dataUrlToBlob(url: string): Blob {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url);
  if (!match) {
    throw new Error("Invalid data URL");
  }

  const mimeType = match[1] ?? "application/octet-stream";
  const isBase64 = Boolean(match[2]);
  const payload = match[3] ?? "";

  if (!isBase64) {
    return new Blob([decodeURIComponent(payload)], { type: mimeType });
  }

  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType });
}

/**
 * Builds the public URL for a file stored on a Puter hosting subdomain.
 * `filePath` must be relative (no leading slash).
 */
export function getHostedUrl(subdomain: string, filePath: string): string {
  const cleanSubdomain = subdomain.trim().replace(/^https?:\/\//i, "").replace(/\/+$/g, "");
  const cleanPath = filePath.replace(/^\/+/, "");
  return `https://${cleanSubdomain}.puter.site/${cleanPath}`;
}
