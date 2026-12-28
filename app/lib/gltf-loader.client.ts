/**
 * Panda Draft — configured glTF loader for compressed `.glb` models.
 *
 * Wires THREE `GLTFLoader` together with:
 *   - `DRACOLoader`  — decodes Draco-compressed meshes (KHR_draco_mesh_compression)
 *   - `MeshoptDecoder` — decodes meshopt-compressed buffers produced by
 *     `gltfpack -cc` (EXT_meshopt_compression) — the key piece of the C++ pipeline.
 *
 * The DRACO decoder files are served from `public/draco/`. Meshopt is bundled
 * from three's examples via an inline dynamic import so no extra asset copy is
 * required.
 *
 * Usage:
 *   const { scene } = await loadCompressedGlb(url);
 */

import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

let cachedLoader: GLTFLoader | null = null;

/** Returns a singleton GLTFLoader configured with DRACO + Meshopt decoders. */
export function getCompressedGltfLoader(): GLTFLoader {
  if (cachedLoader) return cachedLoader;

  const loader = new GLTFLoader();

  // Draco compression — the decoder files live in public/draco/.
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath("/draco/");
  dracoLoader.setDecoderConfig({ type: "wasm" });
  dracoLoader.preload();
  loader.setDRACOLoader(dracoLoader);

  // Meshopt compression (`gltfpack -cc` output) — decoded synchronously in JS.
  loader.setMeshoptDecoder(MeshoptDecoder);

  cachedLoader = loader;
  return loader;
}

/** Loads a Draco/Meshopt-compressed `.glb` through the configured loader. */
export function loadCompressedGlb(url: string): Promise<GLTF> {
  return getCompressedGltfLoader().loadAsync(url);
}

/** True when a URL looks like a `.glb` model path. */
export function isGlbUrl(url: string): boolean {
  return /\.glb(?:\.cc)?(?:\?|$)/i.test(url) || url.startsWith("blob:") || url.startsWith("data:");
}