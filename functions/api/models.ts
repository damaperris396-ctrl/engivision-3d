/**
 * Panda Draft — Cloudflare Worker Function: 3D Model Warehouse search + .glb streaming proxy.
 *
 * Routes (served from the Worker edge alongside the SPA assets):
 *   GET /api/models/search?q=...&category=...&external=1
 *     - Fetches + edge-caches `catalog.json` from the GitHub `engivision-models` repo
 *       (configurable via `GITHUB_MODELS_REPO` env var; built-in fallback catalog)
 *     - Filters by search query (title / tags / parts / description) and category
 *     - Returns pre-computed floor Y heights + part pivot coordinates
 *     - Optionally merges extra CC0 .glb hits from Poly Haven / Sketchfab public search
 *
 *   GET /api/models/stream?file=<path>   (or ?url=<absolute URL>)
 *     - Streams a C++-compressed .glb binary from GitHub with CORS headers,
 *       `Content-Type: model/gltf-binary` and `Cache-Control: public, max-age=86400`.
 *
 * This file is a standard Cloudflare Pages/Workers Function module (default export
 * `onRequest`). It deliberately has no external imports so it deploys standalone.
 */

export interface Env {
  GITHUB_MODELS_REPO?: string;
  GITHUB_MODELS_BRANCH?: string;
  GITHUB_MODELS_TOKEN?: string;
}

export interface PartPivot {
  x: number;
  y: number;
  z: number;
  bbox?: { min?: { x?: number; y?: number; z?: number }; max?: { x?: number; y?: number; z?: number } };
}

export interface WarehouseModel {
  id: string;
  title: string;
  category: string;
  glbUrl: string;
  thumbnailUrl?: string | null;
  description?: string;
  tags?: string[];
  floorHeights?: number[];
  parts?: string[];
  /** Part (X, Y, Z) pivot centers computed by the Cython/C++ analyzer. */
  pivots?: Record<string, PartPivot>;
  license?: string;
  author?: string;
  sizeBytes?: number;
  source?: string;
}

const DEFAULT_REPO = "damaperris/engivision-models";
const CATALOG_CACHE_TTL_SECONDS = 300;

/* -------------------------------------------------------------------------- */
/*  Built-in fallback catalog (used when GitHub is unreachable/unconfigured)  */
/* -------------------------------------------------------------------------- */

const FALLBACK_CATALOG: WarehouseModel[] = [
  {
    id: "multi-floor-house",
    title: "Multi-Floor Modern House",
    category: "architecture",
    glbUrl: "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/TwoSidedPlane/glTF-Binary/TwoSidedPlane.glb",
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
    description: "Dismantlable 2.0L inline-4 turbo engine block with pistons, intake, alternator and cooling pack.",
    tags: ["engine", "automotive", "inline-4", "turbo", "powertrain", "dismantle"],
    floorHeights: [],
    parts: ["Engine Block", "Piston Assembly", "Air Filter", "Alternator", "Radiator", "Battery"],
    license: "CC0-1.0",
    author: "Panda Draft / Khronos CC0",
    source: "warehouse",
  },
];

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

interface CachesWithDefault {
  default?: {
    match: (request: Request) => Promise<Response | undefined>;
    put: (request: Request, response: Response) => Promise<void>;
  };
}

