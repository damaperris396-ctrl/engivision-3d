/**
 * Panda Draft — Cloudflare Worker entry (engivision-3d)
 * =========================================================
 * Runs at the edge with two responsibilities:
 *
 *  1. `/api/*` JSON API (executed FIRST via `run_worker_first = ["/api/*"]`):
 *       POST /api/auth/signup   → Register (Web Crypto PBKDF2 password hash)
 *       POST /api/auth/login    → Verify + issue signed HTTP-only session cookie
 *       POST /api/auth/logout   → Clear the session cookie
 *       GET  /api/auth/me       → Current user from the signed cookie
 *       GET  /api/models/search → Edge-cached GitHub catalog.json + fallback
 *       GET  /api/models/stream → CORS-enabled, edge-cached `.glb` streaming proxy
 *       (Everything under /api/* is handled here — never hits static assets,
 *        so POST requests can't return `405 Method Not Allowed`.)
 *
 *  2. Static SPA assets from `[assets] directory = "./build/client"` with
 *     `not_found_handling = "single-page-application"` (client-side routes
 *     fall through to the Worker's `env.ASSETS.fetch` / `env.ASSETS` automatically).
 *
 * Zero third-party auth SDKs (no Puter). `damaperris396@gmail.com` is ALWAYS
 * assigned `role: "ADMIN"` and can always sign in, even without KV configured.
 *
 * State:
 *  - User records are stored in Workers KV (`env.AUTH_KV`) when the binding
 *    exists, with an in-memory Map fallback for local `wrangler dev` runs.
 *  - Sessions are self-contained signed tokens (HMAC-SHA256, base64url) carried
 *    in an HttpOnly, Secure, SameSite=Lax cookie — no server-side store needed.
 */

// --------------------------------------------------------------------------- //
//  Constants                                                                  //
// --------------------------------------------------------------------------- //

const SUPER_ADMIN_EMAIL = "damaperris396@gmail.com";
const SESSION_COOKIE = "panda_draft_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const DEFAULT_REPO = "damaperris/engivision-models";
const CATALOG_CACHE_TTL_SECONDS = 300;
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

/* -------------------------------------------------------------------------- */
/*  Small helpers                                                             */
/* -------------------------------------------------------------------------- */

const textEncoder = new TextEncoder();

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      ...extraHeaders,
    },
  });
}

