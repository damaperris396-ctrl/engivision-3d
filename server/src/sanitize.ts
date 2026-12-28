import sanitizeHtml from "sanitize-html";

/**
 * Strips all HTML/XSS payloads from untrusted text (prompts, comments, captions,
 * platform names, etc.). Plain text only — no tags or attributes survive.
 */
export function cleanText(value: unknown, maxLength = 5000): string {
  if (typeof value !== "string") return "";
  const stripped = sanitizeHtml(value, { allowedTags: [], allowedAttributes: {} });
  return stripped.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

/** Same as {@link cleanText} but preserves line breaks (for multi-line prompts). */
export function cleanMultiline(value: unknown, maxLength = 20000): string {
  if (typeof value !== "string") return "";
  const stripped = sanitizeHtml(value, { allowedTags: [], allowedAttributes: {} });
  return stripped.replace(/\r\n/g, "\n").trim().slice(0, maxLength);
}

/** Allows only http(s) URLs; returns null for anything else (blocks javascript:, data: etc). */
export function cleanUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Normalizes a platform slug (uppercase alnum + underscore). */
export function cleanSlug(value: unknown): string {
  return cleanText(value, 60).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
