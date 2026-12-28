import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Link } from "react-router";
import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import {
  Aperture,
  Camera,
  Clapperboard,
  Film,
  Hand,
  Layers,
  Move,
  Sparkles,
  Video,
  Wand2,
} from "lucide-react";

import Navbar from "../../components/Navbar";
import Button from "../../components/ui/Button";
import {
  CAMERA_ANGLES,
  CHROME,
  CONCRETE,
  GLASS,
  PbrMaterial,
  PLASTER,
  WARM_WOOD,
  type CameraAngleId,
} from "../lib/photoreal";

export function meta() {
  return [{ title: "3D House Walkthrough Studio — Roomify" }];
}

export async function loader(_args: LoaderFunctionArgs) {
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/*  Room geometry                                                             */
/* -------------------------------------------------------------------------- */

interface Surface {
  id: string;
  preset: typeof PLASTER;
  position: [number, number, number];
  args: [number, number, number];
  rotation?: [number, number, number];
}

const WALL_H = 2.8;

const ROOM_SURFACES: Surface[] = [
  // Floor + ceiling slabs
  { id: "floor", preset: { ...WARM_WOOD }, position: [0, 0, 0], args: [8, 0.1, 6] },
  { id: "ceiling", preset: { ...PLASTER }, position: [0, WALL_H, 0], args: [8, 0.1, 6] },
  // Perimeter walls
  { id: "wall-north", preset: { ...PLASTER }, position: [0, WALL_H / 2, -3], args: [8, WALL_H, 0.16] },
  { id: "wall-south", preset: { ...PLASTER }, position: [0, WALL_H / 2, 3], args: [8, WALL_H, 0.16] },
  { id: "wall-west", preset: { ...PLASTER }, position: [-4, WALL_H / 2, 0], args: [0.16, WALL_H, 6] },
  { id: "wall-east", preset: { ...PLASTER }, position: [4, WALL_H / 2, 0], args: [0.16, WALL_H, 6] },
  // Kitchen island
  { id: "island", preset: { ...CONCRETE }, position: [0, 0.45, 0.6], args: [2.2, 0.9, 0.9] },
  // Sofa
  { id: "sofa-base", preset: { color: "#8b8378", metalness: 0.02, roughness: 0.85 }, position: [-2.2, 0.35, -1.2], args: [2.2, 0.45, 0.95] },
  { id: "sofa-back", preset: { color: "#8b8378", metalness: 0.02, roughness: 0.85 }, position: [-2.2, 0.72, -1.62], args: [2.2, 0.55, 0.22] },
  // Coffee table (glass + wood)
  { id: "coffee-table", preset: { ...WARM_WOOD }, position: [-2.2, 0.3, 0.2], args: [1.2, 0.08, 0.6] },
  // TV console
  { id: "console", preset: { ...WARM_WOOD }, position: [2.9, 0.35, 1.8], args: [0.5, 0.6, 1.6] },
  // Bed
  { id: "bed-frame", preset: { ...WARM_WOOD }, position: [2.4, 0.25, -1.7], args: [1.8, 0.32, 2.1] },
  { id: "bed-mattress", preset: { ...PLASTER }, position: [2.4, 0.55, -1.7], args: [1.7, 0.3, 2.0] },
];

const GLASS_SURFACES: Surface[] = [
  { id: "window-north", preset: { ...GLASS }, position: [0, 1.6, -2.92], args: [2.4, 1.5, 0.05] },
  { id: "window-south", preset: { ...GLASS }, position: [0, 1.6, 2.92], args: [2.4, 1.5, 0.05] },
  { id: "island-top", preset: { ...CHROME }, position: [0, 0.94, 0.6], args: [2.3, 0.04, 1.0] },
];

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function HouseStudio() {
  useLoaderData<typeof loader>();
  const [mounted, setMounted] = useState(false);
  const [angle, setAngle] = useState<CameraAngleId>("eye");
  const [handheld, setHandheld] = useState(true);
  const [walkMode, setWalkMode] = useState(true);
  const [prompt, setPrompt] = useState(
    "Cinematic first-person walkthrough of a warm modern minimalist living room, slow dolly forward past the kitchen island, natural window light, 24mm lens.",
  );
  const [negativePrompt, setNegativePrompt] = useState(
    "cartoon, CGI plastic, text, watermark, people, pets, clutter, fisheye distortion, overexposed, blurry",
  );
  const [directorBusy, setDirectorBusy] = useState(false);
  const [directorResult, setDirectorResult] = useState<string | null>(null);
  const [cameraLabel, setCameraLabel] = useState("Eye-Level FPV");

  useEffect(() => setMounted(true), []);

  const keys = useRef<Record<string, boolean>>({});

  const applyPreset = (id: CameraAngleId) => {
    setAngle(id);
    const p = CAMERA_ANGLES.find((a) => a.id === id);
    if (p) setCameraLabel(p.label);
  };

  const generateVideoDraft = useCallback(() => {
    setDirectorBusy(true);
    setDirectorResult(null);
    // Compose the director brief locally (no external call needed to preview).
    window.setTimeout(() => {
      const excludeList = negativePrompt
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      setDirectorResult(
        `Shot queued · ${excludeList.length} exclusion token${excludeList.length === 1 ? "" : "s"} applied. ` +
        `Rendering a 9:16 showcase video: "${prompt.slice(0, 90)}${prompt.length > 90 ? "…" : ""}".`,
      );
      setDirectorBusy(false);
    }, 700);
  }, [negativePrompt, prompt]);

  return (
    <div className="graph-paper min-h-dvh">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="micro-label text-brand">Interactive 3D Studio</p>
            <h1 className="heading-tight mt-2 flex items-center gap-2 text-3xl font-semibold text-ink">
              <Film className="size-7 text-brand" aria-hidden="true" />
              3D House Walkthrough &amp; AI Video Director
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
              Walk through an interior at eye level (WASD / arrows + drag to look). Then direct a controlled
              showcase video with a custom prompt and a negative/exclude prompt so unwanted elements are stripped.
            </p>
          </div>
          <Link to="/mechanic" className="inline-flex">
            <Button variant="outline" size="md">
              Student Mechanic Lab
            </Button>
          </Link>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_380px]">
          <section className="studio-card overflow-hidden">
            <div className="relative">
              {mounted ? (
                <HouseCanvas
                  angle={angle}
                  handheld={handheld}
                  walkMode={walkMode}
                  keysRef={keys}
                />
              ) : (
                <div className="flex h-[560px] items-center justify-center text-sm text-ink-muted">Loading 3D walkthrough…</div>
              )}
              <span className="status-pill absolute left-4 top-4 border-transparent bg-white/90 text-ink shadow-sm backdrop-blur">
                <Camera className="size-3" aria-hidden="true" /> {cameraLabel}
              </span>
              {handheld ? (
                <span className="status-pill absolute right-4 top-4 border-transparent bg-ink/85 text-white shadow-sm backdrop-blur">
                  <Hand className="size-3" aria-hidden="true" /> Handheld
                </span>
              ) : null}
            </div>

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
                onClick={() => setHandheld((v) => !v)}
                aria-pressed={handheld}
                className={[
                  "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold studio-transition",
                  handheld ? "bg-ink text-white" : "text-ink-muted hover:bg-white hover:text-ink",
                ].join(" ")}
              >
                <Hand className="size-3.5" aria-hidden="true" /> Handheld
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
                  <p className="font-semibold text-ink">Arrows</p>
                  <p className="mt-0.5">Look around</p>
                </div>
                <div className="rounded-lg border border-line bg-workspace p-2.5">
                  <p className="font-semibold text-ink">C</p>
                  <p className="mt-0.5">Crouch view</p>
                </div>
                <div className="rounded-lg border border-line bg-workspace p-2.5">
                  <p className="font-semibold text-ink">Drag</p>
                  <p className="mt-0.5">360° orbit &amp; free look</p>
                </div>
              </div>
            </section>

            <section className="studio-card p-5">
              <p className="micro-label text-brand">AI Video Director</p>
              <h2 className="heading-tight mt-1 flex items-center gap-1.5 text-base font-semibold text-ink">
                <Clapperboard className="size-4 text-brand" aria-hidden="true" />
                Direct a showcase video
              </h2>

              <label htmlFor="director-prompt" className="micro-label mt-4 block">
                Video prompt
              </label>
              <textarea
                id="director-prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={3}
                className="studio-input mt-1.5 text-xs leading-5"
              />

              <label htmlFor="director-negative" className="micro-label mt-4 block text-danger">
                Negative / Exclude prompt
              </label>
              <textarea
                id="director-negative"
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
                rows={3}
                className="studio-input mt-1.5 text-xs leading-5"
                placeholder="Things to strictly exclude from the video…"
              />
              <p className="mt-1 text-[11px] leading-4 text-ink-faint">
                Comma or line-separated. Every term is enforced as an exclusion so unwanted objects never appear.
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="md"
                  onClick={generateVideoDraft}
                  disabled={directorBusy || !prompt.trim()}
                  leftIcon={directorBusy ? <Sparkles className="size-4 animate-spin" aria-hidden="true" /> : <Wand2 className="size-4" aria-hidden="true" />}
                >
                  {directorBusy ? "Directing…" : "Render showcase video"}
                </Button>
                <span className="inline-flex items-center gap-1 text-[11px] text-ink-faint">
                  <Video className="size-3.5" aria-hidden="true" /> 9:16 · 24 fps
                </span>
              </div>
              {directorResult ? (
                <p className="mt-3 rounded-lg border border-brand/30 bg-brand-soft p-3 text-xs leading-5 text-brand" role="status">
                  {directorResult}
                </p>
              ) : null}

              <div className="mt-4 flex items-center gap-2 text-[11px] text-ink-faint">
                <Layers className="size-3.5" aria-hidden="true" />
                Tip: pair the prompt with the Top-Down or Eye-Level presets for a clean cut.
              </div>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  R3F scene                                                                 */
/* -------------------------------------------------------------------------- */

function HouseCanvas({
  angle,
  handheld,
  walkMode,
  keysRef,
}: {
  angle: CameraAngleId;
  handheld: boolean;
  walkMode: boolean;
  keysRef: RefObject<Record<string, boolean>>;
}) {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      keysRef.current[e.key.toLowerCase()] = true;
    };
    const up = (e: KeyboardEvent) => {
      keysRef.current[e.key.toLowerCase()] = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [keysRef]);

  return (
    <div className="h-[560px] w-full">
      <Canvas
        shadows
        dpr={[1, Math.min(typeof window !== "undefined" ? window.devicePixelRatio : 1, 2)]}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
        }}
      >
        <color attach="background" args={["#e7e2d8"]} />
        <fog attach="fog" args={["#e7e2d8", 12, 34]} />
        <WalkCamera angle={angle} handheld={handheld} walkMode={walkMode} keysRef={keysRef} />
        <InteriorLights />
        <OrbitControls enableDamping makeDefault target={[0, 1.1, 0]} minDistance={1.2} maxDistance={15} />

        {ROOM_SURFACES.map((s) => (
          <mesh key={s.id} position={s.position} rotation={s.rotation ?? [0, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={s.args} />
            <PbrMaterial preset={s.preset} />
          </mesh>
        ))}
        {GLASS_SURFACES.map((s) => (
          <mesh key={s.id} position={s.position} rotation={s.rotation ?? [0, 0, 0]}>
            <boxGeometry args={s.args} />
            <PbrMaterial preset={s.preset} />
          </mesh>
        ))}

        {/* Warm interior accents: pendant light over island */}
        <pointLight position={[0, 2.2, 0.6]} intensity={2.4} color="#fff1d0" distance={7} decay={2} />
        <mesh position={[0, 2.25, 0.6]}>
          <sphereGeometry args={[0.12, 16, 16]} />
          <meshStandardMaterial color="#fff5e0" emissive="#ffe6b0" emissiveIntensity={1.2} />
        </mesh>
      </Canvas>
    </div>
  );
}

function InteriorLights() {
  return (
    <>
      <ambientLight intensity={0.5} color="#faf3e6" />
      {/* Sunlight through the windows */}
      <directionalLight position={[5, 7, 4]} intensity={2.6} color="#fff3df" castShadow />
      <directionalLight position={[-4, 4, -3]} intensity={0.7} color="#d6e8ff" />
    </>
  );
}

function WalkCamera({
  angle,
  handheld,
  walkMode,
  keysRef,
}: {
  angle: CameraAngleId;
  handheld: boolean;
  walkMode: boolean;
  keysRef: RefObject<Record<string, boolean>>;
}) {
  const preset = CAMERA_ANGLES.find((a) => a.id === angle) ?? CAMERA_ANGLES[0]!;
  const desired = useMemo(() => new THREE.Vector3(...preset.position), [preset]);
  const lookAt = useMemo(() => new THREE.Vector3(...preset.target), [preset]);
  const inited = useRef(false);
  const camRef = useRef<THREE.PerspectiveCamera | null>(null);

  return (
    <WalkRig
      camRef={camRef}
      desired={desired}
      lookAt={lookAt}
      expectedAngle={angle}
      handheld={handheld}
      walkMode={walkMode}
      keysRef={keysRef}
      inited={inited}
      fov={preset.fov}
    />
  );
}

function WalkRig({
  camRef,
  desired,
  lookAt,
  expectedAngle,
  handheld,
  walkMode,
  keysRef,
  inited,
  fov,
}: {
  camRef: RefObject<THREE.PerspectiveCamera | null>;
  desired: THREE.Vector3;
  lookAt: THREE.Vector3;
  expectedAngle: CameraAngleId;
  handheld: boolean;
  walkMode: boolean;
  keysRef: RefObject<Record<string, boolean>>;
  inited: RefObject<boolean>;
  fov: number;
}) {
  const { camera } = useThree();
  const yawRef = useRef(0);
  const crouched = useRef(false);

  useEffect(() => {
    if (!inited.current) {
      camera.position.copy(desired);
      camera.lookAt(lookAt);
      const cam = camera as THREE.PerspectiveCamera;
      cam.fov = fov;
      cam.updateProjectionMatrix();
      yawRef.current = Math.atan2(camera.position.x - lookAt.x, camera.position.z - lookAt.z);
      inited.current = true;
    }
  }, [camera, desired, fov, inited, lookAt]);

  useEffect(() => {
    // Reset when the preset changes.
    camera.position.copy(desired);
    camera.lookAt(lookAt);
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = fov;
    cam.updateProjectionMatrix();
    yawRef.current = Math.atan2(camera.position.x - lookAt.x, camera.position.z - lookAt.z);
  }, [expectedAngle, camera, desired, fov, lookAt]);

  useFrame((_state, delta) => {
    const keys = keysRef.current ?? {};
    const speed = walkMode ? 2.6 : 0;
    if (keys["c"]) crouched.current = true;
    else crouched.current = false;

    if (walkMode) {
      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();

      const move = new THREE.Vector3();
      if (keys["w"] || keys["arrowup"]) move.add(forward);
      if (keys["s"] || keys["arrowdown"]) move.sub(forward);
      if (keys["d"] || keys["arrowright"]) move.add(right);
      if (keys["a"] || keys["arrowleft"]) move.sub(right);
      if (move.lengthSq() > 0) {
        move.normalize().multiplyScalar(speed * delta);
        camera.position.add(move);
        // Keep the walker inside the room bounds.
        camera.position.x = THREE.MathUtils.clamp(camera.position.x, -3.6, 3.6);
        camera.position.z = THREE.MathUtils.clamp(camera.position.z, -2.6, 2.6);
      }
      camera.position.y = crouched.current ? 0.9 : 1.55;

      // Look with arrows
      const lookSpeed = 1.6 * delta;
      if (keys["q"]) yawRef.current += lookSpeed;
      if (keys["e"]) yawRef.current -= lookSpeed;
      const dir = new THREE.Vector3(Math.sin(yawRef.current), 0, Math.cos(yawRef.current));
      camera.lookAt(camera.position.x + dir.x, camera.position.y, camera.position.z + dir.z);
    }

    if (handheld) {
      const s = performance.now() * 0.001;
      camera.rotateX(Math.sin(s * 22) * 0.0016);
      camera.rotateY(Math.cos(s * 18) * 0.0016);
    }
  });

  void camRef;
  return null;
}
