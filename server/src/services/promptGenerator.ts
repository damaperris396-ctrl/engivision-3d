import { createHash } from "node:crypto";

import { prisma } from "../db.js";
import { runWithFailover, type RoutedModel } from "./aiModelRouter.js";
import { config } from "../config.js";
import { cleanText } from "../sanitize.js";

/**
 * Self-writing prompt generator.
 * ---------------------------------------------------------------------------
 * Before every video, it asks a TEXT AI model (via the failover router) to
 * write a brand-new visual + voiceover prompt based on the user's niche and
 * the last N used prompts. Every generated prompt is hashed (sha256) and
 * stored in `ContentPrompt` with a unique constraint, so the same prompt can
 * never be generated twice.
 */

export interface GeneratedPrompt {
  id: string;
  niche: string;
  visual: string;
  voiceover: string;
  hook: string;
  hashtags: string[];
  caption: string;
  hash: string;
}

const FALLBACK_TEMPLATES: Array<{ visual: string; voiceover: string; hook: string; hashtags: string[] }> = [
  {
    visual:
      "Top-down 3D render of a compact studio apartment with a Murphy bed, light oak floors and a full-height window wall",
    voiceover: "Small studio, zero wasted space. Watch the 2D plan snap into a bright, furniture-packed 3D room.",
    hook: "This studio plan becomes a real 3D home",
    hashtags: ["#floorplan", "#studioapartment", "#3drender", "#smallspaces"],
  },
  {
    visual:
      "Photorealistic top-down 3D render of a three-bedroom family home with an open kitchen island and warm neutral palette",
    voiceover: "From blueprint lines to an open-plan kitchen island in 12 seconds. Every wall stayed exactly where it was.",
    hook: "Blueprint to 3-bedroom 3D render in seconds",
    hashtags: ["#architecture", "#homedesign", "#beforeandafter", "#3dvisualization"],
  },
  {
    visual:
      "Isometric 3D cutaway of a Scandinavian living room with a cream sofa, pale wood table and a large green plant",
    voiceover: "This Scandinavian living room started as a sketch on graph paper. Now it is a fully furnished 3D space.",
    hook: "Sketch to Scandinavian living room",
    hashtags: ["#scandinaviandesign", "#interiordesign", "#floorplan", "#aidesign"],
  },
  {
    visual:
      "Top-down 3D render of a modern minimalist loft with concrete floors, a black steel stair and floor-to-ceiling glazing",
    voiceover: "Two walls, one stair, a lot of light. Same geometry, brand-new perspective.",
    hook: "Minimalist loft from a 2D floor plan",
    hashtags: ["#modernminimalism", "#architecture", "#3drender", "#interiorstyling"],
  },
  {
    visual:
      "Warm contemporary dining room seen from above with a walnut table for six, a linen runner and a sculptural pendant lamp",
    voiceover: "A simple dining room plan — rebuilt in 3D with warm wood, layered lighting and a statement pendant.",
    hook: "Warm contemporary dining room in 3D",
    hashtags: ["#diningroom", "#interiordesign", "#homedesign", "#3drender"],
  },
];

function normalizeTextBox(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").replace(/[^\p{L}\p{N} ]/gu, "").trim();
}

export function promptHash(niche: string, visual: string, voiceover: string): string {
  return createHash("sha256").update(`${normalizeTextBox(niche)}|${normalizeTextBox(visual)}|${normalizeTextBox(voiceover)}`).digest("hex");
}

async function recentPromptHistory(userId: string, take = 12): Promise<string[]> {
  const rows = await prisma.contentPrompt.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take,
    select: { hook: true, visual: true },
  });
  return rows.map((row) => `${row.hook} :: ${row.visual.slice(0, 80)}`);
}

function parseLlmJson(raw: string): {
  visual: string;
  voiceover: string;
  hook: string;
  hashtags: string[];
} | null {
  try {
    const match = raw.match(/\{[\s\S]*\}/);
    const json = JSON.parse(match ? match[0] : raw) as Record<string, unknown>;
    const visual = typeof json.visual === "string" ? json.visual : "";
    const voiceover = typeof json.voiceover === "string" ? json.voiceover : "";
    const hook = typeof json.hook === "string" ? json.hook : "";
    const hashtags = Array.isArray(json.hashtags)
      ? json.hashtags.filter((t): t is string => typeof t === "string").map((t) => (t.startsWith("#") ? t : `#${t}`))
      : [];
    if (!visual || !voiceover || !hook) return null;
    return { visual, voiceover, hook, hashtags };
  } catch {
    return null;
  }
}

