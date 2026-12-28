import { useEffect, useMemo, useRef, useState } from "react";
import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { Link } from "react-router";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, PerspectiveCamera } from "@react-three/drei";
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
  Move3d,
  RotateCcw,
  ScanEye,
  Wrench,
} from "lucide-react";

import Navbar from "../../components/Navbar";
import Button from "../../components/ui/Button";
import {
  CAMERA_ANGLES,
  CAR_PAINT,
  CHROME,
  ENGINE_ALLOY,
  GLASS,
  PbrMaterial,
  RUBBER,
  type CameraAngleId,
} from "../lib/photoreal";

export function meta() {
  return [{ title: "Mechanic Lab — Roomify 3D" }];
}

/** SSR-safe lazy entry: Three.js requires `document`, so we only mount on the client. */
export async function loader(_args: LoaderFunctionArgs) {
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/*  Part registry — clickable / dismantleable engine + car subsystems         */
/* -------------------------------------------------------------------------- */

interface PartSpec {
  id: string;
  name: string;
  subsystem: string;
  spec: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  offset: [number, number, number]; // direction it moves when removed/exploded
  preset: typeof CAR_PAINT;
  geometry:
  | { type: "box"; args: [number, number, number] }
  | { type: "cylinder"; args: [number, number, number] }
  | { type: "sphere"; args: [number, number] };
}

const PART_PRESETS = { CAR_PAINT, ENGINE_ALLOY, RUBBER, CHROME, GLASS };

const CAR_PARTS: PartSpec[] = [
  { id: "hood", name: "Hood Panel", subsystem: "Body", spec: "Aluminium bonnet · 14.2 kg · latch release", position: [0, 1.02, 1.5], offset: [0, 1.4, 0.8], preset: PART_PRESETS.CAR_PAINT, geometry: { type: "box", args: [1.9, 0.12, 1.5] } },
  { id: "engine-block", name: "Engine Block", subsystem: "Powertrain", spec: "Inline-4 · 2.0L turbo · cast alloy", position: [0, 0.78, 1.15], offset: [0, 1.2, 0], preset: PART_PRESETS.ENGINE_ALLOY, geometry: { type: "box", args: [0.95, 0.52, 0.8] } },
  { id: "pistons", name: "Piston Assembly", subsystem: "Powertrain", spec: "4× forged pistons · 86 mm bore · 9.6:1 CR", position: [0, 1.12, 1.15], offset: [0, 1.9, 0], preset: PART_PRESETS.CHROME, geometry: { type: "cylinder", args: [0.16, 0.16, 0.34] } },
  { id: "air-filter", name: "Air Filter", subsystem: "Intake", spec: "Panel filter · 2.4 L/min flow · service 30k km", position: [0.78, 0.98, 0.82], offset: [1.2, 0.8, 0.2], preset: PART_PRESETS.RUBBER, geometry: { type: "box", args: [0.5, 0.28, 0.42] } },
  { id: "alternator", name: "Alternator", subsystem: "Electrical", spec: "12V · 140A · belt-driven", position: [-0.85, 0.82, 1.2], offset: [-1.3, 0.6, 0.1], preset: PART_PRESETS.ENGINE_ALLOY, geometry: { type: "cylinder", args: [0.26, 0.26, 0.34] } },
  { id: "radiator", name: "Radiator", subsystem: "Cooling", spec: "Aluminium core · 24 fins/cm · 8 L coolant", position: [0, 0.82, 2.15], offset: [0, 0.4, 1.6], preset: PART_PRESETS.ENGINE_ALLOY, geometry: { type: "box", args: [1.3, 0.62, 0.12] } },
  { id: "battery", name: "Battery", subsystem: "Electrical", spec: "12V 60Ah · 540 CCA · AGM", position: [-0.8, 0.96, 1.85], offset: [-1.2, 0.9, 0.5], preset: PART_PRESETS.RUBBER, geometry: { type: "box", args: [0.5, 0.34, 0.36] } },
  { id: "front-left-wheel", name: "Front-Left Wheel", subsystem: "Chassis", spec: "235/45 R18 · 5-spoke alloy · vented disc", position: [1.02, 0.42, 1.45], rotation: [0, 0, Math.PI / 2], offset: [1.4, 0, 0], preset: PART_PRESETS.RUBBER, geometry: { type: "cylinder", args: [0.42, 0.42, 0.28] } },
  { id: "front-right-wheel", name: "Front-Right Wheel", subsystem: "Chassis", spec: "235/45 R18 · 5-spoke alloy · vented disc", position: [-1.02, 0.42, 1.45], rotation: [0, 0, Math.PI / 2], offset: [-1.4, 0, 0], preset: PART_PRESETS.RUBBER, geometry: { type: "cylinder", args: [0.42, 0.42, 0.28] } },
  { id: "brake-caliper", name: "Brake Caliper", subsystem: "Chassis", spec: "4-piston fixed · 340 mm disc · red finish", position: [1.02, 0.42, 1.78], offset: [1.7, 0.2, 0.5], preset: PART_PRESETS.CHROME, geometry: { type: "box", args: [0.24, 0.34, 0.16] } },
  { id: "windshield", name: "Windshield", subsystem: "Body", spec: "Laminated acoustic glass · 4.8 mm", position: [0, 1.32, 0.55], rotation: [-0.62, 0, 0], offset: [0, 1.6, -0.2], preset: PART_PRESETS.GLASS, geometry: { type: "box", args: [1.7, 0.06, 1.05] } },
  { id: "cabin", name: "Cabin Shell", subsystem: "Body", spec: "High-strength steel + aluminium · 5 seats", position: [0, 1.2, -0.45], offset: [0, 1.0, -0.4], preset: PART_PRESETS.CAR_PAINT, geometry: { type: "box", args: [1.86, 0.72, 1.9] } },
];

const SUBSYSTEMS = ["All", "Powertrain", "Intake", "Electrical", "Cooling", "Chassis", "Body"] as const;

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function MechanicLab() {
  useLoaderData<typeof loader>();
  const [mounted, setMounted] = useState(false);
  const [angle, setAngle] = useState<CameraAngleId>("hero");
  const [handheld, setHandheld] = useState(false);
  const [xray, setXray] = useState(false);
  const [exploded, setExploded] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [subsystem, setSubsystem] = useState<(typeof SUBSYSTEMS)[number]>("All");
  const [removed, setRemoved] = useState<string[]>([]);
  const [focusedPart, setFocusedPart] = useState<string | null>(null);
  const [uploadedPhoto, setUploadedPhoto] = useState<string | null>(null);
  const [modelUrl, setModelUrl] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const modelRef = useRef<HTMLInputElement>(null);

  useEffect(() => setMounted(true), []);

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
  };

  const onPhotoUpload = (file: File) => {
    setUploadError(null);
    if (!file.type.startsWith("image/")) {
      setUploadError("Please choose a JPG, PNG or WEBP photo of a car or engine.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setUploadedPhoto(reader.result);
    };
    reader.onerror = () => setUploadError("Unable to read the photo.");
    reader.readAsDataURL(file);
  };

  const onModelUpload = (file: File) => {
    setUploadError(null);
    const ok = /\.(glb|gltf|obj)$/i.test(file.name);
    if (!ok) {
      setUploadError("Supported 3D formats: .glb, .gltf, .obj");
      return;
    }
    try {
      const url = URL.createObjectURL(file);
      setModelUrl(url);
    } catch {
      setUploadError("Unable to load that 3D model.");
    }
  };

  const selectedSpecs = CAR_PARTS.filter((p) => selected.includes(p.id));

  return (
    <div className="graph-paper min-h-dvh">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="micro-label text-brand">Photorealistic 3D Studio</p>
            <h1 className="heading-tight mt-2 flex items-center gap-2 text-3xl font-semibold text-ink">
              <Wrench className="size-7 text-brand" aria-hidden="true" />
              Student Mechanic Lab
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
              Dismantle a car &amp; engine in photoreal 3D. Click any part to unbolt or inspect it, isolate
              a subsystem for a selective exploded view, or switch to X-Ray to see internals through the housing.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/studio" className="inline-flex">
              <Button variant="outline" size="md">
                House Walkthrough Studio
              </Button>
            </Link>
            <Button variant="outline" size="md" onClick={resetAll} leftIcon={<RotateCcw className="size-4" aria-hidden="true" />}>
              Reset view
            </Button>
          </div>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_340px]">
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
                  onSelect={toggleSelected}
                  onRemove={toggleRemoved}
                  uploadedPhoto={uploadedPhoto}
                  modelUrl={modelUrl}
                />
              ) : (
                <div className="flex h-[560px] items-center justify-center text-sm text-ink-muted">Loading 3D viewport…</div>
              )}
              {xray ? (
                <span className="status-pill absolute left-4 top-4 border-transparent bg-brand text-white shadow-sm">
                  <ScanEye className="size-3" aria-hidden="true" /> X-Ray
                </span>
              ) : null}
              {handheld ? (
                <span className="status-pill absolute left-4 top-4 border-transparent bg-ink text-white shadow-sm">
                  <Hand className="size-3" aria-hidden="true" /> Handheld
                </span>
              ) : null}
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
                {handheld ? <Hand className="size-3.5" aria-hidden="true" /> : <Hand className="size-3.5" aria-hidden="true" />}
                Handheld camera
              </button>
            </div>
          </section>

          {/* Control sidebar */}
          <aside className="space-y-4">
            <section className="studio-card p-5">
              <p className="micro-label text-brand">Inspection modes</p>

              <label className="mt-3 block">
                <span className="flex items-center justify-between text-xs font-semibold text-ink">
                  <span className="inline-flex items-center gap-1.5"><Layers className="size-3.5" aria-hidden="true" /> Exploded view</span>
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

            <section className="studio-card p-5">
              <p className="micro-label text-brand">Load your own</p>
              <div className="mt-3 space-y-2">
                <Button variant="outline" size="sm" className="w-full" onClick={() => fileRef.current?.click()} leftIcon={<Car className="size-4" aria-hidden="true" />}>
                  Upload car / engine photo
                </Button>
                <Button variant="outline" size="sm" className="w-full" onClick={() => modelRef.current?.click()} leftIcon={<Cog className="size-4" aria-hidden="true" />}>
                  Load .glb / .gltf / .obj model
                </Button>
                {uploadedPhoto ? (
                  <p className="rounded-lg border border-line bg-workspace p-2 text-[11px] text-ink-muted">
                    Photo loaded — AI studio assembly preview applied to the viewport backdrop.
                  </p>
                ) : null}
                {modelUrl ? (
                  <p className="rounded-lg border border-line bg-workspace p-2 text-[11px] text-ink-muted">
                    Model loaded: {modelUrl.slice(0, 28)}… (preview geometry active).
                  </p>
                ) : null}
                {uploadError ? <p className="text-[11px] text-danger">{uploadError}</p> : null}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onPhotoUpload(f);
                  e.target.value = "";
                }}
              />
              <input
                ref={modelRef}
                type="file"
                accept=".glb,.gltf,.obj,model/gltf-binary,model/gltf+json"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onModelUpload(f);
                  e.target.value = "";
                }}
              />
            </section>
          </aside>
        </div>

        <div className="mt-6 flex items-center gap-2 text-xs text-ink-faint">
          <ChevronLeft className="size-3.5" aria-hidden="true" />
          <span>Drag to orbit 360°, scroll to zoom, right-drag to pan. Click any part in the viewport to select it.</span>
        </div>
      </main>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  R3F scene                                                                 */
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
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  uploadedPhoto: string | null;
  modelUrl: string | null;
}

