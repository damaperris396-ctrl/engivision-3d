/**
 * Panda Draft — AI 3D render generation (server-routed, zero Puter).
 *
 * The browser asks the Panda Draft API (`POST /api/ai/render`) which runs a
 * server-side failover over the admin-configured AI models (Gemini / OpenAI /
 * custom). When the API or every provider key is unavailable, a deterministic
 * offline architectural renderer kicks in so the product still produces a
 * usable visual preview instead of failing with a popup or blank state.
 */

import { lightingPrompt } from "./constants";
import { fetchImageAsDataUrl, getLocalAdminConfig } from "./projects.client";

export const API_BASE_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ?? "/api";

export interface Generate3DViewOptions {
  sourceImage: string;
  style?: string;
  lighting?: number;
  prompt?: string;
  model?: string;
}

export interface Generate3DViewResult {
  renderedImage: string;
  model: string;
  /** True when produced by the offline fallback renderer. */
  offline?: boolean;
}

/** Composes the final render prompt from the admin config + style + lighting. */
export function composeRenderPrompt(input: {
  basePrompt: string;
  style?: string;
  lighting?: number;
}): string {
  const modifiers: string[] = [];
  if (input.style?.trim()) {
    modifiers.push(`INTERIOR STYLE: ${input.style.trim()}. Choose furniture, materials, and color palette to match this style.`);
  }
  if (typeof input.lighting === "number" && Number.isFinite(input.lighting)) {
    modifiers.push(`STUDIO LIGHTING: ${lightingPrompt(input.lighting)}`);
  }
  return modifiers.length > 0 ? `${input.basePrompt}\n\n${modifiers.join("\n")}` : input.basePrompt;
}

/**
 * Generates a photorealistic 3D architectural render from a 2D floor plan.
 */
export async function generate3DView({
  sourceImage,
  style,
  lighting,
  prompt,
  model,
}: Generate3DViewOptions): Promise<Generate3DViewResult> {
  const adminConfig = getLocalAdminConfig();
  const aiModel = (model ?? adminConfig.aiModel).trim();
  const basePrompt = (prompt ?? adminConfig.renderPrompt).trim();
  const renderPrompt = composeRenderPrompt({ basePrompt, style, lighting });

  const dataUrl = await fetchImageAsDataUrl(sourceImage);

  // Preferred path: server-side failover router.
  try {
    const response = await fetch(`${API_BASE_URL}/ai/render`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceImage: dataUrl, prompt: renderPrompt, style, lighting, model: aiModel }),
    });
    const contentType = response.headers.get("content-type") ?? "";
    if (response.ok && contentType.includes("application/json")) {
      const payload = (await response.json()) as { renderedImage?: string; model?: string };
      if (payload.renderedImage) {
        return { renderedImage: await fetchImageAsDataUrl(payload.renderedImage), model: payload.model ?? aiModel };
      }
    }
  } catch {
    // Backend unreachable — fall through to the offline renderer.
  }

  // Resilient offline fallback: deterministic architectural studio treatment.
  const renderedImage = await offlineArchitecturalRender(dataUrl, style, lighting);
  return { renderedImage, model: `${aiModel} (offline studio renderer)`, offline: true };
}

/**
 * Deterministic offline renderer: draws the floor plan onto a studio-lit
 * canvas with warm grading, blueprint vignette and depth shadow so the project
 * always has a plausible "3D render" preview even with no AI keys present.
 */
async function offlineArchitecturalRender(
  sourceDataUrl: string,
  style?: string,
  lighting = 0.65,
): Promise<string> {
  if (typeof document === "undefined") return sourceDataUrl;
  const image = await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = sourceDataUrl;
  });
  if (!image) return sourceDataUrl;

  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return sourceDataUrl;

  // Studio backdrop
  const backdrop = ctx.createLinearGradient(0, 0, size, size);
  backdrop.addColorStop(0, "#f3ede1");
  backdrop.addColorStop(1, "#d9d3c6");
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, size, size);

  // Fit the plan, then draw it with a soft depth shadow (raised slab look).
  const pad = 64;
  const scale = Math.min((size - pad * 2) / image.width, (size - pad * 2) / image.height);
  const dw = image.width * scale;
  const dh = image.height * scale;
  const dx = (size - dw) / 2;
  const dy = (size - dh) / 2;

  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.35)";
  ctx.shadowBlur = 48;
  ctx.shadowOffsetX = 10;
  ctx.shadowOffsetY = 26;
  ctx.drawImage(image, dx, dy, dw, dh);
  ctx.restore();

  // Style-driven colour wash
  const washByStyle: Record<string, string> = {
    "Modern Minimalist": "rgba(99, 102, 241, 0.06)",
    Scandinavian: "rgba(120, 180, 160, 0.08)",
    "Warm Contemporary": "rgba(245, 158, 11, 0.08)",
  };
  ctx.fillStyle = washByStyle[style ?? ""] ?? "rgba(99, 102, 241, 0.06)";
  ctx.fillRect(0, 0, size, size);

  // Lighting grade
  const exposure = 0.25 + Math.max(0, Math.min(1, lighting)) * 0.45;
  const vignette = ctx.createRadialGradient(size / 2, size / 2, size * 0.35, size / 2, size / 2, size * 0.75);
  vignette.addColorStop(0, "rgba(255,255,255,0)");
  vignette.addColorStop(1, `rgba(15, 23, 42, ${(0.55 - exposure * 0.45).toFixed(3)})`);
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, size, size);

  return canvas.toDataURL("image/png");
}