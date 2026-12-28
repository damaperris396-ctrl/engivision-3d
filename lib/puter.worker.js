/**
 * Roomify — Puter Serverless Worker router.
 *
 * Deploy this file from https://puter.com (or `puter worker deploy lib/puter.worker.js roomify-api`),
 * then set `VITE_PUTER_WORKER_URL=https://<your-worker>.puter.work` in the app.
 *
 * Every handler validates that a Puter user is present (`user.puter`) so
 * requests only run on the signed-in user's behalf, and every response
 * includes permissive CORS headers so the SPA can call the worker from any
 * origin.
 */

const PROJECT_PREFIX = "roomify_project_";
const PROJECT_INDEX_KEY = "roomify_projects_index";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

/* -------------------------------------------------------------------------- */
/*  Response helpers                                                          */
/* -------------------------------------------------------------------------- */

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  });
}

function errorResponse(message, status = 400) {
  return jsonResponse({ error: message }, status);
}

function projectKey(id) {
  return `${PROJECT_PREFIX}${id}`;
}

/* -------------------------------------------------------------------------- */
/*  Validation & normalization                                                */
/* -------------------------------------------------------------------------- */

function normalizeProject(raw) {
  if (!raw || typeof raw !== "object") return null;

  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const sourceImage = typeof raw.sourceImage === "string" ? raw.sourceImage : "";

  if (!id || !name || !sourceImage) return null;

  return {
    id,
    name,
    sourceImage,
    renderedImage:
      typeof raw.renderedImage === "string" && raw.renderedImage.length > 0
        ? raw.renderedImage
        : undefined,
    timestamp:
      typeof raw.timestamp === "number" && Number.isFinite(raw.timestamp)
        ? raw.timestamp
        : Date.now(),
    ownerId: typeof raw.ownerId === "string" ? raw.ownerId : undefined,
    username: typeof raw.username === "string" ? raw.username : undefined,
    isPublic: raw.isPublic === true,
    isFeatured: raw.isFeatured === true,
  };
}

function isAuthorized(user) {
  return Boolean(user && user.puter && user.puter.kv);
}

/* -------------------------------------------------------------------------- */
/*  CORS preflight                                                            */
/* -------------------------------------------------------------------------- */

router.options("/*", async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
});

/* -------------------------------------------------------------------------- */
/*  POST /api/projects/save                                                   */
/* -------------------------------------------------------------------------- */

router.post("/api/projects/save", async ({ request, user }) => {
  if (!isAuthorized(user)) return errorResponse("Authentication required", 401);

  let payload;
  try {
    payload = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400);
  }

  const candidate = payload && payload.project ? payload.project : payload;
  const project = normalizeProject(candidate);
  if (!project) {
    return errorResponse("Project requires id, name, and sourceImage", 400);
  }

  // Attach the authenticated user's identity when the payload did not.
  const owner = user.username || user.uuid;
  const enriched = {
    ...project,
    ownerId: project.ownerId || user.uuid || undefined,
    username: project.username || user.username || owner || undefined,
  };

  await user.puter.kv.set(projectKey(enriched.id), enriched);

  // Maintain a lightweight index so list endpoints can enumerate ids.
  try {
    const index = (await user.puter.kv.get(PROJECT_INDEX_KEY)) || [];
    const ids = Array.isArray(index) ? index.filter((id) => typeof id === "string") : [];
    if (!ids.includes(enriched.id)) {
      ids.unshift(enriched.id);
      await user.puter.kv.set(PROJECT_INDEX_KEY, ids);
    }
  } catch (error) {
    console.warn("Roomify worker: unable to update project index", error);
  }

  return jsonResponse({ saved: true, id: enriched.id, project: enriched });
});

/* -------------------------------------------------------------------------- */
/*  GET /api/projects/list                                                    */
/* -------------------------------------------------------------------------- */