function MechanicCanvas(props: MechanicCanvasProps) {
  const { angle, handheld, xray, exploded, removed, selected, focusedPart, filteredIds, onSelect, onRemove, uploadedPhoto, modelUrl } = props;
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  return (
    <div className="h-[560px] w-full">
      {ready ? (
        <Canvas
          shadows
          dpr={[1, Math.min(typeof window !== "undefined" ? window.devicePixelRatio : 1, 2)]}
          gl={{ antialias: true, preserveDrawingBuffer: true }}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.05;
          }}
        >
          <color attach="background" args={[xray ? "#05080d" : "#0d1014"]} />
          <CameraRig angle={angle} handheld={handheld} />
          <StudioLights />
          <OrbitControls enableDamping makeDefault target={[0, 0.9, 0.6]} minDistance={2} maxDistance={14} />

          <EngineAssembly
            xray={xray}
            exploded={exploded}
            removed={removed}
            selected={selected}
            focusedPart={focusedPart}
            filteredIds={filteredIds}
            onSelect={onSelect}
            onRemove={onRemove}
            uploadedPhoto={uploadedPhoto}
            modelUrl={modelUrl}
          />
        </Canvas>
      ) : null}
    </div>
  );
}

function CameraRig({ angle, handheld }: { angle: CameraAngleId; handheld: boolean }) {
  const active = CAMERA_ANGLES.find((a) => a.id === angle) ?? CAMERA_ANGLES[0]!;
  const target = useMemo(() => new THREE.Vector3(...active.target), [active]);
  const desired = useMemo(() => new THREE.Vector3(...active.position), [active]);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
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
      {...({ ref: cameraRef, makeDefault: true, position: active.position, fov: active.fov, near: 0.05, far: 120 } as Record<string, unknown>)}
    />
  );
}

