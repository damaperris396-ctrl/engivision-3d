import { config } from "../config.js";

export interface CaptionCopy {
  title: string;
  hook: string;
  voiceover: string;
  captions: Array<{ startMs: number; endMs: number; text: string }>;
  hashtags: string[];
}

const PLATFORM_STYLE_TAGS: Record<string, string[]> = {
  "Modern Minimalist": ["#modernminimalism", "#minimalistinterior", "#cleanlines"],
  Scandinavian: ["#scandinaviandesign", "#nordicinterior", "#cozyhome"],
  "Warm Contemporary": ["#contemporarydesign", "#warminteriors", "#modernhome"],
};

const BASE_HASHTAGS = [
  "#floorplan",
  "#3drender",
  "#architecture",
  "#interiordesign",
  "#architecturalvisualization",
  "#homedesign",
  "#beforeandafter",
  "#pandadraft",
  "#aidesign",
  "#realestatevisuals",
];

/** Splits the voiceover into evenly-timed burned-in caption chunks. */
function toCaptions(voiceover: string, durationSec: number): CaptionCopy["captions"] {
  const words = voiceover.split(/\s+/).filter(Boolean);
  const chunkSize = Math.max(3, Math.ceil(words.length / 5));
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += chunkSize) {
    chunks.push(words.slice(i, i + chunkSize).join(" "));
  }
  const perChunk = (durationSec * 1000) / Math.max(1, chunks.length);
  return chunks.map((text, index) => ({
    startMs: Math.round(index * perChunk),
    endMs: Math.round((index + 1) * perChunk - 120),
    text,
  }));
}

/**
 * Generates a hook title, voiceover script, captions and hashtags.
 * Uses an LLM when a key is configured, and falls back to a strong template
 * so the pipeline never blocks.
 */
export async function generateCaptionCopy(input: { projectName: string; style: string }): Promise<CaptionCopy> {
  const styleTags = PLATFORM_STYLE_TAGS[input.style] ?? ["#moderninterior", "#architecturaldesign"];
  const hashtags = Array.from(new Set([...styleTags, ...BASE_HASHTAGS])).slice(0, 18);

  const ai = await tryLlmCopy(input).catch(() => null);
  if (ai) {
    return { ...ai, hashtags: Array.from(new Set([...ai.hashtags, ...hashtags])).slice(0, 20) };
  }

  const hook = `I turned a 2D floor plan into a photorealistic 3D render of "${input.projectName}"`;
  const voiceover =
    `Watch this 2D floor plan become a fully furnished 3D space. ` +
    `Roomify preserved every wall, door and window — then added realistic furniture, flooring and studio lighting. ` +
    `Same room. Brand new perspective.`;

  return {
    title: hook,
    hook,
    voiceover,
    captions: toCaptions(voiceover, 15),
    hashtags,
  };
}

async function tryLlmCopy(input: { projectName: string; style: string }): Promise<CaptionCopy | null> {
  const { geminiApiKey, openaiApiKey } = config.ai;
  const prompt = `You are a short-form social media copywriter for an architecture visualization SaaS called Panda Draft Studio 2.0.
Create copy for a 9:16 before/after video showing a 2D floor plan transforming into a photorealistic top-down 3D render.
Project name: "${input.projectName}". Interior style filter: "${input.style}".
Return strict JSON: { "title": string (<= 60 chars), "hook": string (<= 70 chars), "voiceover": string (<= 45 words), "hashtags": string[] (12-18 tags, no spaces, each starting with #) }.`;

  if (geminiApiKey) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiApiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    return normalizeCopy(JSON.parse(text));
  }

  if (openaiApiKey) {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openaiApiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = data.choices?.[0]?.message?.content;
    if (!text) return null;
    return normalizeCopy(JSON.parse(text));
  }

  return null;
}

function normalizeCopy(raw: unknown): CaptionCopy {
  const source = (raw ?? {}) as Record<string, unknown>;
  const hook = typeof source.hook === "string" ? source.hook : "Watch a 2D plan become a 3D render";
  const voiceover =
    typeof source.voiceover === "string" ? source.voiceover : "Watch this 2D floor plan become a 3D render.";
  const hashtags = Array.isArray(source.hashtags)
    ? source.hashtags.filter((tag): tag is string => typeof tag === "string").map((tag) => (tag.startsWith("#") ? tag : `#${tag}`))
    : [];
  return {
    title: typeof source.title === "string" ? source.title : hook,
    hook,
    voiceover,
    captions: toCaptions(voiceover, 15),
    hashtags,
  };
}