router.get("/api/projects/list", async ({ request, user }) => {
  if (!isAuthorized(user)) return errorResponse("Authentication required", 401);

  const url = new URL(request.url);
  const ownerId = url.searchParams.get("ownerId");
  const publicOnly = url.searchParams.get("publicOnly") === "true";

  const projects = [];

  // Preferred path: read the index of ids and fetch each project.
  try {
    const index = await user.puter.kv.get(PROJECT_INDEX_KEY);
    if (Array.isArray(index)) {
      for (const id of index) {
        if (typeof id !== "string") continue;
        const project = normalizeProject(await user.puter.kv.get(projectKey(id)));
        if (project) projects.push(project);
      }
    }
  } catch (error) {
    console.warn("Roomify worker: index read failed, falling back to kv.list()", error);
  }

  // Fallback: use prefix listing when the index yielded nothing.
  if (projects.length === 0) {
    try {
      // kv.list() returns an array of keys (strings) for a prefix pattern, or
      // KVPair objects when `returnValues` is true. Handle both shapes.
      const listed = await user.puter.kv.list({ pattern: PROJECT_PREFIX, returnValues: true });
      const entries = Array.isArray(listed) ? listed : [];
      for (const entry of entries) {
        if (entry && typeof entry === "object" && "value" in entry) {
          const project = normalizeProject(entry.value);
          if (project) projects.push(project);
        } else if (typeof entry === "string") {
          const project = normalizeProject(await user.puter.kv.get(entry));
          if (project) projects.push(project);
        }
      }
    } catch (error) {
      console.warn("Roomify worker: kv.list() unavailable", error);
    }
  }

  const filtered = projects
    .filter((project) => (ownerId ? project.ownerId === ownerId : true))
    .filter((project) => (publicOnly ? project.isPublic : true))
    .sort((a, b) => b.timestamp - a.timestamp);

  return jsonResponse({ projects: filtered });
});

/* -------------------------------------------------------------------------- */
/*  GET /api/projects/get?id=...                                              */
/* -------------------------------------------------------------------------- */

router.get("/api/projects/get", async ({ request, user }) => {
  if (!isAuthorized(user)) return errorResponse("Authentication required", 401);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return errorResponse("Missing required 'id' query parameter", 400);

  const project = normalizeProject(await user.puter.kv.get(projectKey(id)));
  if (!project) return errorResponse("Project not found", 404);

  return jsonResponse({ project });
});

/* -------------------------------------------------------------------------- */
/*  DELETE /api/projects/delete?id=...  (or JSON body: { id })                */
/* -------------------------------------------------------------------------- */

router.delete("/api/projects/delete", async ({ request, user }) => {
  if (!isAuthorized(user)) return errorResponse("Authentication required", 401);

  let id = new URL(request.url).searchParams.get("id");
  if (!id) {
    try {
      const body = await request.json();
      if (body && typeof body.id === "string") id = body.id;
    } catch {
      // No JSON body — fall through to the missing-id error below.
    }
  }

  if (!id) return errorResponse("Missing required 'id'", 400);

  const key = projectKey(id);
  await user.puter.kv.del(key);

  try {
    const index = await user.puter.kv.get(PROJECT_INDEX_KEY);
    if (Array.isArray(index)) {
      const next = index.filter((entry) => entry !== id);
      await user.puter.kv.set(PROJECT_INDEX_KEY, next);
    }
  } catch (error) {
    console.warn("Roomify worker: unable to prune project index", error);
  }

  return jsonResponse({ deleted: true, id });
});

/* -------------------------------------------------------------------------- */
/*  POST /api/projects/toggle-visibility                                      */
/* -------------------------------------------------------------------------- */

router.post("/api/projects/toggle-visibility", async ({ request, user }) => {
  if (!isAuthorized(user)) return errorResponse("Authentication required", 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400);
  }

  const id = body && typeof body.id === "string" ? body.id : "";
  if (!id) return errorResponse("Missing required 'id'", 400);

  const key = projectKey(id);
  const existing = normalizeProject(await user.puter.kv.get(key));
  if (!existing) return errorResponse("Project not found", 404);

  const isPublic =
    typeof body.isPublic === "boolean" ? body.isPublic : !existing.isPublic;
  const isFeatured =
    typeof body.isFeatured === "boolean" ? body.isFeatured : existing.isFeatured === true;

  const updated = { ...existing, isPublic, isFeatured };

  // Publishing automatically clears the featured flag if the design is private.
  if (!updated.isPublic) updated.isFeatured = false;

  await user.puter.kv.set(key, updated);

  return jsonResponse({ saved: true, id, project: updated });
});

/* -------------------------------------------------------------------------- */
/*  Health check                                                              */
/* -------------------------------------------------------------------------- */

router.get("/api/health", async ({ user }) => {
  return jsonResponse({
    ok: true,
    service: "roomify-api",
    authenticated: isAuthorized(user),
    timestamp: Date.now(),
  });
});
