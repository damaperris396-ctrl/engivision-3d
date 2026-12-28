import { puter } from "@heyputer/puter.js";

import { getAdminConfig } from "./puter.action";
import { DEFAULT_AI_MODEL, DEFAULT_RENDER_PROMPT, lightingPrompt } from "./constants";
import { dataUrlToBlob } from "./utils";

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

export interface DataUrlParts {
  /** MIME type such as `image/png`. */
  mimeType: string;
  /** Pure Base64 payload (no `data:` prefix, no line breaks). */
  base64: string;
}

/** Splits a `data:<mime>;base64,<payload>` URL into its MIME type and payload. */
export function parseDataUrl(url: string): DataUrlParts {
  const match = /^data:([^;,]+)?(?:;base64)?,(.*)$/s.exec(url);
  if (!match) {
    throw new Error("Source image must be a Base64 data URL");
  }

  const mimeType = match[1] ?? "image/png";
  const payload = (match[2] ?? "").replace(/\s+/g, "");
  return { mimeType, base64: payload };
}

/**
 * Fetches an image URL (data URL or remote) and returns it as a Base64 data
 * URL via `FileReader`, mirroring what the uploader produced.
 */
export async function fetchAsDataUrl(url: string): Promise<string> {
  if (url.startsWith("data:")) return url;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Unable to load image (${response.status})`);
  }

  const blob = await response.blob();

  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("FileReader did not return a data URL"));
      }
    };
    reader.onerror = () => reject(new Error("Unable to read image blob"));
    reader.readAsDataURL(blob);
  });
}

/** Converts a remote URL or raw path into a Base64 data URL. */
async function toDataUrl(source: string): Promise<string> {
  if (source.startsWith("data:")) return source;
  if (/^https?:\/\//i.test(source)) return fetchAsDataUrl(source);

  const response = await fetch(source);
  if (!response.ok) {
    throw new Error(`Unable to load image (${response.status})`);
  }
  const blob = await response.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("FileReader did not return a data URL"));
    reader.onerror = () => reject(new Error("Unable to read image blob"));
    reader.readAsDataURL(blob);
  });
}

/* -------------------------------------------------------------------------- */
/*  AI 3D render generation                                                   */
/* -------------------------------------------------------------------------- */

export interface Generate3DViewOptions {
  /** The 2D floor plan — Base64 data URL or a remote image URL. */
  sourceImage: string;
  /** Interior design style presets (e.g. "Scandinavian"). */
  style?: string;
  /** Studio lighting intensity, 0..1. */
  lighting?: number;
  /** Optional prompt override. Defaults to the admin config prompt. */
  prompt?: string;
  /** Optional model override. Defaults to the admin config model. */
  model?: string;
}

export interface Generate3DViewResult {
  /** The generated 3D render as a Base64 data URL. */
  renderedImage: string;
  /** The model that produced the render (useful for status messages). */
  model: string;
}

/** Shape of the objects returned by `puter.ai.txt2img`. */
interface PuterImageResponse {
  src?: string;
  message?: string;
  toString?: () => string;
}

/**
 * Generates a photorealistic 3D architectural render from a 2D floor plan.
 *
 * - Reads the active `aiModel` and `renderPrompt` from the admin configuration
 *   stored in Puter KV.
 * - Sends the 2D plan as `input_image` to Puter's Gemini image model.
 * - Converts the result into a Base64 data URL (the Puter response may point
 *   at a temporary `src` URL) so it can be previewed and hosted directly.
 */
export async function generate3DView({
  sourceImage,
  style,
  lighting,
  prompt,
  model,
}: Generate3DViewOptions): Promise<Generate3DViewResult> {
  const adminConfig = await getAdminConfig();
  const aiModel = (model ?? adminConfig.aiModel ?? DEFAULT_AI_MODEL).trim() || DEFAULT_AI_MODEL;
  const basePrompt = (prompt ?? adminConfig.renderPrompt ?? DEFAULT_RENDER_PROMPT).trim();

  // Append the style + lighting modifiers to the base render prompt.
  const modifiers: string[] = [];
  if (style && style.trim()) {
    modifiers.push(`INTERIOR STYLE: ${style.trim()}. Choose furniture, materials, and color palette to match this style.`);
  }
  if (typeof lighting === "number" && Number.isFinite(lighting)) {
    modifiers.push(`STUDIO LIGHTING: ${lightingPrompt(lighting)}`);
  }
  const renderPrompt = modifiers.length > 0 ? `${basePrompt}\n\n${modifiers.join("\n")}` : basePrompt;

  const dataUrl = await toDataUrl(sourceImage);
  const { mimeType } = parseDataUrl(dataUrl);

  // The Puter SDK's media stager only checks for `data:` strings by default;
  // pass a `Blob` so images over 1 MiB still get staged instead of being
  // rejected as an oversized inline payload.
  const mime = mimeType || "image/png";
  const inputImage = dataUrlToBlob(dataUrl);

  let response: PuterImageResponse | null;
  try {
    response = (await puter.ai.txt2img(renderPrompt, {
      provider: "gemini",
      model: aiModel,
      input_image: inputImage,
      input_image_mime_type: mime,
      // Ask for a square output: `{ w, h }` is the SDK's ratio shape.
      ratio: { w: 1, h: 1 },
      width: 1024,
      height: 1024,
    })) as unknown as PuterImageResponse;
  } catch (error) {
    console.error("Roomify: AI 3D render failed", error);
    throw error instanceof Error ? error : new Error("AI 3D render failed");
  }

  const rawSrc =
    response && typeof response.src === "string" && response.src.length > 0
      ? response.src
      : null;

  if (!rawSrc) {
    throw new Error("The AI model did not return an image");
  }

  // Puter typically responds with a data URL already; if it hands back a
  // remote URL or a relative path we fetch and re-encode it as a data URL so
  // the rest of the app can treat every image uniformly.
  const renderedImage = rawSrc.startsWith("data:") ? rawSrc : await toDataUrl(rawSrc);

  return { renderedImage, model: aiModel };
}
