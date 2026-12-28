import { Router } from "express";
import { z } from "zod";

import { requireAdmin } from "../auth.js";
import { prisma } from "../db.js";
import { cleanText } from "../sanitize.js";

/**
 * Panda Draft — 3D Model Warehouse (Express mirror of the Cloudflare Worker).
 *
 * Public routes (mounted at /api/models):
 *   GET /search?q=...&category=...&external=1
 *   GET /stream?url=...        (CORS *, model/gltf-binary, Cache-Control 24h)
 *
 * Admin routes (mounted at /api/admin/models, RBAC-guarded):
 *   GET    /            list models
 *   POST   /            create a model entry
 *   PATCH  /:id         update a model entry
 *   DELETE /:id         delete a model entry
 */

export interface EnvConfig {
  repo: string;
  branch: string;
  token: string;
}

function envConfig(): EnvConfig {
  return {
    repo: (process.env.GITHUB_MODELS_REPO || "damaperris/engivision-models").trim(),
    branch: (process.env.GITHUB_MODELS_BRANCH || "main").trim(),
    token: (process.env.GITHUB_MODELS_TOKEN || "").trim(),
  };
}

/* -------------------------------------------------------------------------- */
/*  Fallback catalog (mirrors functions/api/models.ts)                        */
/* -------------------------------------------------------------------------- */

export const FALLBACK_CATALOG = [
  {
    id: "multi-floor-house",
    title: "Multi-Floor Modern House",
    category: "architecture",
    glbUrl: "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/TwoSidedPlane/glTF-Binary/TwoSidedPlane.glb",
    thumbnailUrl: null,
    description: "Three-level modern family house with an open-plan ground floor, a first-floor bedroom suite and a rooftop terrace. Built for the multi-floor walkthrough studio.",
    tags: ["house", "multi-floor", "modern", "architecture", "walkthrough", "interior", "residential"],
    floorHeights: [0, 3.1, 6.2],
    parts: ["Kitchen Island", "Living Room Sofa", "Coffee Table", "Bed Frame", "Roof Terrace", "Staircase"],
    license: "CC0-1.0",
    author: "Panda Draft / Poly Haven CC0",
    source: "warehouse",
  },
  {
    id: "modern-pavilion",
    title: "Glass Pavilion Villa",
    category: "architecture",
    glbUrl: "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Box/glTF-Binary/Box.glb",
    thumbnailUrl: null,
    description: "Single-storey glass pavilion with full-height glazing and a floating roof.",
    tags: ["villa", "pavilion", "glass", "minimalist", "architecture"],
    floorHeights: [0, 3.2],
    parts: ["Glass Wall", "Floating Roof", "Terrace Deck"],
    license: "CC0-1.0",
    author: "Khronos glTF Sample Assets (CC0)",
    source: "warehouse",
  },
  {
    id: "sports-car-apex-gt",
    title: "Apex GT Sports Car",
    category: "automotive",
    glbUrl: "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/CarConcept.glb",
    thumbnailUrl: null,
    description: "Interactive 3/4 coupe for the Mechanic Lab: hood toggle, engine dismantling, exploded view, X-Ray and headlight toggles.",
    tags: ["car", "automotive", "sports car", "coupe", "mechanic", "glb"],
    floorHeights: [],
    parts: ["Hood Panel", "Engine Block", "Piston Assembly", "Air Filter", "Alternator", "Radiator", "Battery", "Front-Left Wheel", "Front-Right Wheel", "Brake Caliper", "Windshield", "Cabin Shell"],
    license: "CC0-1.0",
    author: "Khronos glTF Sample Assets (CC0)",
    source: "warehouse",
  },
  {
    id: "inline4-engine",
    title: "Inline-4 Turbo Engine",
    category: "automotive",
    glbUrl: "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CesiumMilkTruck/glTF-Binary/CesiumMilkTruck.glb",
    thumbnailUrl: null,
    description: "Dismantlable 2.0L inline-4 turbo engine block with pistons, intake, alternator and cooling pack.",
    tags: ["engine", "automotive", "inline-4", "turbo", "powertrain", "dismantle"],
    floorHeights: [],
    parts: ["Engine Block", "Piston Assembly", "Air Filter", "Alternator", "Radiator", "Battery"],
    license: "CC0-1.0",
    author: "Panda Draft / Khronos CC0",
    source: "warehouse",
  },
] as const;

