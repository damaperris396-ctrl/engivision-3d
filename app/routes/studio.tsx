import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Html, Lightformer, PerspectiveCamera } from "@react-three/drei";
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { Suspense } from "react";
import {
  Aperture,
  Building2,
  ChevronDown,
  Compass,
  Eye,
  Hand,
  Layers,
  Loader2,
  Move,
  Search,
  Sparkles,
  Box as BoxIcon,
} from "lucide-react";

import Navbar from "../../components/Navbar";
import Button from "../../components/ui/Button";
import PandaLogo from "../../components/PandaLogo";
import { CAMERA_ANGLES, type CameraAngleId } from "../lib/photoreal";
import { searchWarehouseModels, streamedGlbUrl } from "../lib/warehouse.client";
import { loadCompressedGlb } from "../lib/gltf-loader.client";
import type { WarehouseModel } from "../lib/api";

export function meta() {
  return [{ title: "3D House Walkthrough Game Viewport — Panda Draft" }];
}

/* -------------------------------------------------------------------------- */
/*  Floor plan levels for the Architecture Mode                               */
/* -------------------------------------------------------------------------- */

interface FloorLevel {
  id: string;
  label: string;
  y: number;
  /** Player spawn offset on this floor. */
  spawn: [number, number, number];
}

const DEFAULT_FLOORS: FloorLevel[] = [
  { id: "ground", label: "Ground Floor", y: 0, spawn: [0, 1.55, 2.2] },
  { id: "first", label: "1st Floor", y: 3.1, spawn: [0, 1.55 + 3.1, -1.8] },
  { id: "rooftop", label: "Rooftop", y: 6.2, spawn: [0, 1.55 + 6.2, 0] },
];

const WALL_H = 2.8;
const ROOM_SIZE = { x: 8, z: 6 };

/* -------------------------------------------------------------------------- */
/*  Fallback procedural multi-floor house (used when no .glb is loaded)       */
/* -------------------------------------------------------------------------- */

interface ArchitecturalPart {
  id: string;
  name: string;
  position: [number, number, number];
  args: [number, number, number];
  color: string;
  metalness?: number;
  roughness?: number;
  emissive?: string;
  kind?: "floor" | "wall" | "furniture" | "fixture";
}