/* -------------------------------------------------------------------------- */
/*  Auto-comment classification & reply generation                            */
/* -------------------------------------------------------------------------- */

export type CommentClass = "QUESTION" | "PRICING" | "COMPLIMENT" | "SPAM" | "OTHER";

const SPAM_PATTERNS = [
  /\b(follow\s*me|follow\s*for\s*follow|f4f|sub4sub|check\s*my\s*profile|dm\s*me|whatsapp\s*\+?\d|telegram)\b/i,
  /\b(free\s*(followers|likes|views))\b/i,
  /\b(crypto|forex|investment\s*opportunity|$$$)\b/i,
  /(https?:\/\/\S+){2,}/i,
  /(.)\1{9,}/,
];

export function isSpamComment(text: string, authorName?: string): boolean {
  const normalized = text.trim();
  if (normalized.length < 2) return true;
  if (!/[a-z0-9]/i.test(normalized)) return true;
  if (SPAM_PATTERNS.some((pattern) => pattern.test(normalized))) return true;
  if (authorName && /bot|\d{7,}$/i.test(authorName)) return true;
  return false;
}

export function classifyComment(text: string): CommentClass {
  const normalized = text.toLowerCase();
  if (/\b(price|pricing|cost|how much|subscription|plan|free|paid|trial)\b/.test(normalized)) return "PRICING";
  if (
    /\b(how|what|which|where|can i|can you|does it|do you|is it|tool|app|software|make|create|upload|works?)\b/.test(
      normalized,
    ) ||
    normalized.includes("?")
  ) {
    return "QUESTION";
  }
  if (/\b(love|amazing|awesome|beautiful|incredible|nice|great|fire|stunning|obsessed|so cool|wow)\b/.test(normalized)) {
    return "COMPLIMENT";
  }
  return "OTHER";
}

const DEFAULT_GUIDELINES = `Be warm, concise (max 2 sentences), and helpful. ` +
  `Never make up concrete prices. For pricing/tool questions, invite them to try Panda Draft Studio 2.0 via the link in bio. ` +
  `For design questions, give one practical tip and mention the style used. Avoid emojis, hashtags, links and hype.`;

export async function generateCommentReply(input: {
  comment: string;
  classification: CommentClass;
  guidelines?: string | null;
}): Promise<string> {
  const guidelines = input.guidelines?.trim() || DEFAULT_GUIDELINES;
  const ai = await tryLlmReply(input, guidelines).catch(() => null);
  if (ai) return ai;

  switch (input.classification) {
    case "PRICING":
      return "Great question — Panda Draft Studio 2.0 has rotating plans; the quickest way to see what fits is the link in our bio. Happy to help if anything is unclear!";
    case "QUESTION":
      return "You can upload any 2D floor plan into Panda Draft Studio 2.0 and it rebuilds the room in 3D — everything you need is in the link in our bio.";
    case "COMPLIMENT":
      return "Thank you so much — that means a lot! More 2D-to-3D transformations are coming soon.";
    default:
      return "Thanks for watching! If you want to try it on your own floor plan, it's in the link in our bio.";
  }
}

async function tryLlmReply(input: { comment: string; classification: CommentClass }, guidelines: string): Promise<string | null> {
  const { geminiApiKey, openaiApiKey } = config.ai;
  const prompt = `You reply to social media comments for Panda Draft Studio 2.0 (2D floor plan -> photorealistic 3D render).
Guidelines: ${guidelines}
Comment (${input.classification}): "${input.comment}"
Return only the reply text.`;

  if (openaiApiKey) {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openaiApiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini", temperature: 0.5, messages: [{ role: "user", content: prompt }] }),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const reply = data.choices?.[0]?.message?.content?.trim();
    return reply ? reply.slice(0, 400) : null;
  }

  if (geminiApiKey) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiApiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const reply = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return reply ? reply.slice(0, 400) : null;
  }

  return null;
}

export { DEFAULT_GUIDELINES };