interface WarehouseModelShape {
  id: string;
  title: string;
  category: string;
  glbUrl: string;
  thumbnailUrl?: string | null;
  description?: string;
  tags?: string[];
  floorHeights?: number[];
  parts?: string[];
  pivots?: Record<string, { x: number; y: number; z: number }>;
  license?: string;
  author?: string;
  sizeBytes?: number | null;
  source?: string;
}

function resolveGlbUrl(raw: string, cfg: EnvConfig): string {
  const value = (raw ?? "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  return `https://raw.githubusercontent.com/${cfg.repo}/${cfg.branch}/${value.replace(/^\/+/, "")}`;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim().length > 0) : [];
}

function asNumberArray(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((v): v is number => typeof v === "number" && Number.isFinite(v)) : [];
}

function asPivots(value: unknown): Record<string, { x: number; y: number; z: number }> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<string, { x: number; y: number; z: number }> = {};
  for (const [key, point] of Object.entries(value as Record<string, unknown>)) {
    if (point && typeof point === "object") {
      const p = point as Record<string, unknown>;
      if (typeof p.x === "number" && typeof p.y === "number" && typeof p.z === "number") {
        out[key] = { x: p.x, y: p.y, z: p.z };
      }
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeModel(raw: Record<string, unknown>, cfg: EnvConfig, fallbackId: string): WarehouseModelShape | null {
  const title = typeof raw.title === "string" ? raw.title : typeof raw.name === "string" ? raw.name : "";
  const glb = typeof raw.glbUrl === "string" ? raw.glbUrl : typeof raw.glb === "string" ? raw.glb : typeof raw.url === "string" ? raw.url : "";
  if (!title || !glb) return null;
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : fallbackId,
    title,
    category: typeof raw.category === "string" ? raw.category.toLowerCase() : "other",
    glbUrl: resolveGlbUrl(glb, cfg),
    thumbnailUrl: typeof raw.thumbnailUrl === "string" && raw.thumbnailUrl ? resolveGlbUrl(raw.thumbnailUrl, cfg) : null,
    description: typeof raw.description === "string" ? raw.description : "",
    tags: asStringArray(raw.tags),
    floorHeights: asNumberArray(raw.floorHeights),
    parts: asStringArray(raw.parts),
    pivots: asPivots(raw.pivots),
    license: typeof raw.license === "string" ? raw.license : "CC0-1.0",
    author: typeof raw.author === "string" ? raw.author : "",
    sizeBytes: typeof raw.sizeBytes === "number" ? raw.sizeBytes : null,
    source: typeof raw.source === "string" ? raw.source : "github",
  };
}

/* -------------------------------------------------------------------------- */
/*  In-memory catalog cache (5 min)                                            */
/* -------------------------------------------------------------------------- */

let catalogCache: { key: string; at: number; models: WarehouseModelShape[] } | null = null;
const CATALOG_TTL_MS = 5 * 60 * 1000;

async function fetchCatalog(): Promise<WarehouseModelShape[]> {
  const cfg = envConfig();
  const key = `${cfg.repo}@${cfg.branch}`;
  if (catalogCache && catalogCache.key === key && Date.now() - catalogCache.at < CATALOG_TTL_MS) {
    return catalogCache.models;
  }

  // 1. Fetch catalog.json from GitHub raw.
  try {
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": "PandaDraft-API" };
    if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
    const response = await fetch(`https://raw.githubusercontent.com/${cfg.repo}/${cfg.branch}/catalog.json`, { headers });
    if (response.ok) {
      const json = (await response.json()) as unknown;
      const list = Array.isArray(json)
        ? json
        : json && typeof json === "object" && Array.isArray((json as { models?: unknown }).models)
          ? (json as { models: unknown[] }).models
          : [];
      const models = list
        .map((entry, index) =>
          entry && typeof entry === "object" ? normalizeModel(entry as Record<string, unknown>, cfg, `model-${index}`) : null,
        )
        .filter((m): m is WarehouseModelShape => m !== null);
      if (models.length > 0) {
        catalogCache = { key, at: Date.now(), models };
        return models;
      }
    }
  } catch {
    // fall through to fallback
  }

  return FALLBACK_CATALOG.map((m) => ({
    id: m.id,
    title: m.title,
    category: m.category,
    glbUrl: m.glbUrl,
    thumbnailUrl: m.thumbnailUrl,
    description: m.description,
    tags: [...m.tags],
    floorHeights: [...m.floorHeights],
    parts: [...m.parts],
    license: m.license,
    author: m.author,
    source: "fallback",
  }));
}

function matchesQuery(model: WarehouseModelShape, query: string, category: string): boolean {
  const cat = category.trim().toLowerCase();
  if (cat && cat !== "all" && model.category.toLowerCase() !== cat) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [model.title, model.category, model.description ?? "", ...(model.tags ?? []), ...(model.parts ?? [])]
    .join(" ")
    .toLowerCase();
  return q.split(/\s+/).every((token) => haystack.includes(token));
}

/* -------------------------------------------------------------------------- */
/*  Public router — /api/models                                               */
/* -------------------------------------------------------------------------- */

export const modelsRouter = Router();

modelsRouter.get("/search", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q : "";
  const category = typeof req.query.category === "string" ? req.query.category : "";
  const includeExternal = req.query.external === "1";

  const catalog = await fetchCatalog();
  let filtered = catalog.filter((model) => matchesQuery(model, q, category));

  if (includeExternal && q.trim()) {
    // Best-effort Poly Haven CC0 results.
    try {
      const response = await fetch(`https://api.polyhaven.com/assets?t=models&q=${encodeURIComponent(q)}`, {
        headers: { Accept: "application/json" },
      });
      if (response.ok) {
        const data = (await response.json()) as Record<string, { name?: string; categories?: string[]; tags?: string[]; authors?: string[] }>;
        const seen = new Set(filtered.map((m) => m.id));
        for (const [slug, asset] of Object.entries(data)) {
          const externalId = `polyhaven-${slug}`;
          if (seen.has(externalId) || filtered.length >= catalog.length + 8) continue;
          filtered = [
            ...filtered,
            {
              id: externalId,
              title: asset.name || slug,
              category: "other",
              glbUrl: `https://dl.polyhaven.org/file/ph-assets/Models/gltf/${slug}/${slug}.glb`,
              tags: [...(asset.categories ?? []), ...(asset.tags ?? [])].slice(0, 8),
              description: "CC0 model from Poly Haven.",
              license: "CC0-1.0",
              author: (asset.authors ?? []).join(", "),
              source: "polyhaven",
            },
          ];
        }
      }
    } catch {
      // ignore external errors
    }
  }

  res.json({
    models: filtered,
    total: filtered.length,
    query: q,
    category,
    sources: Array.from(new Set(filtered.map((m) => m.source ?? "warehouse"))),
  });
});

modelsRouter.get("/stream", async (req, res) => {
  const rawUrl = typeof req.query.url === "string" ? req.query.url : "";
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (!rawUrl) {
    res.status(400).json({ error: "Missing url query parameter" });
    return;
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    res.status(400).json({ error: "Invalid url parameter" });
    return;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    res.status(400).json({ error: "Only http(s) URLs are supported" });
    return;
  }
  if (!/\.glb(?:\?|$)/i.test(parsed.pathname + parsed.search)) {
    res.status(400).json({ error: "Only .glb model files can be streamed" });
    return;
  }
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])/i.test(parsed.hostname)) {
    res.status(403).json({ error: "Private/loopback URLs are not allowed" });
    return;
  }

  try {
    const cfg = envConfig();
    const headers: Record<string, string> = { Accept: "model/gltf-binary,*/*" };
    if (cfg.token && parsed.hostname === "raw.githubusercontent.com" && parsed.pathname.startsWith(`/${cfg.repo}/`)) {
      headers.Authorization = `Bearer ${cfg.token}`;
    }
    const upstream = await fetch(parsed.toString(), { headers });
    if (!upstream.ok || !upstream.body) {
      res.status(upstream.status === 404 ? 404 : 502).json({ error: `Model origin returned ${upstream.status}` });
      return;
    }

    res.setHeader("Content-Type", "model/gltf-binary");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Type");
    res.setHeader("Cache-Control", "public, max-age=86400");

    // Stream the upstream body as a buffer (Node 18+ fetch supports ReadableStream).
    const arrayBuffer = await upstream.arrayBuffer();
    res.send(Buffer.from(arrayBuffer));
  } catch {
    res.status(502).json({ error: "Unable to reach the model origin" });
  }
});

