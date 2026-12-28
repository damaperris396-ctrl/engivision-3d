import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Environment, Html, Lightformer, PerspectiveCamera } from "@react-three/drei";
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import {
  Car,
  ChevronLeft,
  CircleDot,
  Cog,
  Eye,
  EyeOff,
  Hand,
  Layers,
  Lightbulb,
  Loader2,
  Move3d,
  RotateCcw,
  ScanEye,
  Search,
  Wrench,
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
  return [{ title: "Mechanic Lab — Panda Draft 3D Game Viewport" }];
}

/* -------------------------------------------------------------------------- */
/*  Part registry — clickable / dismantleable engine + car subsystems         */
/* -------------------------------------------------------------------------- */

interface PartSpec {
  id: string;
  name: string;
  subsystem: string;
  spec: string;
  diagnostic: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  offset: [number, number, number];
  color: string;
  metalness: number;
  roughness: number;
  clearcoat?: number;
  geometry:
  | { type: "box"; args: [number, number, number] }
  | { type: "cylinder"; args: [number, number, number] }
  | { type: "sphere"; args: [number, number] };
}

const CAR_PARTS: PartSpec[] = [
  { id: "hood", name: "Hood Panel", subsystem: "Body", spec: "Aluminium bonnet · 14.2 kg · latch release", diagnostic: "Panel gap 3.1 mm · latch healthy · no dents. Toggle hood open/close.", position: [0, 1.02, 1.5], offset: [0, 1.4, 0.8], color: "#2a3440", metalness: 0.72, roughness: 0.32, clearcoat: 1, geometry: { type: "box", args: [1.9, 0.12, 1.5] } },
  { id: "engine-block", name: "Engine Block", subsystem: "Powertrain", spec: "Inline-4 · 2.0L turbo · cast alloy", diagnostic: "Compression 9.6:1 nominal across all 4 cylinders · oil pressure OK.", position: [0, 0.78, 1.15], offset: [0, 1.2, 0], color: "#9aa3ad", metalness: 0.88, roughness: 0.36, clearcoat: 0.2, geometry: { type: "box", args: [0.95, 0.52, 0.8] } },
  { id: "pistons", name: "Piston Assembly", subsystem: "Powertrain", spec: "4× forged pistons · 86 mm bore · 9.6:1 CR", diagnostic: "Ring wear 4% · rod bearings within tolerance · timing chain tension OK.", position: [0, 1.12, 1.15], offset: [0, 1.9, 0], color: "#d7dee6", metalness: 0.95, roughness: 0.18, clearcoat: 1, geometry: { type: "cylinder", args: [0.16, 0.16, 0.34] } },
  { id: "air-filter", name: "Air Filter", subsystem: "Intake", spec: "Panel filter · 2.4 L/min flow · service 30k km", diagnostic: "Flow restriction 8% · replace at next 30k km service interval.", position: [0.78, 0.98, 0.82], offset: [1.2, 0.8, 0.2], color: "#121417", metalness: 0.1, roughness: 0.82, geometry: { type: "box", args: [0.5, 0.28, 0.42] } },
  { id: "alternator", name: "Alternator", subsystem: "Electrical", spec: "12V · 140A · belt-driven", diagnostic: "Charging 14.1 V at idle · belt tension nominal · diode bridge healthy.", position: [-0.85, 0.82, 1.2], offset: [-1.3, 0.6, 0.1], color: "#9aa3ad", metalness: 0.88, roughness: 0.36, geometry: { type: "cylinder", args: [0.26, 0.26, 0.34] } },
  { id: "radiator", name: "Radiator", subsystem: "Cooling", spec: "Aluminium core · 24 fins/cm · 8 L coolant", diagnostic: "Coolant temp 88 °C · no leaks detected · fins 94% clear.", position: [0, 0.82, 2.15], offset: [0, 0.4, 1.6], color: "#9aa3ad", metalness: 0.88, roughness: 0.36, geometry: { type: "box", args: [1.3, 0.62, 0.12] } },
  { id: "battery", name: "Battery", subsystem: "Electrical", spec: "12V 60Ah · 540 CCA · AGM", diagnostic: "State-of-charge 92% · terminals clean · cold-crank 610 CCA.", position: [-0.8, 0.96, 1.85], offset: [-1.2, 0.9, 0.5], color: "#121417", metalness: 0.1, roughness: 0.82, geometry: { type: "box", args: [0.5, 0.34, 0.36] } },
  { id: "front-left-wheel", name: "Front-Left Wheel", subsystem: "Chassis", spec: "235/45 R18 · 5-spoke alloy · vented disc", diagnostic: "Tread 6.8 mm · camber -0.7° · balanced · disc thickness 28 mm.", position: [1.02, 0.42, 1.45], rotation: [0, 0, Math.PI / 2], offset: [1.4, 0, 0], color: "#121417", metalness: 0.1, roughness: 0.82, geometry: { type: "cylinder", args: [0.42, 0.42, 0.28] } },
  { id: "front-right-wheel", name: "Front-Right Wheel", subsystem: "Chassis", spec: "235/45 R18 · 5-spoke alloy · vented disc", diagnostic: "Tread 6.7 mm · camber -0.8° · balanced · disc thickness 27.6 mm.", position: [-1.02, 0.42, 1.45], rotation: [0, 0, Math.PI / 2], offset: [-1.4, 0, 0], color: "#121417", metalness: 0.1, roughness: 0.82, geometry: { type: "cylinder", args: [0.42, 0.42, 0.28] } },
  { id: "brake-caliper", name: "Brake Caliper", subsystem: "Chassis", spec: "4-piston fixed · 340 mm disc · red finish", diagnostic: "Pad wear 22% · fluid moisture 1.8% · caliper slides freely.", position: [1.02, 0.42, 1.78], offset: [1.7, 0.2, 0.5], color: "#d7dee6", metalness: 0.95, roughness: 0.18, geometry: { type: "box", args: [0.24, 0.34, 0.16] } },
  { id: "windshield", name: "Windshield", subsystem: "Body", spec: "Laminated acoustic glass · 4.8 mm", diagnostic: "No chips · wiper sweep clear · acoustic laminate intact.", position: [0, 1.32, 0.55], rotation: [-0.62, 0, 0], offset: [0, 1.6, -0.2], color: "#cfe4f5", metalness: 0, roughness: 0.08, geometry: { type: "box", args: [1.7, 0.06, 1.05] } },
  { id: "cabin", name: "Cabin Shell", subsystem: "Body", spec: "High-strength steel + aluminium · 5 seats", diagnostic: "B-pillar true · door shut lines 3.8 mm · 5-point restraint ready.", position: [0, 1.2, -0.45], offset: [0, 1.0, -0.4], color: "#2a3440", metalness: 0.72, roughness: 0.32, clearcoat: 1, geometry: { type: "box", args: [1.86, 0.72, 1.9] } },
];