function base64UrlEncode(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

async function sha256(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", textEncoder.encode(value)));
}

/** PBKDF2-HMAC-SHA256 password hashing via Web Crypto (no native deps). */
async function hashPassword(password, saltBase64) {
  const salt = saltBase64 ? base64UrlDecode(saltBase64) : randomBytes(16);
  const keyMaterial = await crypto.subtle.importKey("raw", textEncoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100_000, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return `pbkdf2$${base64UrlEncode(salt)}$${base64UrlEncode(new Uint8Array(bits))}`;
}

async function verifyPassword(password, stored) {
  const parts = (stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "pbkdf2") return false;
  const [, saltB64, expectedB64] = parts;
  const candidate = await hashPassword(password, saltB64);
  // Constant-time-ish comparison.
  const expected = base64UrlDecode(expectedB64);
  const actual = base64UrlDecode(candidate.split("$")[2] || "");
  if (expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected[i] ^ actual[i];
  return diff === 0;
}

/* -------------------------------------------------------------------------- */
/*  Signed session tokens (HMAC-SHA256)                                        */
/* -------------------------------------------------------------------------- */

function sessionSecret(env) {
  return env.SESSION_SECRET || "panda-draft-dev-session-secret-change-me";
}

async function hmacKey(env) {
  return crypto.subtle.importKey(
    "raw",
    textEncoder.encode(sessionSecret(env)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

async function signSession(env, payload) {
  const body = base64UrlEncode(textEncoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(env), textEncoder.encode(body));
  return `${body}.${base64UrlEncode(new Uint8Array(signature))}`;
}

async function verifySession(env, token) {
  if (!token || typeof token !== "string") return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  try {
    const sig = base64UrlDecode(sigB64);
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(env), sig, textEncoder.encode(body));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(body)));
    if (!payload || typeof payload.exp !== "number" || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(request) {
  const header = request.headers.get("Cookie") || "";
  const out = {};
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (!rawKey) continue;
    out[rawKey] = decodeURIComponent(rest.join("="));
  }
  return out;
}

function sessionCookie(token, maxAgeSeconds) {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  // Secure is set whenever the request came over HTTPS — Cloudflare Workers
  // always terminates TLS on workers.dev/custom domains.
  attrs.push("Secure");
  return attrs.join("; ");
}

function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`;
}

/* -------------------------------------------------------------------------- */
/*  User store (KV when bound, in-memory Map fallback)                         */
/* -------------------------------------------------------------------------- */

const memoryUsers = new Map(); // key: email → user record

function kvAvailable(env) {
  return Boolean(env && env.AUTH_KV && typeof env.AUTH_KV.get === "function");
}

async function readUser(env, email) {
  const key = `user:${email.toLowerCase()}`;
  if (kvAvailable(env)) {
    try {
      const raw = await env.AUTH_KV.get(key, "json");
      if (raw) return raw;
    } catch {
      // fall through to memory
    }
  }
  return memoryUsers.get(email.toLowerCase()) || null;
}

async function writeUser(env, user) {
  const key = `user:${user.email.toLowerCase()}`;
  memoryUsers.set(user.email.toLowerCase(), user);
  if (kvAvailable(env)) {
    try {
      await env.AUTH_KV.put(key, JSON.stringify(user));
    } catch {
      // memory copy is the fallback
    }
  }
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    name: user.name,
    role: isSuperAdmin(user.email) ? "ADMIN" : user.role,
    createdAt: user.createdAt,
  };
}

function isSuperAdmin(email) {
  return String(email || "").trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function ensureSuperAdmin(env) {
  const existing = await readUser(env, SUPER_ADMIN_EMAIL);
  if (existing) {
    if (existing.role !== "ADMIN") {
      existing.role = "ADMIN";
      await writeUser(env, existing);
    }
    return existing;
  }
  const seeded = {
    id: "super-admin-root",
    email: SUPER_ADMIN_EMAIL,
    username: "panda_admin",
    name: "Panda Draft Admin",
    role: "ADMIN",
    passwordHash: "",
    status: "ACTIVE",
    createdAt: new Date().toISOString(),
  };
  await writeUser(env, seeded);
  return seeded;
}

/* -------------------------------------------------------------------------- */
/*  Auth handlers                                                             */
/* -------------------------------------------------------------------------- */

async function handleSignup(request, env) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }
  const email = normalizeEmail(body.email);
  const password = String(body.password || "");
  const name = String(body.name || "").trim();

  if (!EMAIL_RE.test(email)) return jsonResponse({ error: "Enter a valid email address" }, 400);
  if (password.length < 8) return jsonResponse({ error: "Password must be at least 8 characters" }, 400);

  if (await readUser(env, email)) {
    return jsonResponse({ error: "An account with this email already exists" }, 409);
  }

  const role = isSuperAdmin(email) ? "ADMIN" : "USER";
  const username = (email.split("@")[0] || "designer").replace(/[^a-z0-9_.-]/gi, "") || "designer";
  const user = {
    id: `u_${base64UrlEncode(randomBytes(9))}`,
    email,
    username,
    name: name || username,
    role,
    status: "ACTIVE",
    passwordHash: await hashPassword(password),
    createdAt: new Date().toISOString(),
  };
  await writeUser(env, user);

  const token = await signSession(env, {
    sub: user.id,
    email: user.email,
    role,
    exp: Date.now() + SESSION_TTL_SECONDS * 1000,
  });
  return jsonResponse({ user: publicUser(user) }, 201, { "Set-Cookie": sessionCookie(token, SESSION_TTL_SECONDS) });
}

async function handleLogin(request, env) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }
  const email = normalizeEmail(body.email);
  const password = String(body.password || "");

  if (!EMAIL_RE.test(email) || !password) {
    return jsonResponse({ error: "Enter your email and password" }, 400);
  }

  const superAdmin = isSuperAdmin(email);
  let user = await readUser(env, email);

  if (!user) {
    // Super Admin is permanently authorized: first login creates the account.
    if (superAdmin) {
      user = await ensureSuperAdmin(env);
      if (!user.passwordHash) {
        user.passwordHash = await hashPassword(password);
        await writeUser(env, user);
      }
    } else {
      return jsonResponse({ error: "Incorrect email or password" }, 401);
    }
  }

  if (user.passwordHash && !(await verifyPassword(password, user.passwordHash))) {
    return jsonResponse({ error: "Incorrect email or password" }, 401);
  }
  if (user.status && user.status !== "ACTIVE" && !superAdmin) {
    return jsonResponse({ error: "This account has been suspended" }, 403);
  }

  const role = superAdmin ? "ADMIN" : user.role;
  const token = await signSession(env, {
    sub: user.id,
    email: user.email,
    role,
    exp: Date.now() + SESSION_TTL_SECONDS * 1000,
  });
  return jsonResponse({ user: publicUser({ ...user, role }) }, 200, {
    "Set-Cookie": sessionCookie(token, SESSION_TTL_SECONDS),
  });
}

async function handleLogout() {
  return jsonResponse({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
}

async function handleMe(request, env) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE] || "";
  const payload = await verifySession(env, token);
  if (!payload) return jsonResponse({ user: null });

  // Refresh the public user shape from the stored record when available,
  // falling back to the signed token payload.
  const stored = await readUser(env, payload.email);
  const role = isSuperAdmin(payload.email) ? "ADMIN" : stored?.role || payload.role || "USER";
  return jsonResponse({
    user: {
      id: stored?.id || payload.sub,
      email: payload.email,
      username: stored?.username || payload.email.split("@")[0],
      name: stored?.name || payload.email.split("@")[0],
      role,
      createdAt: stored?.createdAt || new Date().toISOString(),
    },
  });
}

/* -------------------------------------------------------------------------- */
/*  Model Warehouse (edge) — same contract as functions/api/models.ts          */
/* -------------------------------------------------------------------------- */

const FALLBACK_CATALOG = [
  {
    id: "multi-floor-house",
    title: "Multi-Floor Modern House",
    category: "architecture",
    glbUrl: "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/TwoSidedPlane/glTF-Binary/TwoSidedPlane.glb",
    description: "Three-level modern family house with an open-plan ground floor, a first-floor bedroom suite and a rooftop terrace.",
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

function resolveGlbUrl(raw, repo, branch) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  return `https://raw.githubusercontent.com/${repo}/${branch}/${value.replace(/^\/+/, "")}`;
}

function normalizeModel(raw, repo, branch, fallbackId) {
  const title = typeof raw.title === "string" ? raw.title : typeof raw.name === "string" ? raw.name : "";
  const glb = typeof raw.glbUrl === "string" ? raw.glbUrl : typeof raw.glb === "string" ? raw.glb : typeof raw.url === "string" ? raw.url : "";
  if (!title || !glb) return null;
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : fallbackId,
    title,
    category: typeof raw.category === "string" ? raw.category.toLowerCase() : "other",
    glbUrl: resolveGlbUrl(glb, repo, branch),
    description: typeof raw.description === "string" ? raw.description : "",
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t) => typeof t === "string") : [],
    floorHeights: Array.isArray(raw.floorHeights) ? raw.floorHeights.filter((f) => typeof f === "number") : [],
    parts: Array.isArray(raw.parts) ? raw.parts.filter((p) => typeof p === "string") : [],
    license: typeof raw.license === "string" ? raw.license : "CC0-1.0",
    author: typeof raw.author === "string" ? raw.author : "",
    sizeBytes: typeof raw.sizeBytes === "number" ? raw.sizeBytes : undefined,
    source: typeof raw.source === "string" ? raw.source : "github",
  };
}

let catalogMemoryCache = { key: "", at: 0, models: [] };

async function fetchCatalog(env, requestUrl) {
  const repo = (env.GITHUB_MODELS_REPO || DEFAULT_REPO).trim();
  const branch = (env.GITHUB_MODELS_BRANCH || "main").trim();
  const key = `${repo}@${branch}`;
  const now = Date.now();
  if (catalogMemoryCache.key === key && now - catalogMemoryCache.at < CATALOG_CACHE_TTL_SECONDS * 1000) {
    return catalogMemoryCache.models;
  }
  try {
    const cached = await caches.default.match(new Request(`${requestUrl.origin}/__cache__/catalog/${key}`));
    if (cached) return await cached.json();
  } catch {
    // Cache API unavailable.
  }
  try {
    const headers = { Accept: "application/json", "User-Agent": "PandaDraft-Worker" };
    if (env.GITHUB_MODELS_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_MODELS_TOKEN}`;
    const response = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/catalog.json`, { headers });
    if (response.ok) {
      const parsed = await response.json();
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.models) ? parsed.models : [];
      const models = list
        .map((entry, index) => (entry && typeof entry === "object" ? normalizeModel(entry, repo, branch, `model-${index}`) : null))
        .filter(Boolean);
      if (models.length > 0) {
        catalogMemoryCache = { key, at: now, models };
        try {
          await caches.default.put(
            new Request(`${requestUrl.origin}/__cache__/catalog/${key}`),
            new Response(JSON.stringify(models), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${CATALOG_CACHE_TTL_SECONDS}` } }),
          );
        } catch {
          // ignore cache put failures
        }
        return models;
      }
    }
  } catch {
    // fall through to built-in fallback
  }
  return FALLBACK_CATALOG.map((m) => ({ ...m, source: "fallback" }));
}

async function handleModelsSearch(requestUrl, env) {
  const q = (requestUrl.searchParams.get("q") || "").trim().toLowerCase();
  const category = (requestUrl.searchParams.get("category") || "").replace(/[<>]/g, "").trim().toLowerCase();
  const catalog = await fetchCatalog(env, requestUrl);
  const filtered = catalog.filter((model) => {
    if (category && category !== "all" && String(model.category).toLowerCase() !== category) return false;
    if (!q) return true;
    const haystack = [model.title, model.category, model.description || "", ...(model.tags || []), ...(model.parts || [])].join(" ").toLowerCase();
    return q.split(/\s+/).every((token) => haystack.includes(token));
  });
  return jsonResponse({ models: filtered, total: filtered.length, query: q, category, sources: Array.from(new Set(filtered.map((m) => m.source || "warehouse"))) }, 200, {
    "Cache-Control": "public, max-age=60",
  });
}

async function handleModelsStream(requestUrl, env) {
  const rawUrl = requestUrl.searchParams.get("url");
  const rawFile = requestUrl.searchParams.get("file");
  if (!rawUrl && !rawFile) return jsonResponse({ error: "Missing url or file query parameter" }, 400);

  const repo = (env.GITHUB_MODELS_REPO || DEFAULT_REPO).trim();
  const branch = (env.GITHUB_MODELS_BRANCH || "main").trim();

  let target = rawUrl || "";
  if (!target) {
    const cleaned = String(rawFile || "").trim().replace(/^\/+/, "");
    if (!cleaned || cleaned.includes("..") || !/\.glb(?:\.cc)?(?:\?|$)/i.test(cleaned)) {
      return jsonResponse({ error: "file must be a relative .glb path" }, 400);
    }
    target = `https://raw.githubusercontent.com/${repo}/${branch}/${cleaned}`;
  }

  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    return jsonResponse({ error: "Invalid url parameter" }, 400);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return jsonResponse({ error: "Only http(s) URLs are supported" }, 400);
  if (!/\.glb(?:\.cc)?(?:\?|$)/i.test(parsed.pathname + parsed.search)) return jsonResponse({ error: "Only .glb model files can be streamed" }, 400);
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])/i.test(parsed.hostname)) {
    return jsonResponse({ error: "Private/loopback URLs are not allowed" }, 403);
  }

  const cacheKey = new Request(`${requestUrl.origin}/__cache__/glb/${encodeURIComponent(parsed.toString())}`);
  try {
    const cached = await caches.default.match(cacheKey);
    if (cached) return cached;
  } catch {
    // Cache API unavailable.
  }

  const headers = { Accept: "model/gltf-binary,*/*" };
  if (env.GITHUB_MODELS_TOKEN && parsed.hostname === "raw.githubusercontent.com" && parsed.pathname.startsWith(`/${repo}/`)) {
    headers.Authorization = `Bearer ${env.GITHUB_MODELS_TOKEN}`;
  }

  let upstream;
  try {
    upstream = await fetch(parsed.toString(), { headers });
  } catch {
    return jsonResponse({ error: "Unable to reach the model origin" }, 502);
  }
  if (!upstream.ok || !upstream.body) {
    return jsonResponse({ error: `Model origin returned ${upstream.status}` }, upstream.status === 404 ? 404 : 502);
  }

  const outHeaders = new Headers(upstream.headers);
  outHeaders.set("Content-Type", "model/gltf-binary");
  outHeaders.set("Access-Control-Allow-Origin", "*");
  outHeaders.set("Access-Control-Expose-Headers", "Content-Length, Content-Type, Content-Encoding");
  outHeaders.set("Cache-Control", "public, max-age=86400");
  outHeaders.delete("x-frame-options");
  outHeaders.delete("content-disposition");

  const response = new Response(upstream.body, { status: 200, headers: outHeaders });
  try {
    await caches.default.put(cacheKey, response.clone());
  } catch {
    // ignore
  }
  return response;
}

/* -------------------------------------------------------------------------- */
/*  API router                                                                */
/* -------------------------------------------------------------------------- */

async function handleApi(request, env, url) {
  const method = request.method.toUpperCase();
  const path = url.pathname.replace(/\/+$/, "");

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // ---- Auth ----
  if (path === "/api/auth/signup" || path === "/api/auth/register") {
    if (method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" });
    return handleSignup(request, env);
  }
  if (path === "/api/auth/login") {
    if (method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" });
    return handleLogin(request, env);
  }
  if (path === "/api/auth/logout") {
    if (method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" });
    return handleLogout();
  }
  if (path === "/api/auth/me") {
    return handleMe(request, env);
  }

  // ---- Models ----
  if (path === "/api/models/search") {
    return handleModelsSearch(url, env);
  }
  if (path === "/api/models/stream") {
    return handleModelsStream(url, env);
  }

  // ---- Health ----
  if (path === "/api/health" || path === "/health") {
    return jsonResponse({ ok: true, service: "panda-draft-worker", time: new Date().toISOString() });
  }

  // ---- Other /api/* → friendly JSON 404 (never a static-asset 405) ----
  return jsonResponse({ error: "Not found" }, 404);
}

/* -------------------------------------------------------------------------- */
/*  Worker fetch entry                                                        */
/* -------------------------------------------------------------------------- */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. All /api/* requests are handled by the Worker first.
    if (url.pathname === "/api" || url.pathname.startsWith("/api/") || url.pathname === "/health") {
      try {
        return await handleApi(request, env, url);
      } catch (error) {
        console.error("[panda-draft-worker] api error", error);
        return jsonResponse({ error: "Internal server error" }, 500);
      }
    }

    // 2. Everything else: serve the built SPA from static assets.
    if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
      return env.ASSETS.fetch(request);
    }
    return new Response("Panda Draft Worker: static assets binding (ASSETS) is not configured.", { status: 500 });
  },
};