/* -------------------------------------------------------------------------- */
/*  Admin router — /api/admin/models (RBAC)                                   */
/* -------------------------------------------------------------------------- */

export const adminModelsRouter = Router();
adminModelsRouter.use(requireAdmin);

const modelInputSchema = z.object({
  title: z.string().min(1).max(160),
  category: z.string().min(1).max(40).default("architecture"),
  glbUrl: z.string().min(1).max(2000),
  thumbnailUrl: z.string().max(2000).optional(),
  description: z.string().max(2000).optional(),
  tags: z.array(z.string().max(60)).optional(),
  floorHeights: z.array(z.number().min(-50).max(500)).optional(),
  parts: z.array(z.string().max(120)).optional(),
  pivots: z
    .record(
      z.string().max(80),
      z.object({ x: z.number(), y: z.number(), z: z.number() }),
    )
    .optional(),
  license: z.string().max(60).optional(),
  author: z.string().max(160).optional(),
});

function serializeRow(row: {
  id: string;
  title: string;
  category: string;
  glbUrl: string;
  thumbnailUrl: string | null;
  description: string;
  tags: unknown;
  floorHeights: unknown;
  parts: unknown;
  pivots?: unknown;
  license: string;
  author: string;
  sizeBytes: number | null;
  source: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    glbUrl: row.glbUrl,
    thumbnailUrl: row.thumbnailUrl,
    description: row.description,
    tags: asStringArray(row.tags),
    floorHeights: asNumberArray(row.floorHeights),
    parts: asStringArray(row.parts),
    pivots: row.pivots && typeof row.pivots === "object" && !Array.isArray(row.pivots) ? row.pivots : {},
    license: row.license,
    author: row.author,
    sizeBytes: row.sizeBytes,
    source: row.source,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

adminModelsRouter.get("/", async (_req, res) => {
  const rows = await prisma.warehouseModel.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  res.json({ models: rows.map(serializeRow), total: rows.length });
});

adminModelsRouter.post("/", async (req, res) => {
  const parsed = modelInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const data = parsed.data;
  const row = await prisma.warehouseModel.create({
    data: {
      title: cleanText(data.title, 160),
      category: cleanText(data.category, 40).toLowerCase() || "architecture",
      glbUrl: cleanText(data.glbUrl, 2000),
      thumbnailUrl: data.thumbnailUrl ? cleanText(data.thumbnailUrl, 2000) : null,
      description: cleanText(data.description, 2000),
      tags: data.tags ?? [],
      floorHeights: data.floorHeights ?? [],
      parts: data.parts ?? [],
      pivots: data.pivots ?? {},
      license: cleanText(data.license, 60) || "CC0-1.0",
      author: cleanText(data.author, 160),
      source: "warehouse",
      createdBy: req.user!.id,
    },
  });
  catalogCache = null;
  res.status(201).json({ model: serializeRow(row) });
});

adminModelsRouter.patch("/:id", async (req, res) => {
  const existing = await prisma.warehouseModel.findUnique({ where: { id: req.params.id } });
  if (!existing) {
    res.status(404).json({ error: "Model not found" });
    return;
  }
  const parsed = modelInputSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const data = parsed.data;
  const row = await prisma.warehouseModel.update({
    where: { id: existing.id },
    data: {
      ...(data.title !== undefined ? { title: cleanText(data.title, 160) } : {}),
      ...(data.category !== undefined ? { category: cleanText(data.category, 40).toLowerCase() || "architecture" } : {}),
      ...(data.glbUrl !== undefined ? { glbUrl: cleanText(data.glbUrl, 2000) } : {}),
      ...(data.thumbnailUrl !== undefined ? { thumbnailUrl: data.thumbnailUrl ? cleanText(data.thumbnailUrl, 2000) : null } : {}),
      ...(data.description !== undefined ? { description: cleanText(data.description, 2000) } : {}),
      ...(data.tags !== undefined ? { tags: data.tags } : {}),
      ...(data.floorHeights !== undefined ? { floorHeights: data.floorHeights } : {}),
      ...(data.parts !== undefined ? { parts: data.parts } : {}),
      ...(data.pivots !== undefined ? { pivots: data.pivots } : {}),
      ...(data.license !== undefined ? { license: cleanText(data.license, 60) || "CC0-1.0" } : {}),
      ...(data.author !== undefined ? { author: cleanText(data.author, 160) } : {}),
    },
  });
  catalogCache = null;
  res.json({ model: serializeRow(row) });
});

adminModelsRouter.delete("/:id", async (req, res) => {
  const existing = await prisma.warehouseModel.findUnique({ where: { id: req.params.id } });
  if (!existing) {
    res.status(404).json({ error: "Model not found" });
    return;
  }
  await prisma.warehouseModel.delete({ where: { id: existing.id } });
  catalogCache = null;
  res.json({ deleted: true });
});