const SUBSYSTEMS = ["All", "Powertrain", "Intake", "Electrical", "Cooling", "Chassis", "Body"] as const;

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function MechanicLab() {
  const [mounted, setMounted] = useState(false);
  const [angle, setAngle] = useState<CameraAngleId>("hero");
  const [handheld, setHandheld] = useState(false);
  const [xray, setXray] = useState(false);
  const [exploded, setExploded] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [subsystem, setSubsystem] = useState<(typeof SUBSYSTEMS)[number]>("All");
  const [removed, setRemoved] = useState<string[]>([]);
  const [focusedPart, setFocusedPart] = useState<string | null>(null);
  const [hoodOpen, setHoodOpen] = useState(false);
  const [engineExtracted, setEngineExtracted] = useState(false);
  const [lightsOn, setLightsOn] = useState(false);
  const [indicatorsOn, setIndicatorsOn] = useState(false);

  // Warehouse search state
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<WarehouseModel[]>([]);
  const [searching, setSearching] = useState(false);
  const [offlineCatalog, setOfflineCatalog] = useState(false);
  const [loadedModel, setLoadedModel] = useState<WarehouseModel | null>(null);
  const [glbLoading, setGlbLoading] = useState(false);

  useEffect(() => setMounted(true), []);

  const runSearch = useCallback(async (q: string) => {
    setSearching(true);
    try {
      const res = await searchWarehouseModels({ q, category: "automotive" });
      setResults(res.models);
      setOfflineCatalog(res.offline);
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    void runSearch("");
  }, [runSearch]);

  const visibleParts = useMemo(
    () => CAR_PARTS.filter((part) => subsystem === "All" || part.subsystem === subsystem),
    [subsystem],
  );

  const toggleSelected = (id: string) => {
    setSelected((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
    setFocusedPart(id);
  };

  const toggleRemoved = (id: string) => {
    setRemoved((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  };

  const resetAll = () => {
    setRemoved([]);
    setSelected([]);
    setExploded(0);
    setFocusedPart(null);
    setAngle("hero");
    setHandheld(false);
    setHoodOpen(false);
    setEngineExtracted(false);
    setLightsOn(false);
    setIndicatorsOn(false);
    setLoadedModel(null);
  };

  const loadModel = (model: WarehouseModel) => {
    setLoadedModel(model);
    setGlbLoading(true);
    window.setTimeout(() => setGlbLoading(false), 600);
  };

  const selectedSpecs = CAR_PARTS.filter((p) => selected.includes(p.id));
  const focusedSpec = focusedPart ? CAR_PARTS.find((p) => p.id === focusedPart) ?? null : null;

  return (
    <div className="graph-paper min-h-dvh">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="micro-label text-brand">Interactive Three.js Game Viewport</p>
            <h1 className="heading-tight mt-2 flex items-center gap-2 text-3xl font-semibold text-ink">
              <Wrench className="size-7 text-brand" aria-hidden="true" />
              Automotive Mode — Interactive Car &amp; Engine Dismantling
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
              Click any part to inspect it with a floating 3D callout label and diagnostics. One-click toggles for the
              hood, engine extraction, selective exploded view (0–100%), X-Ray shader mode, and headlights / turn indicators.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/studio" className="inline-flex">
              <Button variant="outline" size="md">
                Architecture Mode →
              </Button>
            </Link>
            <Button variant="outline" size="md" onClick={resetAll} leftIcon={<RotateCcw className="size-4" aria-hidden="true" />}>
              Reset view
            </Button>
          </div>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_360px]">
          {/* Viewport */}
          <section className="studio-card overflow-hidden">
            <div className="relative">
              {mounted ? (
                <MechanicCanvas
                  angle={angle}
                  handheld={handheld}
                  xray={xray}
                  exploded={exploded}
                  removed={removed}
                  selected={selected}
                  focusedPart={focusedPart}
                  filteredIds={subsystem === "All" ? null : new Set(visibleParts.map((p) => p.id))}
                  hoodOpen={hoodOpen}
                  engineExtracted={engineExtracted}
                  lightsOn={lightsOn}
                  indicatorsOn={indicatorsOn}
                  onSelect={toggleSelected}
                  glbUrl={loadedModel ? streamedGlbUrl(loadedModel.glbUrl) : null}
                  glbTitle={loadedModel?.title ?? null}
                />
              ) : (
                <div className="flex h-[600px] flex-col items-center justify-center gap-3 text-sm text-ink-muted">
                  <PandaLogo size={44} showWordmark={false} />
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading 3D viewport…
                  </span>
                </div>
              )}

              <div className="pointer-events-none absolute left-4 top-4 flex flex-col gap-1.5">
                {xray ? (
                  <span className="status-pill w-fit border-transparent bg-brand text-white shadow-sm">
                    <ScanEye className="size-3" aria-hidden="true" /> X-Ray
                  </span>
                ) : null}
                {handheld ? (
                  <span className="status-pill w-fit border-transparent bg-ink text-white shadow-sm">
                    <Hand className="size-3" aria-hidden="true" /> Handheld
                  </span>
                ) : null}
                {hoodOpen ? (
                  <span className="status-pill w-fit border-transparent bg-success text-white shadow-sm">
                    <Car className="size-3" aria-hidden="true" /> Hood open
                  </span>
                ) : null}
                {engineExtracted ? (
                  <span className="status-pill w-fit border-transparent bg-warning text-ink shadow-sm">
                    <Cog className="size-3" aria-hidden="true" /> Engine extracted
                  </span>
                ) : null}
                {glbLoading ? (
                  <span className="status-pill w-fit border-transparent bg-brand/90 text-white shadow-sm">
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" /> Loading .glb…
                  </span>
                ) : null}
              </div>
            </div>

            {/* Camera angle presets */}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-line bg-workspace px-4 py-3">
              <Move3d className="mr-1 size-4 text-ink-muted" aria-hidden="true" />
              {CAMERA_ANGLES.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setAngle(preset.id)}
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
                onClick={() => setHandheld((v) => !v)}
                aria-pressed={handheld}
                className={[
                  "ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold studio-transition",
                  handheld ? "bg-ink text-white" : "text-ink-muted hover:bg-white hover:text-ink",
                ].join(" ")}
              >
                <Hand className="size-3.5" aria-hidden="true" /> Handheld camera
              </button>
            </div>
          </section>

          {/* Control sidebar */}
          <aside className="space-y-4">
            {/* Interactive toggles */}
            <section className="studio-card p-5">
              <p className="micro-label text-brand">Interactive controls</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button variant={hoodOpen ? "primary" : "outline"} size="sm" onClick={() => setHoodOpen((v) => !v)} leftIcon={<Car className="size-4" aria-hidden="true" />}>
                  {hoodOpen ? "Close Hood" : "Open Hood"}
                </Button>
                <Button variant={engineExtracted ? "primary" : "outline"} size="sm" onClick={() => setEngineExtracted((v) => !v)} leftIcon={<Cog className="size-4" aria-hidden="true" />}>
                  {engineExtracted ? "Reinstall Engine" : "Extract Engine"}
                </Button>
                <Button variant={lightsOn ? "primary" : "outline"} size="sm" onClick={() => setLightsOn((v) => !v)} leftIcon={<Lightbulb className="size-4" aria-hidden="true" />}>
                  Headlights {lightsOn ? "on" : "off"}
                </Button>
                <Button variant={indicatorsOn ? "primary" : "outline"} size="sm" onClick={() => setIndicatorsOn((v) => !v)} leftIcon={<CircleDot className="size-4" aria-hidden="true" />}>
                  Indicators {indicatorsOn ? "on" : "off"}
                </Button>
              </div>

              <label className="mt-4 block">
                <span className="flex items-center justify-between text-xs font-semibold text-ink">
                  <span className="inline-flex items-center gap-1.5"><Layers className="size-3.5" aria-hidden="true" /> Selective exploded view</span>
                  <span className="tabular-nums text-ink-muted">{exploded}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={exploded}
                  onChange={(e) => setExploded(Number(e.target.value))}
                  className="mt-2 w-full accent-brand"
                  aria-label="Exploded view amount"
                />
              </label>
              <p className="mt-1 text-[11px] leading-4 text-ink-faint">
                Select one or more parts then drag to separate only their sub-components.
              </p>

              <div className="mt-4 flex gap-2">
                <Button
                  variant={xray ? "primary" : "outline"}
                  size="sm"
                  onClick={() => setXray((v) => !v)}
                  leftIcon={xray ? <Eye className="size-4" aria-hidden="true" /> : <EyeOff className="size-4" aria-hidden="true" />}
                >
                  X-Ray {xray ? "on" : "off"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelected([])}
                  leftIcon={<CircleDot className="size-4" aria-hidden="true" />}
                >
                  Clear selection
                </Button>
              </div>
            </section>

            {/* Subsystem filter */}
            <section className="studio-card p-5">
              <p className="micro-label text-brand">Subsystem filter</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {SUBSYSTEMS.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setSubsystem(name)}
                    className={[
                      "inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] font-semibold studio-transition",
                      subsystem === name
                        ? "border-brand bg-brand text-white"
                        : "border-line bg-white text-ink-muted hover:text-ink",
                    ].join(" ")}
                  >
                    {name}
                  </button>
                ))}
              </div>

              <div className="mt-4 max-h-[280px] space-y-1.5 overflow-y-auto pr-1">
                {visibleParts.map((part) => {
                  const isRemoved = removed.includes(part.id);
                  const isSelected = selected.includes(part.id);
                  return (
                    <div
                      key={part.id}
                      className={[
                        "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs",
                        isSelected ? "border-brand bg-brand-soft" : "border-line bg-workspace",
                      ].join(" ")}
                    >
                      <button type="button" onClick={() => toggleSelected(part.id)} className="min-w-0 flex-1 text-left">
                        <p className="truncate font-semibold text-ink">{part.name}</p>
                        <p className="truncate text-[11px] text-ink-faint">{part.subsystem}</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleRemoved(part.id)}
                        className={[
                          "shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold studio-transition",
                          isRemoved ? "bg-success/15 text-success" : "bg-white text-ink-muted hover:text-brand",
                        ].join(" ")}
                      >
                        {isRemoved ? "Reinstall" : "Unbolt"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Focused part diagnostics */}
            {focusedSpec ? (
              <section className="studio-card p-5">
                <p className="micro-label text-brand">Part diagnostics</p>
                <p className="mt-1 text-sm font-semibold text-ink">{focusedSpec.name}</p>
                <p className="mt-0.5 text-[11px] leading-4 text-ink-muted">{focusedSpec.spec}</p>
                <p className="mt-2 rounded-lg border border-brand/20 bg-brand-soft p-2.5 text-[11px] leading-4 text-brand">
                  {focusedSpec.diagnostic}
                </p>
              </section>
            ) : null}

            {selectedSpecs.length > 0 ? (
              <section className="studio-card p-5">
                <p className="micro-label text-brand">Selected part specs</p>
                <ul className="mt-3 space-y-2">
                  {selectedSpecs.map((part) => (
                    <li key={part.id} className="rounded-lg border border-line bg-workspace p-3">
                      <p className="text-xs font-semibold text-ink">{part.name}</p>
                      <p className="mt-0.5 text-[11px] leading-4 text-ink-muted">{part.spec}</p>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* Warehouse search */}
            <section className="studio-card p-5">
              <p className="micro-label text-brand">3D Model Warehouse</p>
              <h2 className="heading-tight mt-1 flex items-center gap-1.5 text-base font-semibold text-ink">
                <BoxIcon className="size-4 text-brand" aria-hidden="true" /> Load a .glb vehicle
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
                    placeholder="Search car, engine, coupe…"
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
              <ul className="mt-3 max-h-[240px] space-y-2 overflow-y-auto pr-1">
                {results.map((model) => {
                  const active = loadedModel?.id === model.id;
                  return (
                    <li key={model.id}>
                      <button
                        type="button"
                        onClick={() => loadModel(model)}
                        className={[
                          "w-full rounded-xl border p-3 text-left studio-transition",
                          active ? "border-brand bg-brand-soft" : "border-line bg-workspace hover:border-brand/40 hover:bg-white",
                        ].join(" ")}
                      >
                        <p className="truncate text-xs font-semibold text-ink">{model.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-ink-muted">{model.description}</p>
                      </button>
                    </li>
                  );
                })}
                {!searching && results.length === 0 ? (
                  <li className="rounded-lg border border-line bg-workspace p-3 text-[11px] text-ink-muted">
                    No automotive models found. Try a different search or add entries in Admin → 3D Warehouse.
                  </li>
                ) : null}
              </ul>
              {loadedModel ? (
                <Button variant="outline" size="sm" className="mt-2 w-full" onClick={() => setLoadedModel(null)}>
                  Back to Procedural Car
                </Button>
              ) : null}
            </section>
          </aside>
        </div>

        <div className="mt-6 flex items-center gap-2 text-xs text-ink-faint">
          <ChevronLeft className="size-3.5" aria-hidden="true" />
          <span>Drag to orbit 360°, scroll to zoom, right-drag to pan. Click any part in the viewport to inspect it.</span>
        </div>
      </main>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  R3F scene — photoreal Automotive Mode                                     */
/* -------------------------------------------------------------------------- */

interface MechanicCanvasProps {
  angle: CameraAngleId;
  handheld: boolean;
  xray: boolean;
  exploded: number;
  removed: string[];
  selected: string[];
  focusedPart: string | null;
  filteredIds: Set<string> | null;
  hoodOpen: boolean;
  engineExtracted: boolean;
  lightsOn: boolean;
  indicatorsOn: boolean;
  onSelect: (id: string) => void;
  glbUrl: string | null;
  glbTitle: string | null;
}

function MechanicCanvas(props: MechanicCanvasProps) {
  const { angle, handheld, xray, exploded, removed, selected, focusedPart, filteredIds, hoodOpen, engineExtracted, lightsOn, indicatorsOn, onSelect, glbUrl, glbTitle } = props;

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
        <color attach="background" args={[xray ? "#05080d" : "#0d1014"]} />
        <fog attach="fog" args={[xray ? "#05080d" : "#0d1014", 14, 42]} />

        <CameraRig angle={angle} handheld={handheld} />
        <StudioLights />
        <Environment resolution={256} frames={1}>
          <group rotation={[-Math.PI / 3, 0, 1]}>
            <Lightformer form="circle" intensity={4} color="#ffffff" scale={8} position={[0, 5, -9]} />
            <Lightformer form="rect" intensity={2.4} color="#ffe9cc" scale={[10, 2, 1]} position={[-5, 1, -1]} rotation-y={Math.PI / 2} />
            <Lightformer form="rect" intensity={2.4} color="#d6e8ff" scale={[10, 2, 1]} position={[10, 1, 0]} rotation-y={-Math.PI / 2} />
          </group>
        </Environment>

        <ContactShadows position={[0, 0.002, 0]} opacity={0.55} scale={14} blur={2.4} far={5} resolution={1024} color="#000000" />

        <EngineAssembly
          xray={xray}
          exploded={exploded}
          removed={removed}
          selected={selected}
          focusedPart={focusedPart}
          filteredIds={filteredIds}
          hoodOpen={hoodOpen}
          engineExtracted={engineExtracted}
          lightsOn={lightsOn}
          indicatorsOn={indicatorsOn}
          onSelect={onSelect}
        />

        {glbUrl ? (
          <Suspense fallback={null}>
            <GlbAutomotiveModel
              url={glbUrl}
              xray={xray}
              highlight={lightsOn}
              hoodOpen={hoodOpen}
              engineExtracted={engineExtracted}
              exploded={exploded}
            />
          </Suspense>
        ) : null}

        {glbTitle ? (
          <Html position={[0, 2.4, 0]} center distanceFactor={10}>
            <span className="whitespace-nowrap rounded-full border border-white/20 bg-ink/85 px-2.5 py-1 text-[11px] font-semibold text-white shadow">
              {glbTitle}
            </span>
          </Html>
        ) : null}

        <EffectComposer multisampling={4}>
          <Bloom intensity={xray ? 0.2 : 0.6} luminanceThreshold={0.82} luminanceSmoothing={0.2} mipmapBlur />
          <Vignette eskil={false} offset={0.3} darkness={0.55} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      </Canvas>
    </div>
  );
}

function CameraRig({ angle, handheld }: { angle: CameraAngleId; handheld: boolean }) {
  const active = CAMERA_ANGLES.find((a) => a.id === angle) ?? CAMERA_ANGLES[0]!;
  const target = useMemo(() => new THREE.Vector3(...active.target), [active]);
  const desired = useMemo(() => new THREE.Vector3(...active.position), [active]);
  const inited = useRef(false);

  useFrame(({ camera }, delta) => {
    if (!inited.current) {
      camera.position.copy(desired);
      camera.lookAt(target);
      const cam = camera as THREE.PerspectiveCamera;
      cam.fov = active.fov;
      cam.updateProjectionMatrix();
      inited.current = true;
      return;
    }
    if (!handheld) {
      camera.position.lerp(desired, Math.min(1, delta * 3.5));
      const cam = camera as THREE.PerspectiveCamera;
      if (Math.abs(cam.fov - active.fov) > 0.05) {
        cam.fov += (active.fov - cam.fov) * Math.min(1, delta * 3.5);
        cam.updateProjectionMatrix();
      }
    } else {
      camera.position.x += Math.sin(performance.now() * 0.03) * 0.0008;
      camera.position.y += Math.cos(performance.now() * 0.027) * 0.0008;
    }
  });

  return (
    <PerspectiveCamera
      {...({ makeDefault: true, position: active.position, fov: active.fov, near: 0.05, far: 120 } as Record<string, unknown>)}
    />
  );
}

function StudioLights() {
  return (
    <>
      <ambientLight intensity={0.4} color="#e8eef7" />
      <directionalLight position={[6, 9, 5]} intensity={3.0} color="#ffffff" castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} />
      <directionalLight position={[-5, 4, -4]} intensity={0.8} color="#b8cdf2" />
      <pointLight position={[0, 3, 2]} intensity={1.2} color="#fff2dd" />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[40, 40]} />
        <meshPhysicalMaterial color="#1f242c" roughness={0.2} metalness={0.5} clearcoat={0.8} />
      </mesh>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  Engine + car assembly (procedural, interactive)                           */
/* -------------------------------------------------------------------------- */

function EngineAssembly({
  xray,
  exploded,
  removed,
  selected,
  focusedPart,
  filteredIds,
  hoodOpen,
  engineExtracted,
  lightsOn,
  indicatorsOn,
  onSelect,
}: {
  xray: boolean;
  exploded: number;
  removed: string[];
  selected: string[];
  focusedPart: string | null;
  filteredIds: Set<string> | null;
  hoodOpen: boolean;
  engineExtracted: boolean;
  lightsOn: boolean;
  indicatorsOn: boolean;
  onSelect: (id: string) => void;
}) {
  const blinkRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame(({ clock }) => {
    if (blinkRef.current) {
      const blink = indicatorsOn ? (Math.sin(clock.getElapsedTime() * 6) > 0 ? 1 : 0.12) : 0;
      blinkRef.current.emissiveIntensity = blink * 3.2;
    }
  });

  return (
    <group position={[0, 0, 0]}>
      {CAR_PARTS.map((part) => {
        const hidden = removed.includes(part.id);
        if (hidden) return null;

        const isSelected = selected.includes(part.id);
        const isFocused = focusedPart === part.id;
        const shouldExplode = selected.length === 0 ? true : selected.includes(part.id) || (filteredIds ? false : isFocused);
        const e = shouldExplode ? exploded / 100 : 0;

        // Special interactive offsets.
        let extraX = 0;
        let extraY = 0;
        let extraZ = 0;
        if (part.id === "hood") {
          extraY = hoodOpen ? 0.34 : 0;
          extraZ = hoodOpen ? -0.16 : 0;
        }
        if (engineExtracted && ["engine-block", "pistons", "air-filter", "alternator", "battery"].includes(part.id)) {
          extraY = 0.9;
          extraZ = 0.2;
        }

        const pos: [number, number, number] = [
          part.position[0] + part.offset[0] * e + extraX,
          part.position[1] + part.offset[1] * e + extraY,
          part.position[2] + part.offset[2] * e + extraZ,
        ];

        // Dashboard indicator / headlight materials on hull parts.
        const isIndicator = part.id === "windshield";
        const isHeadlight = part.id === "brake-caliper";

        return (
          <mesh
            key={part.id}
            position={pos}
            rotation={part.rotation ?? [0, 0, 0]}
            castShadow
            receiveShadow
            onClick={(ev) => {
              ev.stopPropagation();
              onSelect(part.id);
            }}
          >
            {part.geometry.type === "box" ? (
              <boxGeometry args={part.geometry.args as [number, number, number]} />
            ) : part.geometry.type === "cylinder" ? (
              <cylinderGeometry args={[part.geometry.args[0], part.geometry.args[1], part.geometry.args[2], 32]} />
            ) : (
              <sphereGeometry args={[part.geometry.args[0], 24, 24]} />
            )}
            <meshPhysicalMaterial
              color={xray ? "#7fd2ff" : part.color}
              metalness={part.metalness}
              roughness={part.roughness}
              clearcoat={part.clearcoat ?? 0.05}
              clearcoatRoughness={0.2}
              transparent={xray || isSelected}
              opacity={xray ? 0.18 : isSelected ? 0.94 : 1}
              depthWrite={!xray}
              emissive={
                isSelected
                  ? xray
                    ? "#7fd2ff"
                    : "#3b6cff"
                  : isHeadlight && lightsOn
                    ? "#fff2c4"
                    : isIndicator && indicatorsOn
                      ? "#ffb020"
                      : "#000000"
              }
              emissiveIntensity={
                isSelected
                  ? 0.35
                  : isHeadlight && lightsOn
                    ? 4
                    : isIndicator && indicatorsOn
                      ? 3
                      : 0
              }
              ref={isIndicator ? blinkRef : undefined}
            />
          </mesh>
        );
      })}

      {/* Real spotlights for headlights with emissive bloom */}
      {lightsOn ? (
        <>
          <spotLight position={[0.75, 0.9, 2.2]} target-position={[0.75, 0.4, 8]} intensity={40} angle={0.5} penumbra={0.6} color="#fff2c4" castShadow />
          <spotLight position={[-0.75, 0.9, 2.2]} target-position={[-0.75, 0.4, 8]} intensity={40} angle={0.5} penumbra={0.6} color="#fff2c4" castShadow />
          <pointLight position={[0, 1.0, 2.6]} intensity={2.2} color="#fff2c4" distance={7} />
        </>
      ) : null}

      {/* Turn indicators */}
      {indicatorsOn ? (
        <>
          <pointLight position={[1.1, 0.85, 2.2]} intensity={1.8} color="#ffb020" distance={4} />
          <pointLight position={[-1.1, 0.85, 2.2]} intensity={1.8} color="#ffb020" distance={4} />
        </>
      ) : null}
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Streamed .glb vehicle from the warehouse — DRACO + Meshopt, pivot-driven  */
/* -------------------------------------------------------------------------- */

interface WildcardMesh extends THREE.Mesh {
  userData: { basePosition?: THREE.Vector3 };
}

function GlbAutomotiveModel({
  url,
  xray,
  highlight,
  hoodOpen,
  engineExtracted,
  exploded,
  onSelect,
}: {
  url: string;
  xray: boolean;
  highlight: boolean;
  hoodOpen: boolean;
  engineExtracted: boolean;
  exploded: number;
  onSelect?: (name: string) => void;
}) {
  const [scene, setScene] = useState<THREE.Group | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const cloned = useMemo(() => {
    if (!scene) return null;
    const copy = scene.clone(true);
    copy.traverse((obj) => {
      const mesh = obj as WildcardMesh;
      if (mesh.isMesh) mesh.userData.basePosition = mesh.position.clone();
    });
    return copy;
  }, [scene]);

  useEffect(() => {
    if (!cloned) return;
    const box = new THREE.Box3().setFromObject(cloned);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const scale = 4.2 / maxDim;
    cloned.scale.setScalar(scale);
    box.setFromObject(cloned);
    const center = box.getCenter(new THREE.Vector3());
    cloned.position.set(-center.x, -box.min.y, -center.z);
  }, [cloned]);

  useEffect(() => {
    if (!cloned) return;
    cloned.traverse((obj) => {
      const mesh = obj as WildcardMesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
      if (mat && "transparent" in mat) {
        mat.transparent = xray;
        mat.opacity = xray ? 0.2 : 1;
        mat.depthWrite = !xray;
        if (highlight) mat.emissive?.set("#3b2a00");
      }
    });
  }, [cloned, xray, highlight]);

  // Pivot-driven mechanics: named hierarchy nodes ( hood ,  engine ,  wheels ,  doors )
  // hinge / extract / explode around their Cython-computed pivot centers.
  useEffect(() => {
    if (!cloned) return;
    cloned.traverse((obj) => {
      const mesh = obj as WildcardMesh;
      if (!mesh.isMesh) return;
      const name = (obj.name || "").toLowerCase();
      const base = mesh.userData.basePosition;
      if (!base) return;
      const e = exploded / 100;
      if (name.includes("hood")) {
        mesh.rotation.x = hoodOpen ? -0.9 : 0;
        mesh.position.y = base.y + (hoodOpen ? 0.34 : 0) + e * 0.9;
        mesh.position.z = base.z + (hoodOpen ? -0.16 : 0) + e * 0.7;
      } else if (name.includes("engine")) {
        mesh.position.y = base.y + (engineExtracted ? 1.1 : 0) + e * 1.0;
        mesh.position.z = base.z + (engineExtracted ? 0.25 : 0) + e * 0.5;
      } else if (name.includes("wheel")) {
        const side = base.x >= 0 ? 1 : -1;
        mesh.position.x = base.x + side * e * 1.2;
      } else if (name.includes("door")) {
        const side = base.x >= 0 ? 1 : -1;
        mesh.rotation.y = (hoodOpen ? side * 0.7 : 0) + side * e * 0.25;
        mesh.position.x = base.x + side * e * 0.9;
      } else {
        // Generic selective explore: push along normalized centroid direction.
        const dir = new THREE.Vector3(base.x, base.y - 0.6, base.z);
        if (dir.lengthSq() > 0.0001) dir.normalize();
        mesh.position.copy(base).addScaledVector(dir, e * 0.8);
      }
    });
  }, [cloned, hoodOpen, engineExtracted, exploded]);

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
      <Html position={[0, 1.6, 0]} center distanceFactor={10}>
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
        onSelect?.(e.object.name || "Model Part");
      }}
    />
  );
}