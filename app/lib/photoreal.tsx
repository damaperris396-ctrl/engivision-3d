import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useThree, type ThreeElements } from "@react-three/fiber";
import { Environment, Lightformer, PerspectiveCamera, ContactShadows } from "@react-three/drei";
import { EffectComposer, Bloom, DepthOfField, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";

/**
 * Shared photorealistic rendering + camera pipeline for the Mechanic Lab and
 * the House Walkthrough Studio.
 *
 * Aesthetic goals:
 *  - "Sony A7R V" look: natural real-world lighting, shallow depth of field,
 *    sharp focus on the subject, candid / unedited documentary photo feel —
 *    never cartoon or stylised.
 *  - PBR materials (MeshPhysicalMaterial), planar-ish floor reflections via
 *    contact shadows + reflective floor, subtle bloom, ACES Filmic grading.
 *  - 360° orbit + free look, optional handheld micro-shake, camera angle presets.
 */

/* -------------------------------------------------------------------------- */
/*  Camera presets                                                            */
/* -------------------------------------------------------------------------- */

export type CameraAngleId = "hero" | "eye" | "macro" | "top" | "under";

export interface CameraAngle {
  id: CameraAngleId;
  label: string;
  /** Position [x, y, z] */
  position: [number, number, number];
  /** Look-at target [x, y, z] */
  target: [number, number, number];
  fov: number;
}

export const CAMERA_ANGLES: CameraAngle[] = [
  { id: "hero", label: "Hero 3/4", position: [4.6, 2.6, 5.4], target: [0, 0.9, 0], fov: 38 },
  { id: "eye", label: "Eye-Level FPV", position: [0, 1.55, 5.2], target: [0, 1.1, 0], fov: 50 },
  { id: "macro", label: "Macro Close-Up", position: [1.15, 1.05, 1.9], target: [0, 0.85, 0], fov: 30 },
  { id: "top", label: "Top-Down", position: [0.001, 6.4, 0.001], target: [0, 0.6, 0], fov: 42 },
  { id: "under", label: "Under-Chassis", position: [0, 0.18, 3.4], target: [0, 0.55, 0], fov: 46 },
];

/* -------------------------------------------------------------------------- */
/*  Procedural PBR textures (no external assets required)                     */
/* -------------------------------------------------------------------------- */

let cachedTextures: { roughness: THREE.Texture; microNormal: THREE.Texture } | null = null;

function makeNoiseTexture(size = 256, roughness = 0.85, tint = 0.5): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = Math.floor(120 + Math.random() * 110 * (1 - roughness * 0.5) + tint * 40);
    image.data[i] = v;
    image.data[i + 1] = v;
    image.data[i + 2] = v;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Returns shared procedural roughness / normal-ish micro-imperfection maps so
 * every surface shows subtle real-world grain instead of a flat CGI sheen.
 */
export function getPbrMaps(): { roughnessMap: THREE.Texture; microNormal: THREE.Texture } {
  if (cachedTextures) {
    return {
      roughnessMap: cachedTextures.roughness,
      microNormal: cachedTextures.microNormal,
    };
  }
  const roughness = makeNoiseTexture(256, 0.7);
  const microNormal = makeNoiseTexture(256, 0.55);
  roughness.repeat.set(2, 2);
  microNormal.repeat.set(3, 3);
  cachedTextures = { roughness, microNormal };
  return { roughnessMap: roughness, microNormal };
}

/* -------------------------------------------------------------------------- */
/*  PBR material presets                                                      */
/* -------------------------------------------------------------------------- */

export interface PbrPreset {
  color: string;
  metalness: number;
  roughness: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  transmission?: number;
  ior?: number;
  thickness?: number;
}

export const CAR_PAINT: PbrPreset = {
  color: "#2a3440",
  metalness: 0.72,
  roughness: 0.32,
  clearcoat: 1,
  clearcoatRoughness: 0.12,
};

export const ENGINE_ALLOY: PbrPreset = {
  color: "#9aa3ad",
  metalness: 0.88,
  roughness: 0.36,
  clearcoat: 0.2,
};

export const RUBBER: PbrPreset = { color: "#121417", metalness: 0.1, roughness: 0.82 };
export const CHROME: PbrPreset = { color: "#d7dee6", metalness: 0.95, roughness: 0.18, clearcoat: 1 };
export const GLASS: PbrPreset = {
  color: "#cfe4f5",
  metalness: 0,
  roughness: 0.08,
  transmission: 0.75,
  ior: 1.4,
  thickness: 0.5,
};
export const WARM_WOOD: PbrPreset = { color: "#9c6b3f", metalness: 0.05, roughness: 0.55 };
export const PLASTER: PbrPreset = { color: "#e9e4da", metalness: 0.02, roughness: 0.9 };
export const CONCRETE: PbrPreset = { color: "#8f9296", metalness: 0.05, roughness: 0.85 };

/**
 * Photoreal PBR material using MeshPhysicalMaterial + shared micro-imperfection
 * maps. Optionally switches into an X-ray technical shader look.
 */
export function PbrMaterial({
  preset,
  xray = false,
  ...props
}: { preset: PbrPreset; xray?: boolean } & ThreeElements["meshPhysicalMaterial"]) {
  const { roughnessMap, microNormal } = getPbrMaps();
  if (xray) {
    return (
      <meshPhysicalMaterial
        color="#7fd2ff"
        metalness={0.1}
        roughness={0.3}
        transparent
        opacity={0.16}
        depthWrite={false}
        side={THREE.DoubleSide}
        wireframe={false}
        {...props}
      />
    );
  }
  return (
    <meshPhysicalMaterial
      color={preset.color}
      metalness={preset.metalness}
      roughness={preset.roughness}
      clearcoat={preset.clearcoat ?? 0}
      clearcoatRoughness={preset.clearcoatRoughness ?? 0.2}
      transmission={preset.transmission ?? 0}
      ior={preset.ior ?? 1.5}
      thickness={preset.thickness ?? 0}
      emissive={preset.emissive ?? "#000000"}
      emissiveIntensity={preset.emissiveIntensity ?? 0}
      roughnessMap={roughnessMap}
      normalMap={microNormal}
      normalScale={new THREE.Vector2(0.15, 0.15)}
      envMapIntensity={1.1}
      {...props}
    />
  );
}

/* -------------------------------------------------------------------------- */
/*  Handheld camera micro-shake                                               */
/* -------------------------------------------------------------------------- */

function HandheldRig({
  enabled,
  strength = 1,
}: {
  enabled: boolean;
  strength?: number;
}) {
  const { camera } = useThree();
  const base = useRef<{ pos: THREE.Vector3; quat: THREE.Quaternion } | null>(null);
  const t = useRef(0);

  useEffect(() => {
    base.current = { pos: camera.position.clone(), quat: camera.quaternion.clone() };
    return () => {
      base.current = null;
    };
  }, [camera]);

  useFrame((_, delta) => {
    if (!enabled) return;
    t.current += delta;
    const amp = 0.0025 * strength;
    const s = t.current;
    camera.rotateX(Math.sin(s * 24) * amp);
    camera.rotateY(Math.cos(s * 19) * amp);
    camera.position.x += Math.sin(s * 31) * amp * 0.6;
    camera.position.y += Math.cos(s * 27) * amp * 0.6;
  });

  return null;
}

/* -------------------------------------------------------------------------- */
/*  Studio environment (real-world light)                                     */
/* -------------------------------------------------------------------------- */

function StudioLighting({ mood = "showroom" }: { mood?: "showroom" | "interior" | "garage" }) {
  const keyColor = mood === "interior" ? "#fff1dc" : mood === "garage" ? "#dbe7ff" : "#ffffff";
  return (
    <>
      <ambientLight intensity={0.35} color="#e8eef7" />
      <directionalLight
        position={[6, 9, 5]}
        intensity={mood === "interior" ? 2.4 : 3.1}
        color={keyColor}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-bias={-0.0004}
        shadow-camera-near={0.5}
        shadow-camera-far={30}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
      />
      <directionalLight position={[-5, 4, -4]} intensity={0.8} color="#b8cdf2" />
      {/* Softbox-style environment with Lightformers for specular highlights */}
      <Environment resolution={256} frames={1}>
        <group rotation={[-Math.PI / 3, 0, 1]}>
          <Lightformer form="circle" intensity={4} color="#ffffff" scale={8} position={[0, 5, -9]} target={[0, 0, 0]} />
          <Lightformer form="rect" intensity={2.4} color="#ffe9cc" scale={[10, 2, 1]} position={[-5, 1, -1]} rotation-y={Math.PI / 2} />
          <Lightformer form="rect" intensity={2.4} color="#d6e8ff" scale={[10, 2, 1]} position={[10, 1, 0]} rotation-y={-Math.PI / 2} />
        </group>
      </Environment>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  Shared stage: Canvas + post-processing + camera controls                  */
/* -------------------------------------------------------------------------- */

export interface PhotorealStageProps {
  children: ReactNode;
  angle: CameraAngleId;
  handheld: boolean;
  /** Disable the DOF bokeh for technical x-ray inspection readability. */
  xray?: boolean;
  /** Background/scene mood. */
  mood?: "showroom" | "interior" | "garage";
  /** Floor color under the subject. */
  floor?: "concrete" | "wood" | "showroom" | "interior";
  className?: string;
}

function CameraRig({ angle, handheld }: { angle: CameraAngleId; handheld: boolean }) {
  const { camera } = useThree();
  const target = useRef(new THREE.Vector3());
  const desiredPos = useRef(new THREE.Vector3());
  const desiredFov = useRef(38);
  const preset = CAMERA_ANGLES.find((a) => a.id === angle) ?? CAMERA_ANGLES[0]!;

  useEffect(() => {
    desiredPos.current.set(...preset.position);
    target.current.set(...preset.target);
    desiredFov.current = preset.fov;
  }, [preset]);

  const initialised = useRef(false);

  useFrame((_state, delta) => {
    if (!initialised.current) {
      camera.position.copy(desiredPos.current);
      camera.lookAt(target.current);
      const cam = camera as THREE.PerspectiveCamera;
      cam.fov = desiredFov.current;
      cam.updateProjectionMatrix();
      initialised.current = true;
      return;
    }
    // Smoothly ease toward the preset when the user hasn't been orbiting.
    if (!handheld) {
      camera.position.lerp(desiredPos.current, Math.min(1, delta * 4));
      const cam = camera as THREE.PerspectiveCamera;
      if (Math.abs(cam.fov - desiredFov.current) > 0.05) {
        cam.fov += (desiredFov.current - cam.fov) * Math.min(1, delta * 4);
        cam.updateProjectionMatrix();
      }
    }
  });

  return (
    <>
      <PerspectiveCamera makeDefault position={preset.position} fov={preset.fov} near={0.05} far={120} />
      <HandheldRig enabled={handheld} />
    </>
  );
}

/**
 * The shared photorealistic canvas. Includes:
 *  - ACES Filmic tone mapping + subtle bloom + vignette
 *  - Shallow Depth of Field ("Sony A7R V" bokeh) — disabled in X-ray mode
 *  - Soft contact shadows and a reflective floor plane
 *  - 360° orbit + free-look controls
 */
export function PhotorealStage({
  children,
  angle,
  handheld,
  xray = false,
  mood = "showroom",
  floor = "showroom",
  className,
}: PhotorealStageProps) {
  const floorColor = floor === "wood" ? "#6f4a2a" : floor === "interior" ? "#d8d2c6" : floor === "concrete" ? "#8f9296" : "#1f242c";
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  return (
    <div className={className ?? "h-[560px] w-full"}>
      {ready ? (
        <Canvas
          shadows
          dpr={[1, 2]}
          gl={{ antialias: true, preserveDrawingBuffer: true, toneMappingExposure: 1.0 }}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.05;
            gl.outputColorSpace = THREE.SRGBColorSpace;
          }}
        >
          <color attach="background" args={[mood === "interior" ? "#e7e2d8" : "#0d1014"]} />
          <fog attach="fog" args={[mood === "interior" ? "#e7e2d8" : "#0d1014", 14, 42]} />

          <CameraRig angle={angle} handheld={handheld} />
          <StudioLighting mood={mood} />

          {/* Reflective floor + soft contact shadows */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
            <planeGeometry args={[60, 60]} />
            <meshPhysicalMaterial
              color={floorColor}
              roughness={floor === "showroom" ? 0.18 : 0.6}
              metalness={floor === "showroom" ? 0.5 : 0.1}
              clearcoat={floor === "showroom" ? 0.8 : 0.2}
              envMapIntensity={0.8}
            />
          </mesh>
          <ContactShadows position={[0, 0.002, 0]} opacity={0.55} scale={14} blur={2.4} far={5} resolution={1024} color="#000000" />

          <Suspense fallback={null}>{children}</Suspense>

          <EffectComposer multisampling={4}>
            <Bloom intensity={xray ? 0.2 : 0.45} luminanceThreshold={0.85} luminanceSmoothing={0.2} mipmapBlur />
            {xray ? (
              <></>
            ) : (
              <DepthOfField focusDistance={0.012} focalLength={0.045} bokehScale={3.2} height={480} />
            )}
            <Vignette eskil={false} offset={0.3} darkness={0.55} />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          </EffectComposer>
        </Canvas>
      ) : (
        <div className="flex h-full w-full items-center justify-center rounded-xl border border-line bg-workspace text-sm text-ink-muted">
          Preparing photorealistic viewport…
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Primitive helpers                                                         */
/* -------------------------------------------------------------------------- */

export interface PartProps {
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number] | number;
  preset: PbrPreset;
  xray?: boolean;
  explodedOffset?: number;
  onClick?: (event: { stopPropagation: () => void }) => void;
  children?: ReactNode;
}

export function ExplodedGroup({
  offset = 0,
  exploded = 0,
  children,
}: {
  offset?: number;
  exploded?: number;
  children: ReactNode;
}) {
  const group = useRef<THREE.Group>(null);
  const base = useRef<[number, number, number] | null>(null);
  useFrame(() => {
    if (!group.current) return;
    if (!base.current) base.current = [group.current.position.x, group.current.position.y, group.current.position.z];
    // We translate each child part along its own offset via scale on the wrapper's position.
    group.current.position.y = base.current[1] + offset * (exploded / 100);
  });
  return <group ref={group}>{children}</group>;
}

/** Cleans up GPU geometry/materials/textures when a procedural tree unmounts. */
export function disposeThreeChildren(root: THREE.Object3D | null): void {
  if (!root) return;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
}