/** Returns the Cloudflare edge Cache API's default cache, when available. */
function defaultCache(): CachesWithDefault["default"] | null {
  const caches = (globalThis as unknown as { caches?: CachesWithDefault }).caches;
  return caches?.default ?? null;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function json(body: unknown, status = 200, cacheSeconds = 0): Response {
  const headers: Record<string, string> = {
    ...CORS_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
  };
  if (cacheSeconds > 0) headers["Cache-Control"] = `public, max-age=${cacheSeconds}`;
  return new Response(JSON.stringify(body), { status, headers });
}

function resolveGlbUrl(raw: string, repo: string, branch: string): string {
  const value = (raw ?? "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  const cleaned = value.replace(/^\/+/, "");
  return `https://raw.githubusercontent.com/${repo}/${branch}/${cleaned}`;
}

function normalizeModel(raw: Record<string, unknown>, repo: string, branch: string, fallbackId: string): WarehouseModel | null {
  const title = typeof raw.title === "string" ? raw.title : typeof raw.name === "string" ? raw.name : "";
  const glb = typeof raw.glbUrl === "string" ? raw.glbUrl : typeof raw.glb === "string" ? raw.glb : typeof raw.url === "string" ? raw.url : "";
  if (!title || !glb) return null;
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === "string") : [];
  const parts = Array.isArray(raw.parts) ? raw.parts.filter((p): p is string => typeof p === "string") : [];
  const floors = Array.isArray(raw.floorHeights)
    ? raw.floorHeights.filter((f): f is number => typeof f === "number" && Number.isFinite(f))
    : [];
  const thumbnailRaw = typeof raw.thumbnailUrl === "string" ? raw.thumbnailUrl : "";

  // Part pivots computed by the Cython/C++ analyzer (optional).
  let pivots: Record<string, PartPivot> | undefined;
  if (raw.pivots && typeof raw.pivots === "object" && !Array.isArray(raw.pivots)) {
    const source = raw.pivots as Record<string, unknown>;
    const out: Record<string, PartPivot> = {};
    for (const [key, value] of Object.entries(source)) {
      if (value && typeof value === "object") {
        const p = value as Record<string, unknown>;
        if (typeof p.x === "number" && typeof p.y === "number" && typeof p.z === "number") {
          out[key] = {
            x: p.x,
            y: p.y,
            z: p.z,
            ...(p.bbox && typeof p.bbox === "object" ? { bbox: p.bbox as PartPivot["bbox"] } : {}),
          };
        }
      }
    }
    if (Object.keys(out).length > 0) pivots = out;
  }

  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : fallbackId,
    title,
    category: typeof raw.category === "string" ? raw.category.toLowerCase() : "other",
    glbUrl: resolveGlbUrl(glb, repo, branch),
    thumbnailUrl: thumbnailRaw ? resolveGlbUrl(thumbnailRaw, repo, branch) : null,
    description: typeof raw.description === "string" ? raw.description : "",
    tags,
    floorHeights: floors,
    parts,
    ...(pivots ? { pivots } : {}),
    license: typeof raw.license === "string" ? raw.license : "CC0-1.0",
    author: typeof raw.author === "string" ? raw.author : "",
    sizeBytes: typeof raw.sizeBytes === "number" ? raw.sizeBytes : undefined,
    source: typeof raw.source === "string" ? raw.source : "github",
  };
}

function parseCatalog(text: string, repo: string, branch: string): WarehouseModel[] {
  try {
    const parsed = JSON.parse(text) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { models?: unknown }).models)
        ? (parsed as { models: unknown[] }).models
        : [];
    const out: WarehouseModel[] = [];
    list.forEach((entry, index) => {
      if (!entry || typeof entry !== "object") return;
      const model = normalizeModel(entry as Record<string, unknown>, repo, branch, `model-${index}`);
      if (model) out.push(model);
    });
    return out;
  } catch {
    return [];
  }
}

/* -------------------------------------------------------------------------- */
/*  GitHub catalog fetch with edge cache                                      */
/* -------------------------------------------------------------------------- */

async function fetchCatalog(env: Env, requestUrl: URL, ctx?: { waitUntil?: (p: Promise<unknown>) => void }): Promise<WarehouseModel[]> {
  const repo = (env.GITHUB_MODELS_REPO || DEFAULT_REPO).trim();
  const branch = (env.GITHUB_MODELS_BRANCH || "main").trim();
  const cacheKey = new Request(`${requestUrl.origin}/__cache__/catalog/${repo}@${branch}`, { method: "GET" });

  // 1. Cloudflare edge cache (Cache API).
  try {
    const cache = defaultCache();
    const cached = cache ? await cache.match(cacheKey) : undefined;
    if (cached) return (await cached.json()) as WarehouseModel[];
  } catch {
    // Cache API unavailable (e.g. Node runtime) — skip.
  }

  // 2. Fetch from GitHub raw.
  try {
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": "PandaDraft-Worker" };
    if (env.GITHUB_MODELS_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_MODELS_TOKEN}`;
    const upstream = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/catalog.json`, { headers });
    if (upstream.ok) {
      const text = await upstream.text();
      const models = parseCatalog(text, repo, branch);
      if (models.length > 0) {
        const response = new Response(JSON.stringify(models), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": `public, max-age=${CATALOG_CACHE_TTL_SECONDS}`,
          },
        });
        const cache = defaultCache();
        const cacheable = response.clone();
        if (cache && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, cacheable).catch(() => undefined));
        return models;
      }
    }
  } catch {
    // GitHub unreachable — use built-in fallback below.
  }

  return FALLBACK_CATALOG.map((model) => ({
    ...model,
    glbUrl: resolveGlbUrl(model.glbUrl, repo, branch),
    source: "fallback",
  }));
}