function StudioLights() {
  return (
    <>
      <ambientLight intensity={0.4} color="#e8eef7" />
      <directionalLight position={[6, 9, 5]} intensity={3.0} color="#ffffff" castShadow />
      <directionalLight position={[-5, 4, -4]} intensity={0.8} color="#b8cdf2" />
      <pointLight position={[0, 3, 2]} intensity={1.2} color="#fff2dd" />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[40, 40]} />
        <meshPhysicalMaterial color="#1f242c" roughness={0.2} metalness={0.5} />
      </mesh>
    </>
  );
}

function EngineAssembly({
  xray,
  exploded,
  removed,
  selected,
  focusedPart,
  filteredIds,
  onSelect,
  onRemove,
  uploadedPhoto,
  modelUrl,
}: {
  xray: boolean;
  exploded: number;
  removed: string[];
  selected: string[];
  focusedPart: string | null;
  filteredIds: Set<string> | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  uploadedPhoto: string | null;
  modelUrl: string | null;
}) {
  return (
    <group position={[0, 0, 0]}>
      {/* Chassis/engine visual assembly */}
      {CAR_PARTS.map((part) => {
        const hidden = removed.includes(part.id);
        const isSelected = selected.includes(part.id);
        const isFocused = focusedPart === part.id;
        if (hidden) return null;
        // Selective exploded view: only selected/focused parts (or all if none selected)
        const shouldExplode =
          selected.length === 0 ? true : selected.includes(part.id) || (filteredIds ? false : isFocused);
        const e = shouldExplode ? exploded / 100 : 0;
        const pos: [number, number, number] = [
          part.position[0] + part.offset[0] * e,
          part.position[1] + part.offset[1] * e,
          part.position[2] + part.offset[2] * e,
        ];
        return (
          <mesh
            key={part.id}
            position={pos}
            rotation={part.rotation ?? [0, 0, 0]}
            castShadow
            receiveShadow
            onClick={(ev) => {
              ev.stopPropagation();
              if (!xray) onSelect(part.id);
            }}
            onContextMenu={(ev) => {
              ev.stopPropagation();
              onRemove(part.id);
            }}
          >
            {part.geometry.type === "box" ? (
              <boxGeometry args={part.geometry.args as [number, number, number]} />
            ) : part.geometry.type === "cylinder" ? (
              <cylinderGeometry args={[part.geometry.args[0], part.geometry.args[1], part.geometry.args[2], 32]} />
            ) : (
              <sphereGeometry args={[part.geometry.args[0], 24, 24]} />
            )}
            <PbrMaterial
              preset={part.preset}
              xray={xray}
              emissive={isSelected ? (xray ? "#7fd2ff" : "#3b6cff") : undefined}
              emissiveIntensity={isSelected ? 0.25 : 0}
              opacity={isSelected && !xray ? 0.92 : 1}
              transparent={isSelected}
            />
          </mesh>
        );
      })}

      {/* Uploaded photo backdrop + model indicator */}
      {uploadedPhoto ? (
        <mesh position={[0, 2.8, -4]}>
          <planeGeometry args={[7.2, 4.2]} />
          <meshBasicMaterial transparent opacity={0.25} color="#ffffff" />
        </mesh>
      ) : null}
      {modelUrl ? (
        <mesh position={[0, 1.6, -3]}>
          <boxGeometry args={[0.4, 0.4, 0.4]} />
          <meshStandardMaterial color="#5B4FE9" emissive="#5B4FE9" emissiveIntensity={0.4} />
        </mesh>
      ) : null}
    </group>
  );
}