/** Returns the procedural surface list for a given floor (offset by y). */
function buildFloorSurfaces(floorIndex: number, y: number): ArchitecturalPart[] {
  const surfaces: ArchitecturalPart[] = [];
  // Floor + ceiling slab for the level.
  surfaces.push({ id: `floor-${floorIndex}`, name: "Floor Slab", position: [0, y - 0.05, 0], args: [ROOM_SIZE.x, 0.1, ROOM_SIZE.z], color: "#9c6b3f", metalness: 0.05, roughness: 0.55, kind: "floor" });
  if (floorIndex < DEFAULT_FLOORS.length - 1) {
    surfaces.push({ id: `ceiling-${floorIndex}`, name: "Ceiling Slab", position: [0, y + WALL_H, 0], args: [ROOM_SIZE.x, 0.1, ROOM_SIZE.z], color: "#e9e4da", metalness: 0.02, roughness: 0.9, kind: "floor" });
  }
  // Perimeter walls for this level.
  surfaces.push({ id: `wall-n-${floorIndex}`, name: "North Wall", position: [0, y + WALL_H / 2, -ROOM_SIZE.z / 2], args: [ROOM_SIZE.x, WALL_H, 0.16], color: "#e9e4da", roughness: 0.9, kind: "wall" });
  surfaces.push({ id: `wall-s-${floorIndex}`, name: "South Wall", position: [0, y + WALL_H / 2, ROOM_SIZE.z / 2], args: [ROOM_SIZE.x, WALL_H, 0.16], color: "#e9e4da", roughness: 0.9, kind: "wall" });
  surfaces.push({ id: `wall-w-${floorIndex}`, name: "West Wall", position: [-ROOM_SIZE.x / 2, y + WALL_H / 2, 0], args: [0.16, WALL_H, ROOM_SIZE.z], color: "#e9e4da", roughness: 0.9, kind: "wall" });
  surfaces.push({ id: `wall-e-${floorIndex}`, name: "East Wall", position: [ROOM_SIZE.x / 2, y + WALL_H / 2, 0], args: [0.16, WALL_H, ROOM_SIZE.z], color: "#e9e4da", roughness: 0.9, kind: "wall" });

  if (floorIndex === 0) {
    // Ground floor: kitchen island, sink, sofa, coffee table
    surfaces.push({ id: "island", name: "Kitchen Island", position: [0, y + 0.45, 0.6], args: [2.2, 0.9, 0.9], color: "#8f9296", roughness: 0.85, kind: "furniture" });
    surfaces.push({ id: "island-top", name: "Island Countertop", position: [0, y + 0.94, 0.6], args: [2.3, 0.04, 1.0], color: "#d7dee6", metalness: 0.95, roughness: 0.18, kind: "fixture" });
    surfaces.push({ id: "sink", name: "Kitchen Sink", position: [-0.5, y + 0.88, 0.6], args: [0.45, 0.18, 0.4], color: "#c0c7cf", metalness: 0.9, roughness: 0.25, kind: "fixture" });
    surfaces.push({ id: "sofa-base", name: "Sofa", position: [-2.2, y + 0.35, -1.2], args: [2.2, 0.45, 0.95], color: "#8b8378", roughness: 0.85, kind: "furniture" });
    surfaces.push({ id: "sofa-back", name: "Sofa Backrest", position: [-2.2, y + 0.72, -1.62], args: [2.2, 0.55, 0.22], color: "#8b8378", roughness: 0.85, kind: "furniture" });
    surfaces.push({ id: "coffee-table", name: "Coffee Table", position: [-2.2, y + 0.3, 0.2], args: [1.2, 0.08, 0.6], color: "#9c6b3f", roughness: 0.55, kind: "furniture" });
  } else if (floorIndex === 1) {
    // First floor: bed + mattress + desk
    surfaces.push({ id: "bed-frame", name: "Bed Frame", position: [2.4, y + 0.25, -1.7], args: [1.8, 0.32, 2.1], color: "#9c6b3f", roughness: 0.55, kind: "furniture" });
    surfaces.push({ id: "bed-mattress", name: "Bed Mattress", position: [2.4, y + 0.55, -1.7], args: [1.7, 0.3, 2.0], color: "#f4efe5", roughness: 0.9, kind: "furniture" });
    surfaces.push({ id: "desk", name: "Study Desk", position: [-2.6, y + 0.72, -1.8], args: [1.6, 0.06, 0.7], color: "#9c6b3f", roughness: 0.55, kind: "furniture" });
    surfaces.push({ id: "stairs", name: "Staircase", position: [0, y + 1.2, 2.2], args: [0.9, 0.2, 2.4], color: "#8f9296", roughness: 0.85, kind: "furniture" });
  } else {
    // Rooftop terrace
    surfaces.push({ id: "terrace-railing-n", name: "Roof Railing North", position: [0, y + 0.6, -ROOM_SIZE.z / 2 + 0.1], args: [ROOM_SIZE.x, 1.1, 0.06], color: "#cfd6de", metalness: 0.6, roughness: 0.3, kind: "fixture" });
    surfaces.push({ id: "terrace-railing-s", name: "Roof Railing South", position: [0, y + 0.6, ROOM_SIZE.z / 2 - 0.1], args: [ROOM_SIZE.x, 1.1, 0.06], color: "#cfd6de", metalness: 0.6, roughness: 0.3, kind: "fixture" });
    surfaces.push({ id: "terrace-planter", name: "Roof Planter", position: [2.4, y + 0.35, 1.6], args: [1.2, 0.6, 0.6], color: "#6b8f71", roughness: 0.9, kind: "furniture" });
  }
  return surfaces;
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function HouseStudio() {
  const [mounted, setMounted] = useState(false);
  const [angle, setAngle] = useState<CameraAngleId>("eye");
  const [handheld, setHandheld] = useState(true);
  const [walkMode, setWalkMode] = useState(true);
  const [floorIndex, setFloorIndex] = useState(0);
  const [crouch, setCrouch] = useState(false);
  const [xray, setXray] = useState(false);
  const [cameraLabel, setCameraLabel] = useState("Eye-Level FPV");

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<WarehouseModel[]>([]);
  const [searching, setSearching] = useState(false);
  const [offlineCatalog, setOfflineCatalog] = useState(false);
  const [selectedModel, setSelectedModel] = useState<WarehouseModel | null>(null);
  const [glbLoading, setGlbLoading] = useState(false);

  useEffect(() => setMounted(true), []);

  // Initial warehouse search (architecture models).
  const runSearch = useCallback(async (q: string) => {
    setSearching(true);
    try {
      const res = await searchWarehouseModels({ q, category: "architecture" });
      setResults(res.models);
      setOfflineCatalog(res.offline);
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    void runSearch("");
  }, [runSearch]);

  const floors = useMemo(() => {
    const heights = selectedModel?.floorHeights;
    if (Array.isArray(heights) && heights.length >= 2) {
      return heights.map((y, i) => ({
        id: `floor-${i}`,
        label: i === 0 ? "Ground Floor" : i === heights.length - 1 ? "Rooftop" : `${i === 1 ? "1st" : `${i}th`} Floor`,
        y,
        spawn: [0, 1.55 + y, i === 1 ? -1.8 : 2.2] as [number, number, number],
      }));
    }
    return DEFAULT_FLOORS;
  }, [selectedModel]);

  const activeFloor = floors[Math.min(floorIndex, floors.length - 1)] ?? floors[0]!;

  useEffect(() => {
    setFloorIndex((i) => Math.min(i, floors.length - 1));
  }, [floors.length]);

  const applyPreset = (id: CameraAngleId) => {
    setAngle(id);
    const p = CAMERA_ANGLES.find((a) => a.id === id);
    if (p) setCameraLabel(p.label);
  };

  const keys = useRef<Record<string, boolean>>({});
  // External jump target when the user clicks a floor button.
  const jumpRef = useRef<{ position: THREE.Vector3; lookAt: THREE.Vector3 } | null>(null);

  const goToFloor = (index: number) => {
    setFloorIndex(index);
    const f = floors[Math.min(index, floors.length - 1)] ?? floors[0]!;
    jumpRef.current = {
      position: new THREE.Vector3(f.spawn[0], f.spawn[1], f.spawn[2]),
      lookAt: new THREE.Vector3(0, f.y + 1.2, 0),
    };
  };

  const loadGlbModel = (model: WarehouseModel) => {
    setSelectedModel(model);
    setGlbLoading(true);
    setFloorIndex(0);
    window.setTimeout(() => setGlbLoading(false), 600);
  };

  const useProceduralHouse = () => {
    setSelectedModel(null);
    setFloorIndex(0);
  };

  return (
    <div className="graph-paper min-h-dvh">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="micro-label text-brand">Interactive 3D Game Viewport</p>
            <h1 className="heading-tight mt-2 flex items-center gap-2 text-3xl font-semibold text-ink">
              <Building2 className="size-7 text-brand" aria-hidden="true" />
              Architecture Mode — Multi-Floor Walkthrough
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
              WASD + mouse look (or the virtual touch joystick on mobile) to walk the house with gravity and floor
              collision. Press <kbd className="rounded border border-line bg-white px-1.5 text-[11px]">C</kbd> to crouch-inspect
              under sinks and counters, and jump between floors with the switcher HUD.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/mechanic" className="inline-flex">
              <Button variant="outline" size="md">
                Automotive Mode →
              </Button>
            </Link>
            <Button variant="outline" size="md" onClick={useProceduralHouse} leftIcon={<Sparkles className="size-4" aria-hidden="true" />}>
              Procedural House
            </Button>
          </div>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_360px]">
          <section className="studio-card overflow-hidden">
            <div className="relative">
              {mounted ? (
                <HouseCanvas
                  angle={angle}
                  handheld={handheld}
                  walkMode={walkMode}
                  crouch={crouch}
                  xray={xray}
                  keysRef={keys}
                  floorY={activeFloor.y}
                  jumpRef={jumpRef}
                  glbUrl={selectedModel ? streamedGlbUrl(selectedModel.glbUrl) : null}
                  glbModel={selectedModel}
                  onSelectPart={() => undefined}
                />
              ) : (
                <div className="flex h-[600px] flex-col items-center justify-center gap-3 text-sm text-ink-muted">
                  <PandaLogo size={44} showWordmark={false} />
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading 3D walkthrough…
                  </span>
                </div>
              )}

              {/* Top-left: camera preset pill */}
              <span className="status-pill absolute left-4 top-4 border-transparent bg-white/90 text-ink shadow-sm backdrop-blur">
                <Aperture className="size-3" aria-hidden="true" /> {cameraLabel}
              </span>
              {handheld ? (
                <span className="status-pill absolute right-4 top-4 border-transparent bg-ink/85 text-white shadow-sm backdrop-blur">
                  <Hand className="size-3" aria-hidden="true" /> Handheld
                </span>
              ) : null}
              {crouch ? (
                <span className="status-pill absolute left-4 top-12 border-transparent bg-brand text-white shadow-sm backdrop-blur">
                  <Eye className="size-3" aria-hidden="true" /> Crouch Inspect
                </span>
              ) : null}
              {glbLoading ? (
                <span className="status-pill absolute right-4 top-12 border-transparent bg-brand/90 text-white shadow-sm backdrop-blur">
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" /> Loading .glb stream…
                </span>
              ) : null}

              {/* Floor switcher HUD */}
              <div className="absolute inset-x-0 bottom-4 flex justify-center px-4">
                <div className="pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-white/15 bg-ink/80 p-1.5 text-white shadow-xl backdrop-blur-md">
                  <span className="pl-2 pr-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">
                    <Layers className="inline size-3.5" aria-hidden="true" /> Floor
                  </span>
                  {floors.map((floor, i) => {
                    const active = i === floorIndex;
                    return (
                      <button
                        key={floor.id}
                        type="button"
                        onClick={() => goToFloor(i)}
                        aria-pressed={active}
                        className={[
                          "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold studio-transition",
                          active ? "bg-brand text-white shadow-sm" : "text-white/75 hover:bg-white/10 hover:text-white",
                        ].join(" ")}
                      >
                        <span className={["size-1.5 rounded-full", active ? "bg-white" : "bg-white/40"].join(" ")} />
                        {floor.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Virtual touch joystick for mobile */}
              <TouchJoystick keysRef={keys} />
            </div>

            {/* Camera + mode toolbar */}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-line bg-workspace px-4 py-3">
              <Aperture className="mr-1 size-4 text-ink-muted" aria-hidden="true" />
              {CAMERA_ANGLES.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className={[
                    "inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold studio-transition",
                    angle === preset.id ? "bg-brand text-white shadow-sm" : "text-ink-muted hover:bg-white hover:text-ink",
                  ].join(" ")}
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setWalkMode((v) => !v)}
                aria-pressed={walkMode}
                className={[
                  "ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold studio-transition",
                  walkMode ? "bg-ink text-white" : "text-ink-muted hover:bg-white hover:text-ink",
                ].join(" ")}
              >
                <Move className="size-3.5" aria-hidden="true" /> WASD walk
              </button>
              <button
                type="button"
                onClick={() => setCrouch((v) => !v)}
                aria-pressed={crouch}
                className={[
                  "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold studio-transition",
                  crouch ? "bg-brand text-white" : "text-ink-muted hover:bg-white hover:text-ink",
                ].join(" ")}
              >
                <ChevronDown className="size-3.5" aria-hidden="true" /> Crouch (C)
              </button>
              <button
                type="button"
                onClick={() => setHandheld((v) => !v)}
                aria-pressed={handheld}
                className={[
                  "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold studio-transition",
                  handheld ? "bg-ink text-white" : "text-ink-muted hover:bg-white hover:text-ink",
                ].join(" ")}
              >
                <Hand className="size-3.5" aria-hidden="true" /> Handheld
              </button>
              <button
                type="button"
                onClick={() => setXray((v) => !v)}
                aria-pressed={xray}
                className={[
                  "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold studio-transition",
                  xray ? "bg-brand text-white" : "text-ink-muted hover:bg-white hover:text-ink",
                ].join(" ")}
              >
                <Eye className="size-3.5" aria-hidden="true" /> X-Ray
              </button>
            </div>
          </section>

          <aside className="space-y-4">
            <section className="studio-card p-5">
              <p className="micro-label text-brand">First-person controls</p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-ink-muted">
                <div className="rounded-lg border border-line bg-workspace p-2.5">
                  <p className="font-semibold text-ink">W A S D</p>
                  <p className="mt-0.5">Walk forward / strafe</p>
                </div>
                <div className="rounded-lg border border-line bg-workspace p-2.5">
                  <p className="font-semibold text-ink">Mouse drag</p>
                  <p className="mt-0.5">Look around 360°</p>
                </div>
                <div className="rounded-lg border border-line bg-workspace p-2.5">
                  <p className="font-semibold text-ink">C</p>
                  <p className="mt-0.5">Crouch inspect</p>
                </div>
                <div className="rounded-lg border border-line bg-workspace p-2.5">
                  <p className="font-semibold text-ink">Touch pad</p>
                  <p className="mt-0.5">Virtual joystick</p>
                </div>
              </div>
              <p className="mt-3 flex items-center gap-1.5 text-[11px] text-ink-faint">
                <Compass className="size-3.5" aria-hidden="true" /> Gravity + floor collision keeps you grounded on every level.
              </p>
            </section>

            {/* Warehouse search panel */}
            <section className="studio-card p-5">
              <p className="micro-label text-brand">3D Model Warehouse</p>
              <h2 className="heading-tight mt-1 flex items-center gap-1.5 text-base font-semibold text-ink">
                <BoxIcon className="size-4 text-brand" aria-hidden="true" /> Load a .glb house
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch(query);
                }}
                className="mt-3 flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search house, villa, glass…"
                    aria-label="Search the 3D Model Warehouse"
                    className="studio-input h-9 pl-9 text-xs"
                  />
                </div>
                <Button type="submit" variant="outline" size="sm" disabled={searching}>
                  {searching ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : "Search"}
                </Button>
              </form>
              {offlineCatalog ? (
                <p className="mt-2 rounded-lg border border-line bg-workspace px-2.5 py-1.5 text-[11px] text-ink-muted">
                  Worker offline — showing the built-in fallback catalog.
                </p>
              ) : null}
              <ul className="mt-3 max-h-[260px] space-y-2 overflow-y-auto pr-1">
                {results.map((model) => {
                  const active = selectedModel?.id === model.id;
                  return (
                    <li key={model.id}>
                      <button
                        type="button"
                        onClick={() => loadGlbModel(model)}
                        className={[
                          "w-full rounded-xl border p-3 text-left studio-transition",
                          active ? "border-brand bg-brand-soft" : "border-line bg-workspace hover:border-brand/40 hover:bg-white",
                        ].join(" ")}
                      >
                        <p className="truncate text-xs font-semibold text-ink">{model.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-ink-muted">{model.description}</p>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {(model.tags ?? []).slice(0, 4).map((tag) => (
                            <span key={tag} className="rounded-full border border-line bg-white px-1.5 py-0.5 text-[10px] text-ink-faint">
                              {tag}
                            </span>
                          ))}
                        </div>
                      </button>
                    </li>
                  );
                })}
                {!searching && results.length === 0 ? (
                  <li className="rounded-lg border border-line bg-workspace p-3 text-[11px] text-ink-muted">
                    No architecture models found. Try a different search or add entries in Admin → 3D Warehouse.
                  </li>
                ) : null}
              </ul>
            </section>

            <section className="studio-card p-5">
              <p className="micro-label text-brand">Active model</p>
              <p className="mt-1 text-sm font-semibold text-ink">
                {selectedModel ? selectedModel.title : "Procedural Multi-Floor House"}
              </p>
              <p className="mt-1 text-xs leading-5 text-ink-muted">
                {selectedModel
                  ? selectedModel.description || "Streamed from the GitHub-backed .glb warehouse."
                  : "A built-in three-level house with kitchen island, sofa, bedroom suite and rooftop terrace. Walk it with WASD."}
              </p>
              {selectedModel?.parts && selectedModel.parts.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {selectedModel.parts.map((part) => (
                    <span key={part} className="rounded-full border border-line bg-workspace px-2 py-0.5 text-[11px] text-ink-muted">
                      {part}
                    </span>
                  ))}
                </div>
              ) : null}
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Virtual touch joystick (mobile) — writes into the shared keys ref         */
/* -------------------------------------------------------------------------- */

function TouchJoystick({ keysRef }: { keysRef: React.RefObject<Record<string, boolean>> }) {
  const padRef = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const activeRef = useRef(false);

  const setKeysFromVector = useCallback(
    (dx: number, dy: number) => {
      const keys = keysRef.current ?? (keysRef.current = {});
      const deadzone = 0.25;
      keys["w"] = dy < -deadzone;
      keys["s"] = dy > deadzone;
      keys["a"] = dx < -deadzone;
      keys["d"] = dx > deadzone;
    },
    [keysRef],
  );

  const handleMove = useCallback(
    (clientX: number, clientY: number) => {
      const pad = padRef.current;
      if (!pad) return;
      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const max = rect.width / 2 - 18;
      const dx = Math.max(-max, Math.min(max, clientX - cx));
      const dy = Math.max(-max, Math.min(max, clientY - cy));
      setKnob({ x: dx, y: dy });
      setKeysFromVector(dx / max, dy / max);
    },
    [setKeysFromVector],
  );

  const handleEnd = useCallback(() => {
    activeRef.current = false;
    setKnob({ x: 0, y: 0 });
    setKeysFromVector(0, 0);
  }, [setKeysFromVector]);

  return (
    <div
      ref={padRef}
      role="application"
      aria-label="Virtual touch joystick — drag to walk"
      className="absolute bottom-18 left-4 hidden size-28 touch-none select-none items-center justify-center rounded-full border border-white/25 bg-ink/50 backdrop-blur-md md:flex lg:hidden"
      onPointerDown={(e) => {
        activeRef.current = true;
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        handleMove(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (activeRef.current) handleMove(e.clientX, e.clientY);
      }}
      onPointerUp={handleEnd}
      onPointerCancel={handleEnd}
      onPointerLeave={() => {
        if (activeRef.current) handleEnd();
      }}
    >
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] font-semibold uppercase tracking-wider text-white/40">
        Move
      </div>
      <div
        className="pointer-events-none absolute size-11 rounded-full border border-white/40 bg-white/80 shadow-lg"
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  R3F scene — photoreal game viewport                                       */
/* -------------------------------------------------------------------------- */

function HouseCanvas({
  angle,
  handheld,
  walkMode,
  crouch,
  xray,
  keysRef,
  floorY,
  jumpRef,
  glbUrl,
  glbModel,
  onSelectPart,
}: {
  angle: CameraAngleId;
  handheld: boolean;
  walkMode: boolean;
  crouch: boolean;
  xray: boolean;
  keysRef: React.RefObject<Record<string, boolean>>;
  floorY: number;
  jumpRef: React.MutableRefObject<{ position: THREE.Vector3; lookAt: THREE.Vector3 } | null>;
  glbUrl: string | null;
  glbModel: WarehouseModel | null;
  onSelectPart: (name: string) => void;
}) {
  // Keyboard listener for WASD/arrows/C.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      keysRef.current[e.key.toLowerCase()] = true;
    };
    const up = (e: KeyboardEvent) => {
      keysRef.current[e.key.toLowerCase()] = false;
    };
    const blur = () => {
      const keys = keysRef.current;
      for (const k of Object.keys(keys)) keys[k] = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [keysRef]);

  return (
    <div className="h-[600px] w-full">
      <Canvas
        shadows
        dpr={[1, Math.min(typeof window !== "undefined" ? window.devicePixelRatio : 1, 2)]}
        gl={{ antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
          gl.outputColorSpace = THREE.SRGBColorSpace;
        }}
      >
        <color attach="background" args={[xray ? "#05080d" : "#e7e2d8"]} />
        <fog attach="fog" args={[xray ? "#05080d" : "#e7e2d8", 12, 34]} />

        <PerspectiveCamera makeDefault position={[0, 1.55, 5.2]} fov={50} near={0.05} far={120} />

        <InteriorLights />
        <Environment resolution={256} frames={1}>
          <group rotation={[-Math.PI / 3, 0, 1]}>
            <Lightformer form="circle" intensity={4} color="#ffffff" scale={8} position={[0, 5, -9]} />
            <Lightformer form="rect" intensity={2.4} color="#ffe9cc" scale={[10, 2, 1]} position={[-5, 1, -1]} rotation-y={Math.PI / 2} />
            <Lightformer form="rect" intensity={2.4} color="#d6e8ff" scale={[10, 2, 1]} position={[10, 1, 0]} rotation-y={-Math.PI / 2} />
          </group>
        </Environment>

        {/* Reflective floor slab underneath the house */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, floorY - 0.12, 0]} receiveShadow>
          <planeGeometry args={[40, 40]} />
          <meshPhysicalMaterial color="#d8d2c6" roughness={0.35} metalness={0.15} clearcoat={0.4} envMapIntensity={0.8} />
        </mesh>
        <ContactShadows position={[0, floorY - 0.1, 0]} opacity={0.5} scale={16} blur={2.4} far={5} resolution={1024} color="#000000" />

        {/* Procedural multi-floor house geometry */}
        <ProceduralHouse xray={xray} />

        {/* Streamed .glb model when a warehouse entry is selected */}
        {glbUrl ? (
          <Suspense fallback={null}>
            <GlbModel url={glbUrl} xray={xray} onSelectPart={onSelectPart} />
          </Suspense>
        ) : null}

        <WalkCamera
          angle={angle}
          handheld={handheld}
          walkMode={walkMode}
          crouch={crouch}
          keysRef={keysRef}
          floorY={floorY}
          jumpRef={jumpRef}
        />

        <EffectComposer multisampling={4}>
          <Bloom intensity={0.4} luminanceThreshold={0.85} luminanceSmoothing={0.2} mipmapBlur />
          <Vignette eskil={false} offset={0.3} darkness={0.5} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>

        {/* Tiny hint of the loaded .glb in a floating label */}
        {glbModel ? (
          <Html position={[0, floorY + 3.2, 0]} center distanceFactor={10}>
            <span className="whitespace-nowrap rounded-full border border-white/20 bg-ink/85 px-2.5 py-1 text-[11px] font-semibold text-white shadow">
              {glbModel.title}
            </span>
          </Html>
        ) : null}
      </Canvas>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Procedural multi-floor house: renders all floors, highlights active one   */
/* -------------------------------------------------------------------------- */

function ProceduralHouse({ xray }: { xray: boolean }) {
  const allFloors = useMemo(
    () => [0, 1, 2].map((i) => buildFloorSurfaces(i, DEFAULT_FLOORS[i]?.y ?? i * 3.1)),
    [],
  );

  return (
    <group>
      {allFloors.flat().map((surface) => (
        <mesh key={surface.id} position={surface.position} castShadow receiveShadow>
          <boxGeometry args={surface.args} />
          <meshPhysicalMaterial
            color={xray ? "#7fd2ff" : surface.color}
            metalness={surface.metalness ?? 0.05}
            roughness={surface.roughness ?? 0.7}
            clearcoat={surface.metalness && surface.metalness > 0.6 ? 0.8 : 0.1}
            transparent={xray}
            opacity={xray ? 0.18 : 1}
            depthWrite={!xray}
            emissive={xray ? "#0a2a3a" : "#000000"}
            emissiveIntensity={xray ? 0.4 : 0}
          />
        </mesh>
      ))}
      {/* Warm pendant over the island */}
      <pointLight position={[0, 2.2, 0.6]} intensity={2.4} color="#fff1d0" distance={7} decay={2} />
      <mesh position={[0, 2.25, 0.6]}>
        <sphereGeometry args={[0.12, 16, 16]} />
        <meshStandardMaterial color="#fff5e0" emissive="#ffe6b0" emissiveIntensity={1.2} />
      </mesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Streamed .glb model — loads through GLTFLoader + DRACOLoader + Meshopt    */
/* -------------------------------------------------------------------------- */

function GlbModel({ url, xray, onSelectPart }: { url: string; xray: boolean; onSelectPart: (name: string) => void }) {
  const [scene, setScene] = useState<THREE.Group | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Eager load through the configured compressed loader (DRACO + Meshopt).
  useEffect(() => {
    let cancelled = false;
    setScene(null);
    setError(null);
    void loadCompressedGlb(url)
      .then((gltf) => {
        if (!cancelled) setScene(gltf.scene);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Unable to decode .glb model");
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const cloned = useMemo(() => (scene ? scene.clone(true) : null), [scene]);

  // Normalise scale so imported models fit the room footprint.
  useEffect(() => {
    if (!cloned) return;
    const box = new THREE.Box3().setFromObject(cloned);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const target = 5.5;
    const scale = target / maxDim;
    cloned.scale.setScalar(scale);
    box.setFromObject(cloned);
    const center = box.getCenter(new THREE.Vector3());
    cloned.position.set(-center.x, -box.min.y, -center.z);
  }, [cloned]);

  // Apply x-ray look via traversal.
  useEffect(() => {
    if (!cloned) return;
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
      if (mat && "transparent" in mat) {
        mat.transparent = xray;
        mat.opacity = xray ? 0.2 : 1;
        mat.depthWrite = !xray;
        if (xray) mat.emissive?.set("#0a2a3a");
      }
    });
  }, [cloned, xray]);

  // Dispose cloned geometries on unmount to free GPU resources.
  useEffect(() => {
    return () => {
      if (!cloned) return;
      cloned.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      });
    };
  }, [cloned]);

  if (error) {
    return (
      <Html position={[0, 1.2, 0]} center distanceFactor={10}>
        <span className="whitespace-nowrap rounded-full border border-danger/40 bg-danger/90 px-2.5 py-1 text-[11px] font-semibold text-white shadow">
          Unable to load model
        </span>
      </Html>
    );
  }

  if (!cloned) return null;

  return (
    <primitive
      object={cloned}
      position={[0, 0, 0]}
      onClick={(e: { stopPropagation: () => void; object: THREE.Object3D }) => {
        e.stopPropagation();
        const name = e.object.name || "Model Part";
        onSelectPart(name);
      }}
    />
  );
}

/* -------------------------------------------------------------------------- */
/*  Lighting                                                                  */
/* -------------------------------------------------------------------------- */

function InteriorLights() {
  return (
    <>
      <ambientLight intensity={0.5} color="#faf3e6" />
      <directionalLight position={[5, 7, 4]} intensity={2.6} color="#fff3df" castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} />
      <directionalLight position={[-4, 4, -3]} intensity={0.7} color="#d6e8ff" />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  Walk camera: WASD + mouse look + gravity + floor collision + crouch +     */
/*  floor jumper + handheld micro-shake                                       */
/* -------------------------------------------------------------------------- */

function WalkCamera({
  angle,
  handheld,
  walkMode,
  crouch,
  keysRef,
  floorY,
  jumpRef,
}: {
  angle: CameraAngleId;
  handheld: boolean;
  walkMode: boolean;
  crouch: boolean;
  keysRef: React.RefObject<Record<string, boolean>>;
  floorY: number;
  jumpRef: React.MutableRefObject<{ position: THREE.Vector3; lookAt: THREE.Vector3 } | null>;
}) {
  const { camera, gl } = useThree();
  const yawRef = useRef(0);
  const pitchRef = useRef(0);
  const velocityY = useRef(0);
  const draggingRef = useRef(false);
  const crouchSmooth = useRef(0);
  const initialized = useRef(false);

  // Mouse look (pointer drag on the canvas).
  useEffect(() => {
    const dom = gl.domElement;
    const onDown = () => {
      draggingRef.current = true;
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    const onMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      yawRef.current -= e.movementX * 0.0025;
      pitchRef.current = THREE.MathUtils.clamp(pitchRef.current - e.movementY * 0.0025, -Math.PI / 3, Math.PI / 3);
    };
    dom.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("mousemove", onMove);

    let lastTouchX = 0;
    let lastTouchY = 0;
    let touching = false;
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      touching = true;
      lastTouchX = t.clientX;
      lastTouchY = t.clientY;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!touching) return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - lastTouchX;
      const dy = t.clientY - lastTouchY;
      lastTouchX = t.clientX;
      lastTouchY = t.clientY;
      yawRef.current -= dx * 0.004;
      pitchRef.current = THREE.MathUtils.clamp(pitchRef.current - dy * 0.004, -Math.PI / 3, Math.PI / 3);
    };
    const onTouchEnd = () => {
      touching = false;
    };
    dom.addEventListener("touchstart", onTouchStart, { passive: true });
    dom.addEventListener("touchmove", onTouchMove, { passive: true });
    dom.addEventListener("touchend", onTouchEnd, { passive: true });

    return () => {
      dom.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("mousemove", onMove);
      dom.removeEventListener("touchstart", onTouchStart);
      dom.removeEventListener("touchmove", onTouchMove);
      dom.removeEventListener("touchend", onTouchEnd);
    };
  }, [gl]);

  // Initialise from the camera preset.
  useEffect(() => {
    const preset = CAMERA_ANGLES.find((a) => a.id === angle) ?? CAMERA_ANGLES[0]!;
    if (!initialized.current || !walkMode) {
      camera.position.set(...preset.position);
      camera.lookAt(...preset.target);
      const cam = camera as THREE.PerspectiveCamera;
      cam.fov = preset.fov;
      cam.updateProjectionMatrix();
      yawRef.current = Math.atan2(preset.position[0] - preset.target[0], preset.position[2] - preset.target[2]);
      pitchRef.current = 0;
      initialized.current = true;
    }
  }, [angle, camera, walkMode]);

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05);
    const keys = keysRef.current ?? {};

    // Floor jump transition (from the HUD switcher).
    if (jumpRef.current) {
      camera.position.lerp(jumpRef.current.position, Math.min(1, dt * 5));
      const dir = jumpRef.current.lookAt.clone().sub(camera.position).normalize();
      yawRef.current = Math.atan2(dir.x, dir.z);
      pitchRef.current = 0;
      if (camera.position.distanceTo(jumpRef.current.position) < 0.08) {
        camera.position.copy(jumpRef.current.position);
        jumpRef.current = null;
      }
    }

    // Smooth crouch eye-height blend.
    const targetCrouch = crouch ? 1 : 0;
    crouchSmooth.current += (targetCrouch - crouchSmooth.current) * Math.min(1, dt * 10);
    const eyeHeight = THREE.MathUtils.lerp(1.55, 0.75, crouchSmooth.current);
    const groundY = floorY + eyeHeight;

    if (walkMode) {
      const speed = 2.8;
      const forward = new THREE.Vector3(Math.sin(yawRef.current), 0, Math.cos(yawRef.current));
      // In three.js yaw=0 looks toward +z when using sin/cos with position.x + dir.x.
      const right = new THREE.Vector3(forward.z, 0, -forward.x);

      const move = new THREE.Vector3();
      if (keys["w"] || keys["arrowup"]) move.add(forward);
      if (keys["s"] || keys["arrowdown"]) move.sub(forward);
      if (keys["d"] || keys["arrowright"]) move.add(right);
      if (keys["a"] || keys["arrowleft"]) move.sub(right);

      if (move.lengthSq() > 0) {
        move.normalize().multiplyScalar(speed * dt * (crouch ? 0.6 : 1));
        camera.position.x += move.x;
        camera.position.z += move.z;
        // Keep the walker inside the room bounds (floor collision / walls).
        const halfX = ROOM_SIZE.x / 2 - 0.4;
        const halfZ = ROOM_SIZE.z / 2 - 0.4;
        camera.position.x = THREE.MathUtils.clamp(camera.position.x, -halfX, halfX);
        camera.position.z = THREE.MathUtils.clamp(camera.position.z, -halfZ, halfZ);
      }

      // Gravity + floor collision: fall smoothly onto the active floor.
      velocityY.current -= 9.8 * dt;
      camera.position.y += velocityY.current * dt;
      if (camera.position.y <= groundY) {
        camera.position.y = groundY;
        velocityY.current = 0;
      } else if (Math.abs(camera.position.y - groundY) < 0.6) {
        // Smooth eye-height transition (e.g. after crouch toggle).
        camera.position.y = THREE.MathUtils.lerp(camera.position.y, groundY, Math.min(1, dt * 12));
      }

      // Arrow Q/E keyboard look fallback.
      const lookSpeed = 1.6 * dt;
      if (keys["q"]) yawRef.current += lookSpeed;
      if (keys["e"]) yawRef.current -= lookSpeed;

      const lookDir = new THREE.Vector3(
        Math.sin(yawRef.current) * Math.cos(pitchRef.current),
        Math.sin(pitchRef.current),
        Math.cos(yawRef.current) * Math.cos(pitchRef.current),
      );
      camera.lookAt(camera.position.x + lookDir.x, camera.position.y + lookDir.y, camera.position.z + lookDir.z);
    }

    if (handheld) {
      const s = performance.now() * 0.001;
      camera.rotateX(Math.sin(s * 22) * 0.0012);
      camera.rotateY(Math.cos(s * 18) * 0.0012);
    }
  });

  return null;
}