async function callTextModel(
  model: RoutedModel,
  prompt: string,
): Promise<{ ok: boolean; status: number; data: string; rateLimited?: boolean; error?: string }> {
  // Custom OpenAI-compatible endpoint takes priority when configured.
  if (model.endpointUrl) {
    const response = await fetch(model.endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(model.apiKey ? { Authorization: `Bearer ${model.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: model.model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.9,
      }),
    });
    if (response.status === 429) return { ok: false, status: 429, data: "", rateLimited: true, error: "rate limited" };
    const data = (await response.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: string } }>; text?: string };
    const text = data.choices?.[0]?.message?.content ?? data.text ?? "";
    return { ok: response.ok && text.length > 0, status: response.status, data: text };
  }

  if (model.provider === "openai" || /gpt|o1|o3/i.test(model.model)) {
    const key = model.apiKey ?? config.ai.openaiApiKey;
    if (!key) return { ok: false, status: 401, data: "", error: "missing OpenAI key" };
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: model.model,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (response.status === 429) return { ok: false, status: 429, data: "", rateLimited: true, error: "rate limited" };
    const data = (await response.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: string } }> };
    return { ok: response.ok, status: response.status, data: data.choices?.[0]?.message?.content ?? "" };
  }

  // Default: Google Gemini generateContent.
  const key = model.apiKey ?? config.ai.geminiApiKey;
  if (!key) return { ok: false, status: 401, data: "", error: "missing Gemini key" };
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.model)}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.95 },
      }),
    },
  );
  if (response.status === 429) return { ok: false, status: 429, data: "", rateLimited: true, error: "rate limited" };
  const data = (await response.json().catch(() => ({}))) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return { ok: response.ok, status: response.status, data: data.candidates?.[0]?.content?.parts?.[0]?.text ?? "" };
}

/**
 * Generates a fresh, unique prompt for `userId`. Never repeats a previously
 * used prompt (checked by sha256 hash against `ContentPrompt.promptHash`).
 */
export async function generateFreshPrompt(userId: string, nicheKeywords: string[]): Promise<GeneratedPrompt> {
  const niche = nicheKeywords.length > 0 ? nicheKeywords.join(", ") : "2D-to-3D floor plans, interior design, architecture";
  const history = await recentPromptHistory(userId);

  const askPrompt = `You write short-form social video prompts for Roomify Studio 2.0 (2D floor plan -> photorealistic 3D render).
Niche: ${niche}
Already used (do NOT repeat or resemble these): ${history.length > 0 ? history.join(" | ") : "none yet"}
Create a BRAND NEW, specific, visually vivid prompt.
Return strict JSON: { "visual": string (a detailed 3D scene description, <= 40 words), "voiceover": string (<= 40 words), "hook": string (<= 60 chars), "hashtags": string[] (8-12 tags starting with #) }.`;

  let generated: { visual: string; voiceover: string; hook: string; hashtags: string[] } | null = null;
  try {
    const { data } = await runWithFailover("TEXT", async (model) => {
      const outcome = await callTextModel(model, askPrompt);
      return { ok: outcome.ok, status: outcome.status, data: outcome.data, rateLimited: outcome.rateLimited, error: outcome.error };
    });
    generated = parseLlmJson(data);
  } catch {
    generated = null;
  }

  // Dedupe: retry with the next fallback template if the hash is already used.
  if (!generated) {
    for (const template of FALLBACK_TEMPLATES) {
      const hash = promptHash(niche, template.visual, template.voiceover);
      const exists = await prisma.contentPrompt.findUnique({ where: { promptHash: hash }, select: { id: true } });
      if (!exists) {
        generated = template;
        break;
      }
    }
    if (!generated) {
      // All static templates used — synthesize a variation with a unique suffix.
      const base = FALLBACK_TEMPLATES[Math.floor(Math.random() * FALLBACK_TEMPLATES.length)]!;
      const variant = ["modern", "cozy", "airy", "bold", "sunlit"][Math.floor(Math.random() * 5)]!;
      generated = {
        visual: `${base.visual} — ${variant} variation, ${new Date().toLocaleDateString("en-US")}`,
        voiceover: base.voiceover,
        hook: `${base.hook} (${variant})`,
        hashtags: base.hashtags,
      };
    }
  }

  const hash = promptHash(niche, generated.visual, generated.voiceover);
  const existing = await prisma.contentPrompt.findUnique({ where: { promptHash: hash }, select: { id: true } });
  if (existing) {
    // Extremely rare collision — force uniqueness by appending a nonce to the visual.
    const nonce = createHash("sha1").update(`${Date.now()}-${Math.random()}`).digest("hex").slice(0, 6);
    generated = { ...generated, visual: `${generated.visual} (${nonce})` };
  }

  const finalHash = promptHash(niche, generated.visual, generated.voiceover);
  const caption = `${generated.hook}\n\n${generated.hashtags.join(" ")}`.trim();

  const row = await prisma.contentPrompt.create({
    data: {
      userId,
      niche,
      visual: cleanText(generated.visual, 2000),
      voiceover: cleanText(generated.voiceover, 2000),
      hook: cleanText(generated.hook, 120),
      hashtags: generated.hashtags.slice(0, 15).map((t) => cleanText(t, 60)),
      promptHash: finalHash,
      status: "UNUSED",
    },
  });

  return {
    id: row.id,
    niche,
    visual: row.visual,
    voiceover: row.voiceover,
    hook: row.hook,
    hashtags: row.hashtags,
    caption,
    hash: finalHash,
  };
}

/** Marks a prompt as used once its video is created/published. */
export async function markPromptUsed(promptId: string, videoId: string): Promise<void> {
  await prisma.contentPrompt
    .update({ where: { id: promptId }, data: { status: "USED", videoId, usedAt: new Date() } })
    .catch(() => undefined);
}

export { FALLBACK_TEMPLATES };