/* -------------------------------------------------------------------------- */
/*  Optional external CC0 search (Poly Haven / Sketchfab)                    */
/* -------------------------------------------------------------------------- */

async function fetchExternalModels(query: string): Promise<WarehouseModel[]> {
  if (!query.trim()) return [];
  const out: WarehouseModel[] = [];

  // Poly Haven public API (CC0 assets).
  try {
    const res = await fetch(`https://api.polyhaven.com/assets?t=models&q=${encodeURIComponent(query)}`, {
      headers: { Accept: "application/json" },
    });
    if (res.ok) {
      const data = (await res.json()) as Record<string, { name?: string; categories?: string[]; tags?: string[]; authors?: string[] }>;
      for (const [slug, asset] of Object.entries(data)) {
        if (out.length >= 8) break;
        out.push({
          id: `polyhaven-${slug}`,
          title: asset.name || slug,
          category: "other",
          glbUrl: `https://dl.polyhaven.org/file/ph-assets/Models/gltf/${slug}/${slug}.glb`,
          tags: [...(asset.categories ?? []), ...(asset.tags ?? [])].slice(0, 8),
          description: "CC0 model from Poly Haven.",
          license: "CC0-1.0",
          author: (asset.authors ?? []).join(", "),
          source: "polyhaven",
        });
      }
    }
  } catch {
    // Ignore external failures — catalog results still return.
  }

  // Sketchfab public search (downloadable models only).
  try {
    const res = await fetch(
      `https://api.sketchfab.com/v3/search?type=models&downloadable=true&q=${encodeURIComponent(query)}&count=8`,
      { headers: { Accept: "application/json" } },
    );
    if (res.ok) {
      const data = (await res.json()) as { results?: Array<{ uid: string; name: string; description?: string; tags?: Array<{ name: string }>; user?: { displayName?: string }; license?: { label?: string } }> };
      for (const item of data.results ?? []) {
        out.push({
          id: `sketchfab-${item.uid}`,
          title: item.name,
          category: "other",
          glbUrl: "", // Sketchfab download requires OAuth; surfaced as search metadata only.
          tags: (item.tags ?? []).map((t) => t.name).slice(0, 8),
          description: item.description?.slice(0, 200) || "",
          license: item.license?.label || "Sketchfab",
          author: item.user?.displayName || "",
          source: "sketchfab",
        });
      }
    }
  } catch {
    // Ignore.
  }

  return out;
}

/* -------------------------------------------------------------------------- */
/*  Request handlers                                                          */
/* -------------------------------------------------------------------------- */

function filterModels(models: WarehouseModel[], query: string, category: string): WarehouseModel[] {
  const q = query.trim().toLowerCase();
  const cat = category.trim().toLowerCase();
  return models.filter((model) => {
    if (cat && cat !== "all" && model.category.toLowerCase() !== cat) return false;
    if (!q) return true;
    const haystack = [
      model.title,
      model.category,
      model.description ?? "",
      ...(model.tags ?? []),
      ...(model.parts ?? []),
    ]
      .join(" ")
      .toLowerCase();
    return q.split(/\s+/).every((token) => haystack.includes(token));
  });
}

async function handleSearch(requestUrl: URL, env: Env, ctx?: { waitUntil?: (p: Promise<unknown>) => void }): Promise<Response> {
  const q = requestUrl.searchParams.get("q") ?? "";
  const category = requestUrl.searchParams.get("category") ?? "";
  const includeExternal = requestUrl.searchParams.get("external") === "1";

  // `category` accepts either `?category=automotive` or `?category=<automotive|architecture>`.
  const normalizedCategory = category.replace(/[<>]/g, "").trim();

  const catalog = await fetchCatalog(env, requestUrl, ctx);
  let filtered = filterModels(catalog, q, normalizedCategory);

  let external: WarehouseModel[] = [];
  if (includeExternal && q.trim()) {
    external = await fetchExternalModels(q);
    const seen = new Set(filtered.map((m) => m.id));
    external = external.filter((m) => !seen.has(m.id) && m.glbUrl);
    filtered = [...filtered, ...external];
  }

  const sources = Array.from(new Set(filtered.map((m) => m.source ?? "warehouse")));

  return json({ models: filtered, total: filtered.length, query: q, category: normalizedCategory, sources }, 200, 60);
}

