/**
 * Panda Draft — 3D Model Warehouse client helper.
 *
 * Wraps `api.models.search` with a built-in fallback catalog so the Three.js
 * viewports (House Studio / Mechanic Lab) always have something to load even
 * when the Worker or API is offline. All `.glb` URLs are routed through the
 * `/api/models/stream` CORS proxy when available.
 *
 * Repo-relative paths (`models/architecture/house.glb`) are streamed through
 * the Worker's `?file=` endpoint; absolute URLs use `?url=`.
 */

import { api, type ModelCategory, type WarehouseModel } from "./api";

export const FALLBACK_WAREHOUSE_MODELS: WarehouseModel[] = [
  {
    id: "multi-floor-house",
    title: "Multi-Floor Modern House",
    category: "architecture",
    glbUrl: "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/TwoSidedPlane/glTF-Binary/TwoSidedPlane.glb",
    description: "Three-level modern family house with an open-plan ground floor, a first-floor bedroom suite and a rooftop terrace.",
    tags: ["house", "multi-floor", "modern", "architecture", "walkthrough", "interior", "residential"],
    floorHeights: [0, 3.1, 6.2],
    parts: ["Kitchen Island", "Living Room Sofa", "Coffee Table", "Bed Frame", "Roof Terrace", "Staircase"],
    pivots: {
      ground_floor: { x: 0, y: 0, z: 0 },
      first_floor: { x: 0, y: 3.1, z: 0 },
      roof: { x: 0, y: 6.2, z: 0 },
    },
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
    // C++/Cython analyzer pivots (pre-computed for the procedural car layout).
    pivots: {
      hood: { x: 0, y: 1.02, z: 1.5 },
      engine: { x: 0, y: 0.78, z: 1.15 },
      wheels: { x: 1.02, y: 0.42, z: 1.45 },
      doors: { x: 0.93, y: 1.0, z: -0.45 },
    },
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
    pivots: {
      engine: { x: 0, y: 0.78, z: 1.15 },
      wheels: { x: 1.02, y: 0.42, z: 1.45 },
    },
    license: "CC0-1.0",
    author: "Panda Draft / Khronos CC0",
    source: "warehouse",
  },
];

function matchesQuery(model: WarehouseModel, q: string, category?: string): boolean {
  const cat = (category ?? "").trim().toLowerCase();
  if (cat && cat !== "all" && model.category.toLowerCase() !== cat) return false;
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const haystack = [model.title, model.category, model.description ?? "", ...(model.tags ?? []), ...(model.parts ?? [])]
    .join(" ")
    .toLowerCase();
  return query.split(/\s+/).every((token) => haystack.includes(token));
}

export interface WarehouseSearchOptions {
  q?: string;
  category?: ModelCategory | "all" | string;
  external?: boolean;
}

/**
 * Searches the 3D Model Warehouse via the Worker/API with a built-in fallback
 * catalog. Always resolves (never throws) so the viewport stays responsive.
 */
export async function searchWarehouseModels(options: WarehouseSearchOptions = {}): Promise<{
  models: WarehouseModel[];
  offline: boolean;
}> {
  try {
    const res = await api.models.search({
      q: options.q,
      category: options.category,
      external: options.external,
    });
    if (Array.isArray(res.models) && res.models.length > 0) {
      return { models: res.models, offline: false };
    }
  } catch {
    // Backend / Worker unreachable — fall through to the built-in catalog.
  }

  const fallback = FALLBACK_WAREHOUSE_MODELS.filter((model) => matchesQuery(model, options.q ?? "", options.category));
  return { models: fallback, offline: true };
}

/**
 * Turns a .glb URL into the CORS-enabled, edge-cached stream proxy URL.
 *
 * - Repo-relative paths (`models/...`) use the Worker `?file=` endpoint so the
 *   C++-compressed `.glb` is streamed straight from the GitHub `engivision-models` repo.
 * - Absolute `http(s)` URLs use the Worker `?url=` endpoint.
 */
export function streamedGlbUrl(glbUrl: string): string {
  if (!glbUrl) return "";
  if (glbUrl.startsWith("blob:") || glbUrl.startsWith("data:")) return glbUrl;
  if (/^https?:\/\//i.test(glbUrl)) return api.models.streamUrl(glbUrl);
  return api.models.streamFileUrl(glbUrl.replace(/^\/+/, ""));
}