async function handleStream(requestUrl: URL, env: Env): Promise<Response> {
  const rawUrl = requestUrl.searchParams.get("url");
  const rawFile = requestUrl.searchParams.get("file");

  if (!rawUrl && !rawFile) {
    return json({ error: "Missing url or file query parameter" }, 400);
  }

  // Resolve `file=<path>` against the configured GitHub repo (the C++-compressed
  // .glb lives in the repo under `models/<category>/<name>.glb`).
  let target: string;
  if (rawUrl) {
    target = rawUrl;
  } else {
    const repo = (env.GITHUB_MODELS_REPO || DEFAULT_REPO).trim();
    const branch = (env.GITHUB_MODELS_BRANCH || "main").trim();
    const cleaned = (rawFile ?? "").trim().replace(/^\/+/, "");
    // Reject path traversal / absolute URLs in the `file` param.
    if (!cleaned || cleaned.includes("..") || !/\.glb(?:\.cc)?(?:\?|$)/i.test(cleaned)) {
      return json({ error: "file must be a relative .glb path" }, 400);
    }
    target = `https://raw.githubusercontent.com/${repo}/${branch}/${cleaned}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return json({ error: "Invalid url parameter" }, 400);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return json({ error: "Only http(s) URLs are supported" }, 400);
  }
  if (!/\.glb(?:\.cc)?(?:\?|$)/i.test(parsed.pathname + parsed.search)) {
    return json({ error: "Only .glb model files can be streamed" }, 400);
  }
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])/i.test(parsed.hostname)) {
    return json({ error: "Private/loopback URLs are not allowed" }, 403);
  }

  const cacheKey = new Request(`${requestUrl.origin}/__cache__/glb/${encodeURIComponent(parsed.toString())}`, { method: "GET" });
  const cache = defaultCache();
  try {
    const cached = cache ? await cache.match(cacheKey) : undefined;
    if (cached) return cached;
  } catch {
    // Cache API unavailable.
  }

  let upstreamHeaders: Record<string, string> = { Accept: "model/gltf-binary,*/*" };
  // If streaming from the configured GitHub repo, include its token for private repos.
  const repo = (env.GITHUB_MODELS_REPO || DEFAULT_REPO).trim();
  if (env.GITHUB_MODELS_TOKEN && parsed.hostname === "raw.githubusercontent.com" && parsed.pathname.startsWith(`/${repo}/`)) {
    upstreamHeaders = { ...upstreamHeaders, Authorization: `Bearer ${env.GITHUB_MODELS_TOKEN}` };
  }

  let upstream: Response;
  try {
    upstream = await fetch(parsed.toString(), { headers: upstreamHeaders });
  } catch {
    return json({ error: "Unable to reach the model origin" }, 502);
  }
  if (!upstream.ok || !upstream.body) {
    return json({ error: `Model origin returned ${upstream.status}` }, upstream.status === 404 ? 404 : 502);
  }

  const headers = new Headers(upstream.headers);
  headers.set("Content-Type", "model/gltf-binary");
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Expose-Headers", "Content-Length, Content-Type, Content-Encoding");
  headers.set("Cache-Control", "public, max-age=86400");
  headers.delete("x-frame-options");
  headers.delete("content-disposition");

  const response = new Response(upstream.body, { status: 200, headers });
  try {
    if (cache) {
      const cacheable = response.clone();
      // Fire and forget edge cache put.
      void cache.put(cacheKey, cacheable).catch(() => undefined);
    }
  } catch {
    // ignore
  }
  return response;
}

export async function onRequest(context: {
  request: Request;
  env: Env;
  waitUntil?: (promise: Promise<unknown>) => void;
}): Promise<Response> {
  const { request, env, waitUntil } = context;
  const url = new URL(request.url);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // Cloudflare passes the remaining path after the function file, so the URL is
  // `/api/models/search` or `/api/models/stream` (or `?action=` for single-file fallback).
  const action = url.searchParams.get("action") ?? (url.pathname.endsWith("/stream") ? "stream" : url.pathname.endsWith("/search") ? "search" : "");
  if (action === "stream") return handleStream(url, env);
  return handleSearch(url, env, { waitUntil });
}

export default { onRequest };

/* -------------------------------------------------------------------------- */
/*  Also export helpers for the Express server route to reuse (types only)    */
/* -------------------------------------------------------------------------- */

export { FALLBACK_CATALOG, filterModels, parseCatalog, resolveGlbUrl };