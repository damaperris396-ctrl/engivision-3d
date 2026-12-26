import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";

const host = document.querySelector("#canvas-host");
const loadingState = document.querySelector("#loading-state");
const webglError = document.querySelector("#webgl-error");
const modelSelect = document.querySelector("#model-select");
const fileInput = document.querySelector("#model-file-input");
const sectionPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
const sectionPlaneBack = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
const sectionAxes = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};
const scene = new THREE.Scene();
scene.background = new THREE.Color("#171a20");

const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 1000);
camera.position.set(6.2, 4.7, 7.4);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
} catch (error) {
  console.error("Unable to initialize the WebGL renderer.", error);
  loadingState.hidden = true;
  webglError.hidden = false;
}

if (renderer) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);
}

const controls = renderer ? new OrbitControls(camera, renderer.domElement) : null;
if (controls) {
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 2.8;
  controls.maxDistance = 18;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.target.set(0, 0.65, 0);
}

const ambient = new THREE.HemisphereLight(0xc5d5ef, 0x343038, 1.1);
scene.add(ambient);
const keyLight = new THREE.DirectionalLight(0xffedcf, 3.4);
keyLight.position.set(4, 7, 5);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.left = -7;
keyLight.shadow.camera.right = 7;
keyLight.shadow.camera.top = 7;
keyLight.shadow.camera.bottom = -7;
keyLight.shadow.bias = -0.0004;
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0x9bbdff, 1.5);
fillLight.position.set(-5, 3, -4);
scene.add(fillLight);
const rimLight = new THREE.DirectionalLight(0xffffff, 2);
rimLight.position.set(0, 5, -6);
scene.add(rimLight);

const grid = new THREE.GridHelper(16, 32, 0x555a64, 0x343840);
grid.position.y = -0.015;
scene.add(grid);
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.ShadowMaterial({ opacity: 0.24 }),
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.025;
floor.receiveShadow = true;
scene.add(floor);

const material = new THREE.MeshStandardMaterial({
  color: 0x929eaa,
  metalness: 0.78,
  roughness: 0.28,
});
const darkMaterial = new THREE.MeshStandardMaterial({
  color: 0x303844,
  metalness: 0.62,
  roughness: 0.33,
});
const accentMaterial = new THREE.MeshStandardMaterial({
  color: 0x8cad60,
  metalness: 0.46,
  roughness: 0.31,
});

const measurementGroup = new THREE.Group();
scene.add(measurementGroup);
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const materialSurfaceStates = new WeakMap();
const sharedMaterials = new Set([material, darkMaterial, accentMaterial]);
let activeModel = new THREE.Group();
let modelName = "housing";
let activeModelIsCustom = false;
let materialModeEnabled = true;
let modelMeshes = [];
let explosionEntries = [];
let explodeAmount = 0;
let modelBounds = new THREE.Box3();
let modelDiameter = 3;
let selectedMesh = null;
let selectedOriginalMaterials = null;
let selectedHighlightMaterials = null;
let sectionEnabled = false;
let sectionAxis = "x";
let measureMode = false;
let measurementStart = null;
let measurementStartMarker = null;
let loadSequence = 0;
let currentModelLabel = "Housing assembly";
let cameraAnimation;
scene.add(activeModel);

function mesh(geometry, surface = material, parent = activeModel, position = [0, 0, 0], rotation = [0, 0, 0]) {
  const object = new THREE.Mesh(geometry, surface);
  object.position.set(...position);
  object.rotation.set(...rotation);
  object.castShadow = true;
  object.receiveShadow = true;
  object.name = `Part ${String(parent.children.length + 1).padStart(2, "0")}`;
  parent.add(object);
  return object;
}

function createHousing() {
  mesh(new THREE.BoxGeometry(2.4, 1.15, 1.7), material, activeModel, [0, 0.84, 0]);
  mesh(new THREE.BoxGeometry(1.7, 0.12, 1.2), darkMaterial, activeModel, [0, 1.48, 0]);
  mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.42, 48), darkMaterial, activeModel, [0, 1.75, 0]);
  mesh(new THREE.CylinderGeometry(0.27, 0.3, 0.16, 48), material, activeModel, [0, 2.03, 0]);
  mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.2, 32), accentMaterial, activeModel, [0, 2.2, 0]);
  for (const x of [-0.78, 0.78]) {
    for (const z of [-0.55, 0.55]) {
      mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.14, 20), darkMaterial, activeModel, [x, 1.49, z]);
      mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 24), darkMaterial, activeModel, [x, 0.18, z]);
    }
  }
  mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.25, 48), darkMaterial, activeModel, [1.24, 0.9, 0], [0, 0, Math.PI / 2]);
  mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.29, 48), material, activeModel, [1.49, 0.9, 0], [0, 0, Math.PI / 2]);
}

function createTurbine() {
  mesh(new THREE.CylinderGeometry(0.91, 0.91, 1.3, 64, 1, true), material, activeModel, [0, 0.93, 0]);
  mesh(new THREE.CylinderGeometry(0.91, 0.91, 0.12, 64), darkMaterial, activeModel, [0, 0.28, 0]);
  mesh(new THREE.CylinderGeometry(0.91, 0.91, 0.12, 64), darkMaterial, activeModel, [0, 1.58, 0]);
  mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.2, 48), accentMaterial, activeModel, [0, 0.93, 0]);
  const hub = new THREE.Group();
  hub.name = "Rotor blades";
  hub.position.y = 0.94;
  activeModel.add(hub);
  for (let index = 0; index < 9; index += 1) {
    const angle = (index / 9) * Math.PI * 2;
    const blade = mesh(new THREE.BoxGeometry(0.68, 0.09, 0.2), material, hub);
    blade.position.set(Math.cos(angle) * 0.45, 0, Math.sin(angle) * 0.45);
    blade.rotation.y = -angle;
  }
  mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.75, 32), darkMaterial, activeModel, [0, 0.93, 0]);
}

function createGear() {
  mesh(new THREE.CylinderGeometry(0.73, 0.73, 0.28, 16), material, activeModel, [0, 0.45, 0]);
  mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.38, 48), darkMaterial, activeModel, [0, 0.45, 0]);
  mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.42, 32), accentMaterial, activeModel, [0, 0.45, 0]);
  for (let index = 0; index < 16; index += 1) {
    const angle = (index / 16) * Math.PI * 2;
    const tooth = mesh(new THREE.BoxGeometry(0.27, 0.28, 0.31), material, activeModel);
    tooth.position.set(Math.cos(angle) * 0.77, 0.45, Math.sin(angle) * 0.77);
    tooth.rotation.y = -angle;
  }
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2;
    const spoke = mesh(new THREE.BoxGeometry(0.49, 0.1, 0.12), darkMaterial, activeModel);
    spoke.position.set(Math.cos(angle) * 0.47, 0.45, Math.sin(angle) * 0.47);
    spoke.rotation.y = -angle;
  }
}

const modelDefinitions = {
  housing: { title: "Precision housing", object: "Housing assembly", create: createHousing },
  turbine: { title: "Axial turbine", object: "Turbine rotor assembly", create: createTurbine },
  gear: { title: "Drive gear", object: "Helical drive gear", create: createGear },
};

function formatNumber(value) {
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: 3 });
}

function getModelBounds() {
  activeModel.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(activeModel);
}

function updateHud() {
  const bounds = getModelBounds();
  if (bounds.isEmpty()) {
    document.querySelector("#hud-mesh-count").textContent = modelMeshes.length.toLocaleString();
    document.querySelector("#triangle-count").textContent = "0";
    document.querySelector("#vertex-count").textContent = "0";
    document.querySelector("#model-dimensions").textContent = "—";
    document.querySelector("#part-count").textContent = modelMeshes.length.toLocaleString();
    return;
  }
  const atRest = explodeAmount <= 0.001;
  if (atRest) modelBounds.copy(bounds);
  const size = atRest ? modelBounds.getSize(new THREE.Vector3()) : bounds.getSize(new THREE.Vector3());
  if (atRest) modelDiameter = Math.max(size.x, size.y, size.z, 0.001);
  let triangles = 0;
  let vertices = 0;
  modelMeshes.forEach((object) => {
    const position = object.geometry?.getAttribute("position");
    if (!position) return;
    const instanceCount = object.isInstancedMesh ? object.count : 1;
    triangles += (object.geometry.index ? object.geometry.index.count : position.count) / 3 * instanceCount;
    vertices += position.count * instanceCount;
  });
  document.querySelector("#hud-mesh-count").textContent = modelMeshes.length.toLocaleString();
  document.querySelector("#triangle-count").textContent = Math.round(triangles).toLocaleString();
  document.querySelector("#vertex-count").textContent = vertices.toLocaleString();
  document.querySelector("#model-dimensions").textContent = `${formatNumber(size.x)} × ${formatNumber(size.y)} × ${formatNumber(size.z)}`;
  document.querySelector("#part-count").textContent = modelMeshes.length.toLocaleString();
}

function updateHudSelection() {
  const part = document.querySelector("#hud-part");
  const name = document.querySelector("#hud-part-name");
  if (!selectedMesh) {
    part.classList.remove("active");
    name.textContent = "None";
    name.title = "Click a part in the viewport to inspect it";
    document.querySelector("#object-name").textContent = currentModelLabel;
    document.querySelector("#measurement-title").textContent = "Point-to-point";
    return;
  }
  const partName = describePartName(selectedMesh);
  part.classList.add("active");
  if (name.textContent !== partName) {
    name.textContent = partName;
    name.title = partName;
  }
}

function setCustomMaterialMode(surface, enabled) {
  if (sharedMaterials.has(surface)) return;
  if (!materialSurfaceStates.has(surface)) {
    materialSurfaceStates.set(surface, {
      color: surface.color?.clone(),
      metalness: surface.metalness,
      roughness: surface.roughness,
      flatShading: surface.flatShading,
    });
  }
  const original = materialSurfaceStates.get(surface);
  if (enabled) {
    if (original.color && surface.color) surface.color.copy(original.color);
    if (original.metalness !== undefined) surface.metalness = original.metalness;
    if (original.roughness !== undefined) surface.roughness = original.roughness;
    if (original.flatShading !== undefined) surface.flatShading = original.flatShading;
  } else {
    surface.color?.setHex(0xd0d2d6);
    if (surface.metalness !== undefined) surface.metalness = 0;
    if (surface.roughness !== undefined) surface.roughness = 0.82;
    if (surface.flatShading !== undefined) surface.flatShading = true;
  }
  surface.needsUpdate = true;
}

function updatePartList() {
  const list = document.querySelector("#part-list");
  list.replaceChildren();
  if (!modelMeshes.length) {
    const empty = document.createElement("div");
    empty.className = "part-empty";
    empty.textContent = "No mesh parts found in this model";
    list.append(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  const visibleCount = Math.min(modelMeshes.length, 100);
  for (let index = 0; index < visibleCount; index += 1) {
    const object = modelMeshes[index];
    const item = document.createElement("button");
    item.className = "part-item";
    item.type = "button";
    item.dataset.meshIndex = String(index);
    const icon = document.createElement("span");
    icon.className = "part-item-icon";
    icon.textContent = "◇";
    const name = document.createElement("span");
    name.className = "part-item-name";
    name.textContent = describePartName(object);
    const vertices = object.geometry?.getAttribute("position")?.count ?? 0;
    const count = document.createElement("span");
    count.className = "part-item-count";
    count.textContent = `${vertices.toLocaleString()} V`;
    item.append(icon, name, count);
    item.addEventListener("click", () => selectMesh(object));
    fragment.append(item);
  }
  if (modelMeshes.length > visibleCount) {
    const more = document.createElement("div");
    more.className = "part-empty";
    more.textContent = `Showing ${visibleCount} of ${modelMeshes.length.toLocaleString()} meshes`;
    fragment.append(more);
  }
  list.append(fragment);
}

function refreshModelData() {
  activeModel.updateMatrixWorld(true);
  modelMeshes = [];
  activeModel.traverse((object) => {
    if (object.isMesh && object.geometry) modelMeshes.push(object);
  });
  const baseBounds = getModelBounds();
  modelBounds.copy(baseBounds);
  const modelCenter = baseBounds.getCenter(new THREE.Vector3());
  const rootInverse = activeModel.matrixWorld.clone().invert();
  // Explode at the outermost part level: top-level children when the model is a
  // multi-part group (so a wheel sub-group moves as one), else each mesh.
  const topLevelParts = activeModel.children.filter((child) => child !== measurementGroup);
  const useTopLevel = topLevelParts.length > 1 && topLevelParts.every((child) => child.isMesh || child.userData.aiConceptPart);
  const explodeUnits = useTopLevel ? topLevelParts : modelMeshes;
  explosionEntries = explodeUnits.map((object, index) => {
    const objectBounds = new THREE.Box3().setFromObject(object);
    const center = objectBounds.getCenter(new THREE.Vector3());
    const direction = center.clone().sub(modelCenter);
    if (direction.lengthSq() < 1e-8) {
      const angle = index * 2.399963;
      direction.set(Math.cos(angle), (index % 3) - 1, Math.sin(angle));
    }
    const size = objectBounds.getSize(new THREE.Vector3());
    return {
      object,
      parent: object.parent,
      baseMatrix: object.matrix.clone(),
      baseParentMatrix: object.parent ? object.parent.matrixWorld.clone() : null,
      baseWorldCenter: center.clone(),
      baseSize: Math.max(size.x, size.y, size.z),
      direction: direction.normalize(),
      rootDirection: direction.transformDirection(rootInverse).normalize(),
      delay: 1 - Math.min(1, center.clone().sub(modelCenter).length() / Math.max(modelDiameter, 0.001)),
    };
  });
  const wireframe = document.querySelector("#wireframe-toggle").checked;
  modelMeshes.forEach((object) => {
    const surfaces = Array.isArray(object.material) ? object.material : [object.material];
    surfaces.forEach((surface) => {
      surface.wireframe = wireframe;
      setCustomMaterialMode(surface, materialModeEnabled);
    });
  });
  updateHud();
  updatePartList();
}

function clearMeasurement() {
  while (measurementGroup.children.length) {
    const object = measurementGroup.children[0];
    measurementGroup.remove(object);
    if (!object.userData.sharedGeometry) object.geometry?.dispose();
    if (Array.isArray(object.material)) object.material.forEach((entry) => entry.dispose());
    else object.material?.dispose();
  }
  measurementStart = null;
  measurementStartMarker = null;
  document.querySelector("#measurement-distance").textContent = "Select two points on the model";
  document.querySelector("#measurement-delta").textContent = "";
  document.querySelector("#measurement-title").textContent = "Point-to-point";
  setMeasurementHint("Click any two points on the model");
}

function setMeasurementHint(text) {
  const hint = document.querySelector("#measurement-hint");
  if (hint) hint.textContent = text;
}

function clearSelection() {
  if (!selectedMesh) return;
  selectedMesh.material = selectedOriginalMaterials;
  if (Array.isArray(selectedHighlightMaterials)) {
    selectedHighlightMaterials.forEach((entry) => entry.dispose());
  } else {
    selectedHighlightMaterials?.dispose();
  }
  selectedMesh = null;
  selectedOriginalMaterials = null;
  selectedHighlightMaterials = null;
  updateHudSelection();
}

function updateSelectionList() {
  document.querySelectorAll(".part-item").forEach((item) => {
    const isSelected = modelMeshes[Number(item.dataset.meshIndex)] === selectedMesh;
    item.classList.toggle("selected", isSelected);
    item.setAttribute("aria-pressed", String(isSelected));
  });
}

// Name shown in the Part Inspector when a mesh is clicked. Meshes inside a
// named sub-group (e.g. a wheel's tire and rim) report the sub-group name so
// clicking a wheel reads "Front_Left_Wheel" rather than "Tire_Front_Left".
function describePartName(object) {
  const own = (object.name || "").trim();
  const parent = object.parent;
  if (parent && parent !== activeModel && parent.name && /_Wheel$/.test(parent.name)) {
    return parent.name;
  }
  return own || `Mesh ${modelMeshes.indexOf(object) + 1}`;
}



function selectMesh(object) {
  if (!object || object === selectedMesh) return;
  clearSelection();
  selectedMesh = object;
  selectedOriginalMaterials = object.material;
  const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
  const partName = describePartName(object);
  object.name = object.name.trim() || partName;
  selectedHighlightMaterials = sourceMaterials.map((source) => {
    const highlight = source.clone();
    if (highlight.emissive) {
      highlight.emissive.set(0x85e65a);
      highlight.emissiveIntensity = 0.85;
    } else if (highlight.color) {
      highlight.color.lerp(new THREE.Color(0x85e65a), 0.45);
    }
    setCustomMaterialMode(highlight, materialModeEnabled);
    highlight.side = THREE.DoubleSide;
    return highlight;
  });
  object.material = Array.isArray(selectedOriginalMaterials)
    ? selectedHighlightMaterials
    : selectedHighlightMaterials[0];
  applySectionToObject(object);
  document.querySelector("#object-name").textContent = partName;
  document.querySelector("#measurement-title").textContent = partName;
  updateHudSelection();
  updateSelectionList();
}

const sectionPlanes = [sectionPlane, sectionPlaneBack];
function getSectionPlanes() {
  return sectionPlanes;
}

function getSectionCut() {
  const min = modelBounds.min[sectionAxis];
  const max = modelBounds.max[sectionAxis];
  return min + (max - min) * (Number(document.querySelector("#section-range").value) / 100);
}

function applySectionToObject(object) {
  if (!object.isMesh) return;
  const planes = sectionEnabled ? getSectionPlanes() : [];
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  materials.forEach((entry) => {
    if (!entry) return;
    entry.clippingPlanes = planes;
    entry.clipShadows = sectionEnabled;
    entry.needsUpdate = true;
  });
}

function applySection() {
  const cut = getSectionCut();
  const axis = sectionAxes[sectionAxis];
  sectionPlane.normal.copy(axis);
  sectionPlane.constant = -cut;
  sectionPlaneBack.normal.copy(axis).negate();
  sectionPlaneBack.constant = cut;
  activeModel.traverse((object) => applySectionToObject(object));
  document.querySelector("#section-range").disabled = !sectionEnabled;
  document.querySelector("#section-value").value = `${Math.round(Number(document.querySelector("#section-range").value))}%`;
  document.querySelector("#render-mode-badge").textContent = sectionEnabled
    ? `SECTION ${sectionAxis.toUpperCase()}`
    : (document.querySelector("#wireframe-toggle").checked
      ? "WIREFRAME"
      : (materialModeEnabled ? "PBR MATERIAL" : "CLAY MATERIAL"));
}
function setExplosionHeight(value) {
  if (!Number.isFinite(value)) value = 0;
  explodeAmount = THREE.MathUtils.clamp(value, 0, 1);
  const distance = modelDiameter * 0.9;
  explosionEntries.forEach((entry) => {
    const { object, parent } = entry;
    if (!object.parent) return;
    const eased = THREE.MathUtils.smootherstep(explodeAmount, 0, 1);
    const offsetWorld = entry.rootDirection.clone().multiplyScalar(eased * distance);
    const worldMatrix = entry.baseParentMatrix.clone().multiply(entry.baseMatrix);
    const origin = new THREE.Vector3().setFromMatrixPosition(worldMatrix).add(offsetWorld);
    worldMatrix.setPosition(origin);
    parent.updateWorldMatrix(true, false);
    const localMatrix = new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy(parent.matrixWorld).invert(), worldMatrix);
    localMatrix.decompose(object.position, object.quaternion, object.scale);
  });
  document.querySelector("#explode-value").value = `${Math.round(explodeAmount * 100)}%`;
  updateHud();
  if (sectionEnabled) applySection();
}

let explodeAnimation = null;

function applyExplosion(value) {
  const target = THREE.MathUtils.clamp(Number(value) / 100, 0, 1);
  document.querySelector("#explode-value").value = `${Math.round(target * 100)}%`;
  clearMeasurement();
  if (explodeAnimation) cancelAnimationFrame(explodeAnimation);
  explodeAnimation = null;
  const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (explodeAmount === target || prefersReducedMotion) {
    setExplosionHeight(target);
    return;
  }
  const startedAt = performance.now();
  const from = explodeAmount;
  const duration = 260;
  const tick = (now) => {
    const progress = Math.min((now - startedAt) / duration, 1);
    const eased = 1 - (1 - progress) ** 3;
    setExplosionHeight(from + (target - from) * eased);
    if (progress < 1) explodeAnimation = requestAnimationFrame(tick);
    else {
      explodeAnimation = null;
      if (sectionEnabled) applySection();
    }
  };
  explodeAnimation = requestAnimationFrame(tick);
}

function disposeObjectTree(root, disposeMaterials) {
  const geometries = new Set();
  const materials = new Set();
  // Generated AI concept assemblies own their materials even though they are not
  // user uploads; dispose theirs so swapping models does not leak.
  const textures = new Set();
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (disposeMaterials && object.material) {
      const entries = Array.isArray(object.material) ? object.material : [object.material];
      entries.forEach((entry) => {
        materials.add(entry);
        Object.values(entry).forEach((value) => {
          if (value?.isTexture) textures.add(value);
        });
      });
    }
  });
  geometries.forEach((geometry) => geometry.dispose());
  textures.forEach((texture) => texture.dispose());
  materials.forEach((entry) => {
    // Generated AI concept materials are owned by their assembly; shared CAD
    // materials keep living across model swaps.
    if (aiGeneratedMaterials.has(entry)) {
      entry.dispose();
      aiGeneratedMaterials.delete(entry);
    }
  });
}

function replaceActiveModel(nextModel, isCustom) {
  clearSelection();
  clearMeasurement();
  scene.remove(activeModel);
  disposeObjectTree(activeModel, activeModelIsCustom);
  activeModel = nextModel;
  activeModelIsCustom = isCustom;
  scene.add(activeModel);
  document.querySelector("#explode-range").value = "0";
  document.querySelector("#explode-value").value = "0%";
  if (typeof resetVehicleControls === "function") resetVehicleControls();
  refreshModelData();
  applySection();
  const center = modelBounds.getCenter(new THREE.Vector3());
  controls?.target.copy(center);
  animateCamera("iso");
}

const cameraPresets = {
  iso: new THREE.Vector3(6.2, 4.7, 7.4),
  front: new THREE.Vector3(0, 1.25, 9.5),
  top: new THREE.Vector3(0.01, 11, 0.01),
  side: new THREE.Vector3(9.5, 1.25, 0),
};

function fitDistanceForGeneratedModel(bounds, target, direction) {
  // Project the 8 bounding-box corners onto the view's right/up axes and fit both
  // spans, so the whole generated assembly stays inside the frame from any preset.
  const forward = direction.clone().negate();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0));
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  let halfW = 0;
  let halfH = 0;
  for (const cx of [bounds.min.x, bounds.max.x]) {
    for (const cy of [bounds.min.y, bounds.max.y]) {
      for (const cz of [bounds.min.z, bounds.max.z]) {
        const corner = new THREE.Vector3(cx, cy, cz).sub(target);
        halfW = Math.max(halfW, Math.abs(corner.dot(right)));
        halfH = Math.max(halfH, Math.abs(corner.dot(up)));
      }
    }
  }
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const fitH = halfH / Math.tan(halfFov);
  const fitW = halfW / (Math.tan(halfFov) * Math.max(camera.aspect, 0.001));
  return Math.max(fitH, fitW, 2.8) * 1.32;
}

function animateCamera(preset) {
  if (!controls) return;
  const target = controls.target.clone();
  const direction = cameraPresets[preset]?.clone().normalize();
  if (!direction) return;
  const bounds = getModelBounds();
  const size = bounds.getSize(new THREE.Vector3());
  let distance;
  if (activeModel.userData.aiConceptModel) {
    distance = fitDistanceForGeneratedModel(bounds, target, direction);
  } else {
    const fitSize = preset === "iso" ? new THREE.Vector3(size.z, size.y, size.z) : size;
    const verticalFit = fitSize.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    const horizontalFit = fitSize.x / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
    const minDistance = Math.max(2.8, fitSize.z * 0.62);
    distance = Math.max(verticalFit, horizontalFit, fitSize.z, minDistance) * 1.28;
  }
  const destination = target.addScaledVector(direction, distance);
  if (cameraAnimation) cancelAnimationFrame(cameraAnimation);
  const start = camera.position.clone();
  const startedAt = performance.now();
  const duration = 500;
  const tick = (now) => {
    const progress = Math.min((now - startedAt) / duration, 1);
    const eased = 1 - (1 - progress) ** 3;
    camera.position.lerpVectors(start, destination, eased);
    if (progress < 1) cameraAnimation = requestAnimationFrame(tick);
    else cameraAnimation = null;
  };
  cameraAnimation = requestAnimationFrame(tick);
  document.querySelectorAll(".preset-button").forEach((button) => {
    const selected = button.dataset.view === preset;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function setModel(name) {
  const definition = modelDefinitions[name];
  if (!definition) return;
  const nextModel = new THREE.Group();
  grid.position.y = -0.015;
  floor.position.y = -0.025;
  clearSelection();
  clearMeasurement();
  scene.remove(activeModel);
  disposeObjectTree(activeModel, activeModelIsCustom);
  activeModel = nextModel;
  activeModelIsCustom = false;
  scene.add(activeModel);
  modelSelect.querySelector('option[value="custom"]')?.remove();
  modelSelect.value = name;
  modelName = name;
  document.querySelector("#explode-range").value = "0";
  document.querySelector("#explode-value").value = "0%";
  definition.create();
  document.querySelector("#model-title").textContent = definition.title;
  currentModelLabel = definition.object;
  document.querySelector("#object-name").textContent = definition.object;
  refreshModelData();
  applySection();
  controls?.target.copy(modelBounds.getCenter(new THREE.Vector3()));
  animateCamera("iso");
}

/* =====================================================================
 * Procedural AI concept assemblies (Architecture Lab / Automotive Lab)
 * Each concept is a multi-part THREE.Group built from named meshes, added
 * through the same replaceActiveModel() path as the sample assemblies, so
 * Exploded View, Wireframe, Cross-section, Measure, the HUD and the Part
 * Inspector all operate on it automatically.
 * ===================================================================== */
const aiGeneratedMaterials = new Set();

function aiMaterial(key, options) {
  const surface = new THREE.MeshStandardMaterial(options);
  surface.name = key;
  aiGeneratedMaterials.add(surface);
  return surface;
}

function aiPart(parent, name, geometry, surface, position = [0, 0, 0], rotation = [0, 0, 0], options = {}) {
  const object = new THREE.Mesh(geometry, surface);
  object.name = name;
  object.position.set(...position);
  object.rotation.set(...rotation);
  object.userData.aiConceptPart = true;
  object.castShadow = options.castShadow !== false;
  object.receiveShadow = options.receiveShadow !== false;
  parent.add(object);
  return object;
}

function buildArchitectureAssembly() {
  const group = new THREE.Group();
  const concrete = aiMaterial("Concrete", { color: 0x9aa0a6, metalness: 0.04, roughness: 0.86 });
  const foundation = aiMaterial("Foundation", { color: 0x6f7379, metalness: 0.04, roughness: 0.92 });
  const slab = aiMaterial("SlabFinish", { color: 0xb8bcc0, metalness: 0.05, roughness: 0.8 });
  const steel = aiMaterial("StructuralSteel", { color: 0x4a525c, metalness: 0.82, roughness: 0.32 });
  const roof = aiMaterial("RoofMembrane", { color: 0x3a3f46, metalness: 0.2, roughness: 0.62 });
  const soffit = aiMaterial("RoofSoffit", { color: 0xc2c6ca, metalness: 0.05, roughness: 0.75 });
  const glass = aiMaterial("CurtainWallGlass", {
    color: 0x9fd4f0, metalness: 0.1, roughness: 0.06, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false,
  });
  const interior = aiMaterial("InteriorWall", { color: 0xd9d4c7, metalness: 0, roughness: 0.9 });
  const counter = aiMaterial("CounterBlock", { color: 0x8a6f57, metalness: 0.05, roughness: 0.7 });
  const counterTop = aiMaterial("CounterTop", { color: 0x2f3338, metalness: 0.15, roughness: 0.4 });
  const timber = aiMaterial("TimberDeck", { color: 0xa67b4e, metalness: 0, roughness: 0.78 });

  // Concrete foundation slab + plinth
  aiPart(group, "Foundation_Slab", new THREE.BoxGeometry(4.2, 0.24, 3.2), foundation, [0, 0.12, 0]);
  aiPart(group, "Plinth_Step", new THREE.BoxGeometry(3.8, 0.1, 2.8), concrete, [0, 0.29, 0]);
  aiPart(group, "Timber_Deck", new THREE.BoxGeometry(4.0, 0.05, 0.7), timber, [0, 0.37, 1.72]);

  // Structural steel columns (6) + corner posts
  const columnHeight = 2.35;
  const columnBase = 0.34;
  const columnY = columnBase + columnHeight / 2;
  [-1.85, -0.62, 0.62, 1.85].forEach((x, xi) => {
    [-1.35, 1.35].forEach((z, zi) => {
      aiPart(group, `Steel_Column_${xi + 1}_${zi === 0 ? "B" : "F"}`, new THREE.BoxGeometry(0.12, columnHeight, 0.12), steel, [x, columnY, z]);
    });
  });
  // Glazing head/sill steel rails
  aiPart(group, "Sill_Rail_Front", new THREE.BoxGeometry(3.86, 0.07, 0.09), steel, [0, columnBase + 0.04, 1.37]);
  aiPart(group, "Sill_Rail_Back", new THREE.BoxGeometry(3.86, 0.07, 0.09), steel, [0, columnBase + 0.04, -1.37]);
  aiPart(group, "Head_Rail_Front", new THREE.BoxGeometry(3.86, 0.07, 0.09), steel, [0, columnBase + columnHeight - 0.04, 1.37]);
  aiPart(group, "Head_Rail_Back", new THREE.BoxGeometry(3.86, 0.07, 0.09), steel, [0, columnBase + columnHeight - 0.04, -1.37]);
  aiPart(group, "Head_Rail_Left", new THREE.BoxGeometry(0.09, 0.07, 2.7), steel, [-1.87, columnBase + columnHeight - 0.04, 0]);
  aiPart(group, "Head_Rail_Right", new THREE.BoxGeometry(0.09, 0.07, 2.7), steel, [1.87, columnBase + columnHeight - 0.04, 0]);

  // Glass curtain walls: front, back, left, right + atrium corner reveal
  const glassHeight = columnHeight - 0.16;
  const glassY = columnBase + 0.08 + glassHeight / 2;
  aiPart(group, "CurtainWall_Front", new THREE.BoxGeometry(3.78, glassHeight, 0.03), glass, [0, glassY, 1.35], [0, 0, 0], { castShadow: false });
  aiPart(group, "CurtainWall_Back", new THREE.BoxGeometry(3.78, glassHeight, 0.03), glass, [0, glassY, -1.35], [0, 0, 0], { castShadow: false });
  aiPart(group, "CurtainWall_Left", new THREE.BoxGeometry(0.03, glassHeight, 2.66), glass, [-1.85, glassY, 0], [0, 0, 0], { castShadow: false });
  aiPart(group, "CurtainWall_Right", new THREE.BoxGeometry(0.03, glassHeight, 2.66), glass, [1.85, glassY, 0], [0, 0, 0], { castShadow: false });
  // Vertical mullions across the long facades
  for (const x of [-1.24, -0.62, 0.0, 0.62, 1.24]) {
    aiPart(group, `Mullion_Front_${Math.round(x * 100)}`, new THREE.BoxGeometry(0.045, glassHeight, 0.06), steel, [x, glassY, 1.36]);
    aiPart(group, `Mullion_Back_${Math.round(x * 100)}`, new THREE.BoxGeometry(0.045, glassHeight, 0.06), steel, [x, glassY, -1.36]);
  }
  for (const z of [-0.68, 0.0, 0.68]) {
    aiPart(group, `Mullion_Left_${Math.round(z * 100)}`, new THREE.BoxGeometry(0.06, glassHeight, 0.045), steel, [-1.86, glassY, z]);
    aiPart(group, `Mullion_Right_${Math.round(z * 100)}`, new THREE.BoxGeometry(0.06, glassHeight, 0.045), steel, [1.86, glassY, z]);
  }

  // Interior room walls forming an open studio + stair core
  const wallHeight = 1.75;
  aiPart(group, "Interior_Wall_Long", new THREE.BoxGeometry(2.25, wallHeight, 0.09), interior, [-0.72, columnBase + wallHeight / 2, -0.2]);
  aiPart(group, "Interior_Wall_Short", new THREE.BoxGeometry(0.09, wallHeight, 1.56), interior, [0.38, columnBase + wallHeight / 2, -0.62]);
  aiPart(group, "Interior_Wall_Partition", new THREE.BoxGeometry(0.09, wallHeight, 1.2), interior, [-1.2, columnBase + wallHeight / 2, 0.42]);
  aiPart(group, "Interior_Mezzanine_Slab", new THREE.BoxGeometry(2.3, 0.08, 1.5), slab, [-0.72, columnBase + wallHeight + 0.04, -0.62]);
  aiPart(group, "Interior_Door_Reveal", new THREE.BoxGeometry(0.62, 1.5, 0.05), concrete, [0.84, columnBase + 0.75, -0.62]);

  // Kitchen / reception counter block
  aiPart(group, "Counter_Block", new THREE.BoxGeometry(1.5, 0.86, 0.62), counter, [0.98, columnBase + 0.43, 0.72]);
  aiPart(group, "Counter_Top", new THREE.BoxGeometry(1.58, 0.06, 0.7), counterTop, [0.98, columnBase + 0.89, 0.72]);
  aiPart(group, "Counter_Sink", new THREE.BoxGeometry(0.42, 0.04, 0.34), steel, [0.62, columnBase + 0.93, 0.72]);
  aiPart(group, "Dining_Table", new THREE.BoxGeometry(1.2, 0.06, 0.68), timber, [-0.5, columnBase + 0.74, 0.55]);
  aiPart(group, "Dining_Table_Leg", new THREE.BoxGeometry(0.9, 0.68, 0.08), steel, [-0.5, columnBase + 0.36, 0.55]);

  // Flat roof with a deep cantilever overhang
  const roofY = columnBase + columnHeight + 0.14;
  aiPart(group, "Flat_Roof", new THREE.BoxGeometry(4.9, 0.22, 3.9), roof, [0.18, roofY, 0.12]);
  aiPart(group, "Roof_Soffit", new THREE.BoxGeometry(4.86, 0.04, 3.86), soffit, [0.18, roofY - 0.13, 0.12]);
  aiPart(group, "Roof_Fascia", new THREE.BoxGeometry(4.94, 0.12, 3.94), concrete, [0.18, roofY, 0.12]);
  aiPart(group, "Roof_Skylight", new THREE.BoxGeometry(1.3, 0.03, 0.9), glass, [-0.72, roofY + 0.12, -0.62], [0, 0, 0], { castShadow: false });
  aiPart(group, "Roof_Parapet", new THREE.BoxGeometry(4.9, 0.24, 0.08), steel, [0.18, roofY + 0.23, -1.83]);

  // Canopy column + exterior planter
  aiPart(group, "Canopy_Column", new THREE.BoxGeometry(0.1, columnHeight + 0.1, 0.1), steel, [2.35, columnBase + (columnHeight + 0.1) / 2, 1.55]);
  aiPart(group, "Planter_Block", new THREE.BoxGeometry(0.95, 0.34, 0.42), concrete, [-1.45, columnBase + 0.17, 1.62]);
  aiPart(group, "Planter_Foliage", new THREE.BoxGeometry(0.88, 0.22, 0.36), aiMaterial("Foliage", { color: 0x4f7a3d, metalness: 0, roughness: 0.9 }), [-1.45, columnBase + 0.45, 1.62]);

  return group;
}

function buildAutomotiveAssembly() {
  const group = new THREE.Group();
  const bodyPaint = aiMaterial("BodyPaint", { color: 0x5d6f82, metalness: 0.72, roughness: 0.24 });
  const bodyDark = aiMaterial("BodyAccent", { color: 0x1e2329, metalness: 0.55, roughness: 0.36 });
  const carbon = aiMaterial("Carbon", { color: 0x17191c, metalness: 0.35, roughness: 0.42 });
  const glass = aiMaterial("TintedGlass", {
    color: 0x0e1a24, metalness: 0.3, roughness: 0.05, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false,
  });
  const tire = aiMaterial("TireRubber", { color: 0x141518, metalness: 0.02, roughness: 0.95 });
  const rim = aiMaterial("AlloyRim", { color: 0xb9c0c8, metalness: 0.88, roughness: 0.2 });
  const brake = aiMaterial("BrakeDisc", { color: 0x6d7379, metalness: 0.7, roughness: 0.4 });
  const caliper = aiMaterial("BrakeCaliper", { color: 0xb6f36a, metalness: 0.4, roughness: 0.35 });
  const engine = aiMaterial("EngineMetal", { color: 0x555b63, metalness: 0.78, roughness: 0.34 });
  const headlight = aiMaterial("HeadlightLens", { color: 0xfff3d6, emissive: 0xffe6a8, emissiveIntensity: 1.4, metalness: 0.1, roughness: 0.15 });
  const tailLight = aiMaterial("TailLightLens", { color: 0xd6363a, emissive: 0xc8232a, emissiveIntensity: 1.3, metalness: 0.1, roughness: 0.15 });
  const indicatorAmber = aiMaterial("IndicatorAmber", { color: 0xffc04a, emissive: 0xffa41f, emissiveIntensity: 1.1, metalness: 0.1, roughness: 0.2 });
  const chrome = aiMaterial("ChromeTrim", { color: 0xc9ced4, metalness: 0.95, roughness: 0.12 });

  const wheelRadius = 0.36;
  const wheelWidth = 0.26;
  const axleY = wheelRadius;
  const wheelZ = 1.42;
  const wheelX = 0.86;

  // Aerodynamic chassis body
  aiPart(group, "Chassis_Floor", new THREE.BoxGeometry(1.72, 0.2, 4.1), carbon, [0, 0.36, 0]);
  aiPart(group, "Chassis_Body", new THREE.BoxGeometry(1.84, 0.44, 4.0), bodyPaint, [0, 0.62, 0]);
  aiPart(group, "Chassis_Side_Pod", new THREE.BoxGeometry(1.94, 0.3, 2.1), bodyDark, [0, 0.5, -0.25]);
  aiPart(group, "Front_Splitter", new THREE.BoxGeometry(1.9, 0.07, 0.34), carbon, [0, 0.25, 1.98]);
  aiPart(group, "Front_Bumper", new THREE.BoxGeometry(1.86, 0.26, 0.22), bodyDark, [0, 0.42, 1.94]);
  aiPart(group, "Rear_Diffuser", new THREE.BoxGeometry(1.78, 0.14, 0.42), carbon, [0, 0.32, -1.98]);
  aiPart(group, "Rear_Valance", new THREE.BoxGeometry(1.84, 0.3, 0.2), bodyDark, [0, 0.5, -1.96]);
  aiPart(group, "Front_Fender_L", new THREE.BoxGeometry(0.32, 0.36, 0.94), bodyPaint, [-0.94, 0.66, 1.38]);
  aiPart(group, "Front_Fender_R", new THREE.BoxGeometry(0.32, 0.36, 0.94), bodyPaint, [0.94, 0.66, 1.38]);
  aiPart(group, "Rear_Fender_L", new THREE.BoxGeometry(0.36, 0.42, 1.02), bodyPaint, [-0.96, 0.66, -1.36]);
  aiPart(group, "Rear_Fender_R", new THREE.BoxGeometry(0.36, 0.42, 1.02), bodyPaint, [0.96, 0.66, -1.36]);
  aiPart(group, "Front_Spoiler", new THREE.BoxGeometry(1.86, 0.05, 0.5), carbon, [0, 0.44, 1.72], [0.12, 0, 0]);
  // Center aero fin + rear wing
  aiPart(group, "Aero_Fin", new THREE.BoxGeometry(0.05, 0.2, 2.2), bodyPaint, [0, 0.82, 0.05]);
  aiPart(group, "Rear_Wing", new THREE.BoxGeometry(1.72, 0.05, 0.44), carbon, [0, 1.06, -1.86], [-0.1, 0, 0]);
  aiPart(group, "Wing_Strut_L", new THREE.BoxGeometry(0.05, 0.3, 0.1), bodyDark, [-0.62, 0.92, -1.86]);
  aiPart(group, "Wing_Strut_R", new THREE.BoxGeometry(0.05, 0.3, 0.1), bodyDark, [0.62, 0.92, -1.86]);
  aiPart(group, "Wing_Endplate_L", new THREE.BoxGeometry(0.03, 0.26, 0.48), bodyDark, [-0.87, 1.04, -1.86]);
  aiPart(group, "Wing_Endplate_R", new THREE.BoxGeometry(0.03, 0.26, 0.48), bodyDark, [0.87, 1.04, -1.86]);

  // Tinted cabin glass canopy + roof hoop
  aiPart(group, "Glass_Canopy", new THREE.BoxGeometry(1.38, 0.44, 1.72), glass, [0, 1.04, -0.5], [0.02, 0, 0], { castShadow: false });
  aiPart(group, "Roof_Hoop", new THREE.BoxGeometry(1.46, 0.05, 0.36), bodyPaint, [0, 1.27, -0.32]);
  aiPart(group, "Canopy_Frame_Front", new THREE.BoxGeometry(1.4, 0.05, 0.05), bodyDark, [0, 0.84, 0.4]);
  aiPart(group, "Canopy_Frame_Rear", new THREE.BoxGeometry(1.4, 0.05, 0.05), bodyDark, [0, 0.84, -1.4]);
  aiPart(group, "Side_Mirror_L", new THREE.BoxGeometry(0.16, 0.07, 0.12), bodyDark, [-1.02, 0.88, 0.42]);
  aiPart(group, "Side_Mirror_R", new THREE.BoxGeometry(0.16, 0.07, 0.12), bodyDark, [1.02, 0.88, 0.42]);

  // Front hood mesh (the engine sits underneath it)
  aiPart(group, "Hood", new THREE.BoxGeometry(1.5, 0.05, 1.18), bodyPaint, [0, 0.87, 1.32], [0.06, 0, 0]);
  aiPart(group, "Hood_Vent", new THREE.BoxGeometry(0.62, 0.025, 0.3), carbon, [0, 0.905, 1.22], [0.06, 0, 0]);
  aiPart(group, "Hood_Latch", new THREE.BoxGeometry(0.16, 0.03, 0.05), chrome, [0, 0.91, 1.84]);

  // Engine block under the hood
  aiPart(group, "Engine_Block", new THREE.BoxGeometry(0.92, 0.34, 0.78), engine, [0, 0.64, 1.28]);
  aiPart(group, "Engine_Head", new THREE.BoxGeometry(0.82, 0.12, 0.66), bodyDark, [0, 0.85, 1.28]);
  aiPart(group, "Engine_Pulley", new THREE.CylinderGeometry(0.09, 0.09, 0.08, 20), chrome, [0, 0.64, 1.68], [Math.PI / 2, 0, 0]);
  aiPart(group, "Intake_Manifold", new THREE.CylinderGeometry(0.07, 0.07, 0.7, 18), chrome, [-0.36, 0.76, 1.28], [0, 0, Math.PI / 2]);

  // Headlights (front) and tail lights (rear)
  aiPart(group, "Headlight_L", new THREE.BoxGeometry(0.44, 0.1, 0.06), headlight, [-0.66, 0.6, 2.02], [0, 0, 0], { castShadow: false });
  aiPart(group, "Headlight_R", new THREE.BoxGeometry(0.44, 0.1, 0.06), headlight, [0.66, 0.6, 2.02], [0, 0, 0], { castShadow: false });
  aiPart(group, "Tail_Light_L", new THREE.BoxGeometry(0.5, 0.09, 0.06), tailLight, [-0.6, 0.66, -2.04], [0, 0, 0], { castShadow: false });
  aiPart(group, "Tail_Light_R", new THREE.BoxGeometry(0.5, 0.09, 0.06), tailLight, [0.6, 0.66, -2.04], [0, 0, 0], { castShadow: false });
  aiPart(group, "Tail_Light_Bar", new THREE.BoxGeometry(0.5, 0.04, 0.05), tailLight, [0, 0.66, -2.04], [0, 0, 0], { castShadow: false });
  // Amber turn-signal / indicator lenses at the four corners
  aiPart(group, "Turn_Signal_FL", new THREE.BoxGeometry(0.13, 0.07, 0.06), indicatorAmber, [-0.9, 0.6, 2.0], [0, 0, 0], { castShadow: false });
  aiPart(group, "Turn_Signal_FR", new THREE.BoxGeometry(0.13, 0.07, 0.06), indicatorAmber, [0.9, 0.6, 2.0], [0, 0, 0], { castShadow: false });
  aiPart(group, "Turn_Signal_RL", new THREE.BoxGeometry(0.13, 0.07, 0.06), indicatorAmber, [-0.9, 0.66, -2.02], [0, 0, 0], { castShadow: false });
  aiPart(group, "Turn_Signal_RR", new THREE.BoxGeometry(0.13, 0.07, 0.06), indicatorAmber, [0.9, 0.66, -2.02], [0, 0, 0], { castShadow: false });

  // 4 wheel-and-rim sub-groups
  const wheelPositions = [
    { key: "FL", name: "Front_Left", x: -wheelX, z: wheelZ },
    { key: "FR", name: "Front_Right", x: wheelX, z: wheelZ },
    { key: "RL", name: "Rear_Left", x: -wheelX, z: -wheelZ },
    { key: "RR", name: "Rear_Right", x: wheelX, z: -wheelZ },
  ];
  wheelPositions.forEach(({ key, name, x, z }) => {
    const wheel = new THREE.Group();
    wheel.name = `${name}_Wheel`;
    wheel.position.set(x, axleY, z);
    wheel.userData.aiConceptPart = true;
    group.add(wheel);
    aiPart(wheel, `Tire_${name}`, new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 28), tire, [0, 0, 0], [0, 0, Math.PI / 2]);
    aiPart(wheel, `Rim_${name}`, new THREE.CylinderGeometry(wheelRadius * 0.66, wheelRadius * 0.66, wheelWidth + 0.012, 24), rim, [0, 0, 0], [0, 0, Math.PI / 2]);
    aiPart(wheel, `Rim_Hub_${name}`, new THREE.CylinderGeometry(wheelRadius * 0.22, wheelRadius * 0.22, wheelWidth + 0.05, 18), bodyDark, [0, 0, 0], [0, 0, Math.PI / 2]);
    aiPart(wheel, `Brake_Disc_${name}`, new THREE.CylinderGeometry(wheelRadius * 0.52, wheelRadius * 0.52, wheelWidth * 0.5, 22), brake, [0, 0, 0], [0, 0, Math.PI / 2]);
    for (let spoke = 0; spoke < 5; spoke += 1) {
      const angle = (spoke / 5) * Math.PI * 2;
      const arm = aiPart(wheel, `Rim_Spoke_${name}_${spoke + 1}`, new THREE.BoxGeometry(wheelWidth + 0.03, wheelRadius * 0.14, wheelRadius * 0.56), rim);
      arm.position.set(0, Math.sin(angle) * wheelRadius * 0.3, Math.cos(angle) * wheelRadius * 0.3);
      arm.rotation.x = angle;
    }
    aiPart(wheel, `Caliper_${name}`, new THREE.BoxGeometry(0.1, 0.2, 0.12), caliper, [0, 0.14, -0.2]);
  });

  return group;
}

function buildGenerated3DModel(mode, promptText) {
  const isAutomotive = mode === "automotive";
  const title = isAutomotive ? "AI Concept Vehicle" : "AI Concept Building";
  const objectLabel = isAutomotive ? "Generated vehicle assembly" : "Generated building assembly";
  const nextModel = isAutomotive ? buildAutomotiveAssembly() : buildArchitectureAssembly();
  nextModel.name = isAutomotive ? "AI_Automotive_Concept" : "AI_Architecture_Concept";
  nextModel.userData.aiConceptModel = true;
  nextModel.userData.prompt = String(promptText || "");

  grid.position.y = -0.015;
  floor.position.y = -0.025;
  replaceActiveModel(nextModel, false);
  if (isAutomotive) setupVehicleParts();
  modelName = isAutomotive ? "ai-automotive" : "ai-architecture";
  let customOption = modelSelect.querySelector('option[value="custom"]');
  if (customOption) customOption.remove();
  let aiOption = modelSelect.querySelector('option[value="ai-concept"]');
  if (!aiOption) {
    aiOption = document.createElement("option");
    aiOption.value = "ai-concept";
    modelSelect.append(aiOption);
  }
  aiOption.textContent = title;
  modelSelect.value = "ai-concept";
  document.querySelector("#model-title").textContent = title;
  currentModelLabel = objectLabel;
  document.querySelector("#object-name").textContent = objectLabel;
  refreshModelData();
  applySection();
  controls?.target.copy(modelBounds.getCenter(new THREE.Vector3()));
  animateCamera("iso");
  return nextModel;
}

function findMeshByName(files, name) {
  const sought = name.replace(/^["']|["']$/g, "").replace(/\\/g, "/").toLowerCase();
  return files.find((file) => (
    (file.webkitRelativePath || file.name).replace(/\\/g, "/").toLowerCase().endsWith(sought)
  )) || files.find((file) => file.name.toLowerCase() === sought.split("/").pop());
}

function createAssetManager(files) {
  const exactFiles = new Map();
  const basenameFiles = new Map();
  const urls = [];
  files.forEach((file) => {
    const url = URL.createObjectURL(file);
    urls.push(url);
    const path = (file.webkitRelativePath || file.name).replace(/\\/g, "/").toLowerCase();
    const basename = file.name.toLowerCase();
    exactFiles.set(path, url);
    if (!basenameFiles.has(basename)) basenameFiles.set(basename, url);
    else basenameFiles.set(basename, null);
  });
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((uri) => {
    if (/^(data:|blob:)/i.test(uri)) return uri;
    const clean = decodeURIComponent(uri.split(/[?#]/)[0]).replace(/\\/g, "/").replace(/^(\.\/)+/, "").toLowerCase();
    const localUrl = exactFiles.get(clean) || basenameFiles.get(clean.split("/").pop());
    if (localUrl) return localUrl;
    throw new Error(`Missing local model asset "${uri}". Select the referenced file with the model.`);
  });
  return { manager, urls };
}

async function parseModelFile(modelFile, files, manager) {
  const extension = modelFile.name.split(".").pop().toLowerCase();
  if (extension === "glb" || extension === "gltf") {
    const loader = new GLTFLoader(manager);
    const data = extension === "gltf"
      ? await modelFile.text()
      : await modelFile.arrayBuffer();
    const gltf = await new Promise((resolve, reject) => {
      loader.parse(data, "", resolve, reject);
    });
    return gltf.scene || gltf.scenes?.[0];
  }
  if (extension === "obj") {
    const text = await modelFile.text();
    const materialReference = text.match(/^\s*mtllib\s+(.+)$/mi)?.[1]?.trim();
    const materialFile = materialReference ? findMeshByName(files, materialReference) : null;
    const loader = new OBJLoader(manager);
    let materials = null;
    if (materialFile) {
      materials = new MTLLoader(manager).parse(await materialFile.text(), "");
      materials.preload();
      loader.setMaterials(materials);
    }
    const root = loader.parse(text);
    const fallbackMaterial = new THREE.MeshStandardMaterial({ color: 0x929eaa, metalness: 0.55, roughness: 0.34 });
    const knownMaterials = new Set(materials ? Object.values(materials.materials) : []);
    root.traverse((object) => {
      if (!object.isMesh) return;
      const entries = Array.isArray(object.material) ? object.material : [object.material];
      const hasUnresolved = entries.some((entry) => entry?.isMeshPhongMaterial && !knownMaterials.has(entry));
      if (!hasUnresolved) return;
      object.material = Array.isArray(object.material) ? entries.map((entry) => (entry?.isMeshPhongMaterial ? fallbackMaterial : entry)) : fallbackMaterial;
    });
    return root;
  }
  if (extension === "stl") {
    const geometry = new STLLoader().parse(await modelFile.arrayBuffer());
    geometry.computeVertexNormals();
    const root = new THREE.Group();
    const object = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      color: 0x929eaa,
      metalness: 0.55,
      roughness: 0.34,
    }));
    object.name = modelFile.name.replace(/\.[^.]+$/, "") || "STL part";
    object.castShadow = true;
    object.receiveShadow = true;
    root.add(object);
    return root;
  }
  throw new Error("Choose a .glb, .gltf, .obj, or .stl model file.");
}

async function loadCustomModel(fileList) {
  const files = Array.from(fileList);
  const modelFiles = files.filter((file) => /\.(glb|gltf|obj|stl)$/i.test(file.name));
  if (modelFiles.length !== 1) {
    showToast(modelFiles.length ? "Load one model file at a time." : "Choose a .glb, .gltf, .obj, or .stl model.");
    return;
  }
  const request = ++loadSequence;
  const modelFile = modelFiles[0];
  let assetUrls = [];
  const uploadButton = document.querySelector("#upload-model");
  uploadButton.disabled = true;
  uploadButton.classList.add("loading");
  uploadButton.querySelector("span").textContent = "Loading model…";
  try {
    const assetManager = createAssetManager(files);
    assetUrls = assetManager.urls;
    const root = await parseModelFile(modelFile, files, assetManager.manager);
    if (!root) throw new Error("The selected file did not contain a scene.");
    if (request !== loadSequence) {
      disposeObjectTree(root, true);
      return;
    }
    root.updateMatrixWorld(true);
    const sourceBounds = new THREE.Box3().setFromObject(root);
    if (sourceBounds.isEmpty()) throw new Error("The selected model contains no visible geometry.");
    const sourceSize = sourceBounds.getSize(new THREE.Vector3());
    const largestDimension = Math.max(sourceSize.x, sourceSize.y, sourceSize.z);
    if (!Number.isFinite(largestDimension) || largestDimension <= 0) {
      throw new Error("The selected model has invalid dimensions.");
    }
    const scale = 3.2 / largestDimension;
    const center = sourceBounds.getCenter(new THREE.Vector3());
    const normalized = new THREE.Group();
    normalized.add(root);
    normalized.scale.setScalar(scale);
    normalized.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
    grid.position.y = -(sourceSize.y * scale) / 2 - 0.015;
    floor.position.y = grid.position.y - 0.01;
    const title = modelFile.name.replace(/\.[^.]+$/, "");
    replaceActiveModel(normalized, true);
    modelName = "custom";
    let customOption = modelSelect.querySelector('option[value="custom"]');
    if (!customOption) {
      customOption = document.createElement("option");
      customOption.value = "custom";
      modelSelect.append(customOption);
    }
    customOption.textContent = title;
    modelSelect.value = "custom";
    document.querySelector("#model-title").textContent = title;
    currentModelLabel = "Select a mesh part";
    document.querySelector("#object-name").textContent = "Select a mesh part";
    showToast(`Loaded ${modelFile.name}`);
  } catch (error) {
    if (request !== loadSequence) return;
    grid.position.y = -0.015;
    floor.position.y = -0.025;
    console.error("Unable to load the selected model.", error);
    showToast(error.message || "Unable to load this model file.");
  } finally {
    assetUrls.forEach((url) => URL.revokeObjectURL(url));
    uploadButton.disabled = false;
    uploadButton.classList.remove("loading");
    uploadButton.querySelector("span").textContent = "Load 3D model";
    fileInput.value = "";
  }
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(showToast.timeout);
  showToast.timeout = window.setTimeout(() => toast.classList.remove("visible"), 2600);
}

function pickModelPoint(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(pointer, camera);
  const intersections = raycaster.intersectObjects(modelMeshes, false);
  return intersections.find((hit) => !sectionEnabled || sectionPlane.distanceToPoint(hit.point) >= -1e-5);
}

function addMeasurementMarker(point, color = 0xb6f36a) {
  const radius = Math.max(modelDiameter * 0.012, 0.016);
  const marker = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 16, 12),
    new THREE.MeshBasicMaterial({ color, depthTest: false }),
  );
  marker.position.copy(point);
  marker.renderOrder = 20;
  measurementGroup.add(marker);
  return marker;
}

function measurePoint(point) {
  const end = point.clone();
  if (measurementStart === null) {
    // First click of a measurement. Any previous result stays on screen until
    // the new measurement is complete, or is replaced once the first point is placed.
    if (measurementGroup.children.length > 0) clearMeasurement();
    measurementStart = end.clone();
    measurementStartMarker = addMeasurementMarker(measurementStart, 0xffffff);
    document.querySelector("#measurement-title").textContent = "Select second point";
    document.querySelector("#measurement-distance").textContent = "First point selected";
    document.querySelector("#measurement-delta").textContent = "";
    setMeasurementHint("Click a second point to measure");
    return;
  }
  const start = measurementStart.clone();
  if (measurementStartMarker) measurementStartMarker.material.color.setHex(0xb6f36a);
  addMeasurementMarker(end);
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([start, end]),
    new THREE.LineBasicMaterial({ color: 0xb6f36a, depthTest: false }),
  );
  line.renderOrder = 19;
  measurementGroup.add(line);
  const delta = end.clone().sub(start);
  document.querySelector("#measurement-title").textContent = "Point-to-point distance";
  document.querySelector("#measurement-distance").textContent = `${formatNumber(delta.length())} units`;
  document.querySelector("#measurement-delta").textContent = `ΔX ${formatNumber(delta.x)}  ·  ΔY ${formatNumber(delta.y)}  ·  ΔZ ${formatNumber(delta.z)}`;
  setMeasurementHint("Click any point to start a new measurement");
  measurementStart = null;
  measurementStartMarker = null;
}

function resize() {
  if (!renderer) return;
  const { width, height } = host.getBoundingClientRect();
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

const resizeObserver = new ResizeObserver(resize);
resizeObserver.observe(host);
window.addEventListener("resize", resize);
const clock = new THREE.Clock();
let hasRendered = false;

function render() {
  if (!renderer) return;
  requestAnimationFrame(render);
  const delta = Math.min(clock.getDelta(), 0.05);
  if (walkthroughActive) updateWalkthrough(delta);
  else controls.update(delta);
  if (vehicleControlsActive) updateVehicleControls(delta);
  renderer.render(scene, camera);
  if (!hasRendered) {
    hasRendered = true;
    loadingState.classList.add("hidden");
    window.setTimeout(() => { loadingState.hidden = true; }, 300);
  }
}

modelDefinitions.housing.create();
refreshModelData();
resize();
if (renderer) render();

modelSelect.addEventListener("change", (event) => {
  if (event.target.value !== "custom") setModel(event.target.value);
});
document.querySelector("#upload-model").addEventListener("click", () => fileInput.click());
for (const type of ["dragover", "drop"]) {
  window.addEventListener(type, (event) => event.preventDefault());
}
fileInput.addEventListener("change", (event) => {
  if (event.target.files.length) loadCustomModel(event.target.files);
  else fileInput.value = "";
});
document.querySelectorAll(".preset-button").forEach((button) => {
  button.addEventListener("click", () => animateCamera(button.dataset.view));
});
document.querySelector("#reset-camera").addEventListener("click", () => {
  if (controls) {
    controls.target.copy(getModelBounds().getCenter(new THREE.Vector3()));
    animateCamera("iso");
  }
});
document.querySelector("#wireframe-toggle").addEventListener("change", (event) => {
  [material, darkMaterial, accentMaterial].forEach((surface) => { surface.wireframe = event.target.checked; });
  activeModel.traverse((object) => {
    if (!object.isMesh) return;
    const surfaces = Array.isArray(object.material) ? object.material : [object.material];
    const originals = object === selectedMesh
      ? (Array.isArray(selectedOriginalMaterials) ? selectedOriginalMaterials : [selectedOriginalMaterials])
      : [];
    [...surfaces, ...originals].forEach((surface) => { surface.wireframe = event.target.checked; });
  });
  document.querySelector("#render-mode-badge").textContent = sectionEnabled
    ? `SECTION ${sectionAxis.toUpperCase()}`
    : (event.target.checked ? "WIREFRAME" : (materialModeEnabled ? "PBR MATERIAL" : "CLAY MATERIAL"));
});
document.querySelector("#grid-toggle").addEventListener("change", (event) => { grid.visible = event.target.checked; });
document.querySelector("#material-toggle").addEventListener("change", (event) => {
  const enabled = event.target.checked;
  materialModeEnabled = enabled;
  [material, darkMaterial, accentMaterial].forEach((surface) => {
    surface.flatShading = !enabled;
    surface.needsUpdate = true;
  });
  if (enabled) {
    material.color.setHex(0x929eaa);
    darkMaterial.color.setHex(0x303844);
    accentMaterial.color.setHex(0x8cad60);
    [material, darkMaterial, accentMaterial].forEach((surface) => { surface.metalness = surface === accentMaterial ? 0.46 : 0.72; });
    document.querySelector("#render-mode-badge").textContent = document.querySelector("#wireframe-toggle").checked ? "WIREFRAME" : (sectionEnabled ? `SECTION ${sectionAxis.toUpperCase()}` : "PBR MATERIAL");
  } else {
    [material, darkMaterial, accentMaterial].forEach((surface) => { surface.color.setHex(0xd0d2d6); surface.metalness = 0; });
    document.querySelector("#render-mode-badge").textContent = sectionEnabled ? `SECTION ${sectionAxis.toUpperCase()}` : "CLAY MATERIAL";
  }
  activeModel.traverse((object) => {
    if (!object.isMesh) return;
    const current = Array.isArray(object.material) ? object.material : [object.material];
    const originals = object === selectedMesh
      ? (Array.isArray(selectedOriginalMaterials) ? selectedOriginalMaterials : [selectedOriginalMaterials])
      : [];
    [...current, ...originals].forEach((surface) => setCustomMaterialMode(surface, enabled));
  });
});
document.querySelector("#intensity-range").addEventListener("input", (event) => {
  const intensity = Number(event.target.value);
  ambient.intensity = intensity * 0.92;
  keyLight.intensity = intensity * 2.83;
  fillLight.intensity = intensity * 1.25;
  rimLight.intensity = intensity * 1.67;
  document.querySelector("#intensity-value").value = intensity.toFixed(1);
});
document.querySelector("#rotation-range").addEventListener("input", (event) => {
  const degrees = Number(event.target.value);
  keyLight.position.set(4 * Math.cos(THREE.MathUtils.degToRad(degrees)), 7, 4 * Math.sin(THREE.MathUtils.degToRad(degrees)));
  document.querySelector("#rotation-value").value = `${degrees}°`;
});
document.querySelectorAll(".swatch").forEach((button) => {
  button.addEventListener("click", () => {
    scene.background.set(button.dataset.color);
    document.querySelectorAll(".swatch").forEach((swatch) => swatch.classList.toggle("selected", swatch === button));
  });
});
document.querySelector("#explode-range").addEventListener("input", (event) => applyExplosion(event.target.value));
document.querySelector("#section-toggle").addEventListener("change", (event) => {
  sectionEnabled = event.target.checked;
  clearMeasurement();
  applySection();
});
document.querySelectorAll(".axis-button").forEach((button) => {
  button.addEventListener("click", () => {
    sectionAxis = button.dataset.axis;
    document.querySelectorAll(".axis-button").forEach((axisButton) => {
      const selected = axisButton === button;
      axisButton.classList.toggle("active", selected);
      axisButton.setAttribute("aria-pressed", String(selected));
    });
    if (sectionEnabled) applySection();
  });
});
document.querySelector("#section-range").addEventListener("input", applySection);
document.querySelector("#measure-toggle").addEventListener("click", (event) => {
  measureMode = !measureMode;
  event.currentTarget.classList.toggle("active", measureMode);
  event.currentTarget.setAttribute("aria-pressed", String(measureMode));
  if (measureMode && typeof exitWalkthrough === "function" && walkthroughActive) exitWalkthrough();
  if (controls) controls.enabled = !measureMode;
  if (measureMode) {
    clearMeasurement();
    document.querySelector("#measurement-card").hidden = false;
    setMeasurementHint("Click any two points on the model");
  } else {
    // Turning the tool off removes the measurement markers and line.
    clearMeasurement();
    document.querySelector("#measurement-card").hidden = true;
  }
});
if (renderer) {
  let pointerDown = null;
  renderer.domElement.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    pointerDown = { x: event.clientX, y: event.clientY, time: performance.now() };
  });
  renderer.domElement.addEventListener("click", (event) => {
    const moved = pointerDown
      ? Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y)
      : 0;
    const duration = pointerDown ? performance.now() - pointerDown.time : 0;
    pointerDown = null;
    if (moved > 5 || duration > 600) return;
    const hit = pickModelPoint(event);
    if (measureMode) {
      if (hit) measurePoint(hit.point);
      return;
    }
    if (!hit) {
      if (selectedMesh) clearSelection();
      return;
    }
    if (hit.object === selectedMesh) clearSelection();
    else selectMesh(hit.object);
  });
}
host.addEventListener("dragenter", (event) => {
  event.preventDefault();
  document.querySelector("#drop-hint").classList.add("visible");
});
host.addEventListener("dragover", (event) => event.preventDefault());
host.addEventListener("dragleave", (event) => {
  if (!host.contains(event.relatedTarget)) document.querySelector("#drop-hint").classList.remove("visible");
});
host.addEventListener("drop", (event) => {
  event.preventDefault();
  document.querySelector("#drop-hint").classList.remove("visible");
  if (event.dataTransfer?.files.length) loadCustomModel(event.dataTransfer.files);
});
document.querySelector("#fullscreen-button").addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) await document.querySelector(".app-shell").requestFullscreen();
    else await document.exitFullscreen();
  } catch (error) {
    console.error("Unable to toggle fullscreen.", error);
    showToast("Fullscreen is not available in this browser.");
  }
});

/* =====================================================================
 * Workspace modes + customer-facing AI concept generation (Puter.js)
 * The CAD Inspector stays the default mode; Architecture Lab and
 * Automotive Lab reveal the AI Generation panel in the sidebar and
 * relabel the scene controls, while every CAD tool keeps working.
 * ===================================================================== */

const workspaceModes = {
  cad: {
    label: "CAD INSPECTOR",
    eyebrow: "WORKSPACE",
    title: "Scene inspector",
    status: "VIEWER READY",
    project: "PROJECT / SAMPLE ASSEMBLY",
    modeName: "cad",
    styleTag: "CAD INSPECTOR",
    inputNote: "Attach a sketch or blueprint image, add an optional brief, then generate a photorealistic 3D concept render and an AI engineering breakdown.",
    promptPlaceholder: "Optional: add fit, finish, materials, or dimensional constraints…",
  },
  architecture: {
    label: "ARCHITECTURE LAB",
    eyebrow: "AI DESIGN WORKSPACE",
    title: "Architecture Lab",
    status: "AI LAB READY",
    project: "PROJECT / ARCHITECTURE LAB",
    modeName: "architecture",
    styleTag: "PHOTOREAL 3D",
    inputNote: "Drop an elevation or floor-plan sketch, or describe the concept in text. The AI proposes the massing, structural system, materials and part list. Drop a GLB/GLTF/OBJ/STL file to inspect it in 3D too.",
    promptPlaceholder: "e.g. three-storey cantilevered villa, board-formed concrete core, charred timber louvres, glazed atrium…",
  },
  automotive: {
    label: "AUTOMOTIVE LAB",
    eyebrow: "AI DESIGN WORKSPACE",
    title: "Automotive Lab",
    status: "AI LAB READY",
    project: "PROJECT / AUTOMOTIVE LAB",
    modeName: "automotive",
    styleTag: "PHOTOREAL 3D",
    inputNote: "Drop a car sketch or side-view blueprint, or describe the vehicle in text. The AI proposes the powertrain, body structure, materials and part list. Drop a GLB/GLTF/OBJ/STL file to inspect it in 3D too.",
    promptPlaceholder: "e.g. mid-engine electric GT, carbon monocoque, active rear wing, 21-inch aero wheels, glass canopy…",
  },
};

let activeMode = "cad";
let sketchFile = null;
let sketchImageUrl = null;
let conceptRenderUrl = null;
let conceptRenderIsObjectUrl = false;
let lastConcept = null;
let isGenerating = false;
let comparePosition = 50;
let compareDragging = false;

const modeTabs = Array.from(document.querySelectorAll(".mode-tab"));
const aiPanel = document.querySelector("#ai-panel");
const aiSketchInput = document.querySelector("#ai-sketch-input");
const aiSketchDrop = document.querySelector("#ai-sketch-drop");
const aiSketchName = document.querySelector("#ai-sketch-name");
const aiPrompt = document.querySelector("#ai-prompt");
const aiGenerate = document.querySelector("#ai-generate");
const aiGenerateLabel = document.querySelector("#ai-generate-label");
const aiStatus = document.querySelector("#ai-status");
const aiStatusText = document.querySelector("#ai-status-text");
const aiResult = document.querySelector("#ai-result");
const aiCompare = document.querySelector("#ai-compare");
const aiBefore = document.querySelector("#ai-before");
const aiAfter = document.querySelector("#ai-after");
const aiCompareBefore = document.querySelector("#ai-compare-before");
const aiCompareHandle = document.querySelector("#ai-compare-handle");
const aiDownload = document.querySelector("#ai-download");
const aiBreakdown = document.querySelector("#ai-breakdown");
const aiStyleTag = document.querySelector("#ai-style-tag");
const aiPaneNote = document.querySelector("#ai-pane-note");

function aiSetStatus(state, text) {
  aiStatus.classList.remove("busy", "error", "done");
  if (state) aiStatus.classList.add(state);
  aiStatusText.textContent = text;
}

function restoreConceptUi() {
  if (!lastConcept || isGenerating || lastConcept.mode !== activeMode || !conceptRenderUrl) return;
  aiResult.hidden = false;
  renderBreakdown(false);
  aiStatus.classList.remove("busy", "error");
  aiStatus.classList.add("done");
  aiStatusText.textContent = "Concept render and AI engineering breakdown ready.";
}

function getAiModeDefinition() {
  return workspaceModes[activeMode === "automotive" ? "automotive" : "architecture"];
}

function setWorkspaceMode(mode) {
  const definition = workspaceModes[mode] || workspaceModes.cad;
  activeMode = workspaceModes[mode] ? mode : "cad";
  modeTabs.forEach((tab) => {
    const selected = tab.dataset.mode === activeMode;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  document.querySelector(".viewport .eyebrow").textContent = definition.project;
  document.querySelector("#inspector-eyebrow").textContent = definition.eyebrow;
  document.querySelector("#inspector-title").textContent = definition.title;
  const status = document.querySelector("#viewer-status");
  if (status) status.textContent = definition.status;
  const isLab = activeMode !== "cad";
  aiPanel.hidden = !isLab;
  const walkPanel = document.querySelector("#walk-panel");
  if (walkPanel) walkPanel.hidden = activeMode !== "architecture";
  const vehiclePanel = document.querySelector("#vehicle-panel");
  if (vehiclePanel) vehiclePanel.hidden = activeMode !== "automotive";
  // walkthroughReady is set once the walkthrough module block has initialised
  // (it runs after this function on first load).
  if (activeMode !== "architecture" && walkthroughReady) exitWalkthroughBare();
  if (activeMode !== "automotive" && vehicleControlsReady) resetVehicleControls();
  // A sketch belongs to the lab it was uploaded in; prompt-only tabs ignore any leftover sketch from another lab.
  const consumeSketch = isLab && document.querySelector(".ai-tab.active")?.dataset.aiInput === "sketch";
  if (isLab) {
    if (!consumeSketch && sketchFile) setSketchFile(null);
    aiStyleTag.textContent = definition.styleTag;
    aiPaneNote.textContent = definition.inputNote;
    const promptTab = document.querySelector(".ai-tab.active")?.dataset.aiInput === "prompt";
    aiPrompt.placeholder = promptTab ? definition.promptPlaceholder.replace(/^e\.g\.\s*/i, "") : definition.promptPlaceholder;
    restoreConceptUi();
  } else {
    // Re-render the current model state so the CAD inspector stays in sync.
    updateHud();
    updatePartList();
  }
  if (renderer) resize();
}

function setAiInputTab(tabName) {
  document.querySelectorAll(".ai-tab").forEach((tab) => {
    const selected = tab.dataset.aiInput === tabName;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", String(selected));
  });
  document.querySelectorAll(".ai-input-pane").forEach((pane) => {
    pane.hidden = pane.dataset.aiPane !== tabName;
  });
  const promptTab = tabName === "prompt";
  // Switching to the text-only prompt tab detaches any sketch so generation stays text-only.
  if (promptTab && sketchFile) setSketchFile(null);
  updateCompareAvailability();
  const definition = getAiModeDefinition();
  document.querySelector("#ai-prompt-label").textContent = promptTab ? "Describe your concept" : "Optional design brief";
  aiPrompt.placeholder = promptTab
    ? definition.promptPlaceholder.replace(/^e\.g\.\s*/i, "")
    : definition.promptPlaceholder;
}

function setSketchFile(file) {
  if (!file) {
    sketchFile = null;
    if (sketchImageUrl) URL.revokeObjectURL(sketchImageUrl);
    sketchImageUrl = null;
    aiSketchDrop.classList.remove("has-image");
    aiSketchName.textContent = "Drop a blueprint or sketch image";
    aiBefore.removeAttribute("src");
    return;
  }
  if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif)$/i.test(file.name)) {
    showToast("Choose an image file (PNG, JPG, WEBP).");
    return;
  }
  sketchFile = file;
  if (sketchImageUrl) URL.revokeObjectURL(sketchImageUrl);
  sketchImageUrl = URL.createObjectURL(file);
  aiSketchDrop.classList.add("has-image");
  aiSketchName.textContent = file.name;
  const preview = document.querySelector("#ai-sketch-preview");
  if (preview) preview.src = sketchImageUrl;
  aiBefore.src = sketchImageUrl;
}

function setComparePosition(value) {
  comparePosition = Math.max(0, Math.min(100, Number(value)));
  aiCompareBefore.style.clipPath = `inset(0 ${100 - comparePosition}% 0 0)`;
  aiCompareHandle.style.left = `${comparePosition}%`;
  aiCompareHandle.setAttribute("aria-valuenow", String(Math.round(comparePosition)));
}

function updateCompareAvailability() {
  aiCompare.classList.toggle("single", !sketchFile);
  aiCompareBefore.style.display = sketchFile ? "" : "none";
  aiCompareHandle.style.display = sketchFile ? "" : "none";
}

function setConceptRender(url, isObjectUrl) {
  if (conceptRenderIsObjectUrl && conceptRenderUrl) URL.revokeObjectURL(conceptRenderUrl);
  conceptRenderUrl = url;
  conceptRenderIsObjectUrl = Boolean(isObjectUrl);
  if (url) {
    aiAfter.src = url;
    aiAfter.hidden = false;
    aiDownload.href = url;
    aiDownload.setAttribute("download", `engivision-${activeMode === "automotive" ? "automotive" : "architecture"}-concept.png`);
    aiDownload.removeAttribute("aria-disabled");
    setComparePosition(sketchFile ? 50 : 100);
    updateCompareAvailability();
  } else {
    aiDownload.setAttribute("aria-disabled", "true");
  }
}

function markdownToText(markdown) {
  return String(markdown || "")
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-z]*\n?/gi, ""))
    .replace(/\r/g, "");
}

function parseBreakdown(text) {
  const result = {
    title: "",
    summary: "",
    specs: [],
    materials: [],
    parts: [],
  };
  const lines = markdownToText(text).split("\n");
  let section = "summary";
  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) return;
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    if (heading) {
      const name = heading[1].toLowerCase();
      if (/spec|performance|structural|mechanical|dimension/.test(name)) section = "specs";
      else if (/material/.test(name)) section = "materials";
      else if (/part|component|bill/.test(name)) section = "parts";
      else section = "summary";
      return;
    }
    const boldHeading = line.match(/^\*\*(.+?)\*\*:?$/);
    if (boldHeading && /spec|performance|structural|mechanical|dimension/i.test(boldHeading[1]) && !line.includes(":")) {
      section = "specs";
      return;
    }
    if (/^\*\*(specifications?|engineering breakdown|key specs)\*\*:?$/i.test(line)) { section = "specs"; return; }
    if (/^\*\*(materials?|finishes?)\*\*:?$/i.test(line)) { section = "materials"; return; }
    if (/^\*\*(part list|components?|bill of materials|parts)\*\*:?$/i.test(line)) { section = "parts"; return; }
    const item = line.match(/^[-*•]\s+(.+)$/);
    const text2 = item ? item[1] : line;
    if (section === "specs") {
      const kv = text2.match(/^\*{0,2}([^:*]{1,48}?)\*{0,2}\s*[:—–-]\s*(.+)$/);
      if (kv) result.specs.push([kv[1].replace(/[`*]/g, "").trim(), kv[2].replace(/[`*]/g, "").trim()]);
      else if (!result.summary) result.summary = text2.replace(/[`*]/g, "");
    } else if (section === "materials") {
      if (item) result.materials.push(text2.replace(/[`*]/g, ""));
      else result.materials.push(text2.replace(/[`*]/g, ""));
    } else if (section === "parts") {
      const clean = text2.replace(/[`*]/g, "").replace(/^\d+[.)]?\s*/, "");
      const parts = clean.split(/[;|]/).map((entry) => entry.trim()).filter(Boolean);
      parts.forEach((entry) => {
        const match = entry.match(/^(.+?)\s*[—–-]\s*(.+)$/);
        const name = (match ? match[1] : entry).trim();
        const note = match ? match[2].trim() : "";
        const qtyMatch = name.match(/(\d+)\s*[x×]\s*/i);
        const qty = qtyMatch ? qtyMatch[1] : "";
        result.parts.push({ name: qtyMatch ? name.replace(qtyMatch[0], "").trim() : name, qty, note });
      });
    } else if (!result.summary) {
      result.summary = text2;
    }
  });
  if (!result.specs.length && !result.materials.length && !result.parts.length && result.summary) {
    return { ...result, fallback: result.summary };
  }
  return result;
}

function renderBreakdown(loading) {
  aiBreakdown.replaceChildren();
  if (loading) {
    aiBreakdown.innerHTML = `
      <div class="ai-block"><div class="ai-block-head"><span>AI ENGINEERING BREAKDOWN</span><span>THINKING…</span></div><div class="ai-block-loading">Analysing concept, materials and parts…</div></div>`;
    return;
  }
  if (!lastConcept) return;
  const breakdown = lastConcept.breakdown;
  const blocks = [];
  if (breakdown.fallback) {
    const block = document.createElement("div");
    block.className = "ai-block";
    const head = document.createElement("div");
    head.className = "ai-block-head";
    head.innerHTML = "<span>CONCEPT SUMMARY</span><span>AI</span>";
    const body = document.createElement("p");
    body.textContent = breakdown.fallback;
    block.append(head, body);
    blocks.push(block);
  }
  if (breakdown.specs.length) {
    const block = document.createElement("div");
    block.className = "ai-block";
    block.innerHTML = `<div class="ai-block-head"><span>STRUCTURAL / MECHANICAL SPECS</span><span>${String(breakdown.specs.length).padStart(2, "0")}</span></div>`;
    const list = document.createElement("dl");
    list.className = "ai-spec-list";
    breakdown.specs.forEach(([key, value]) => {
      const dt = document.createElement("dt");
      dt.textContent = key;
      const dd = document.createElement("dd");
      dd.textContent = value;
      list.append(dt, dd);
    });
    block.append(list);
    blocks.push(block);
  }
  if (breakdown.materials.length) {
    const block = document.createElement("div");
    block.className = "ai-block";
    block.innerHTML = `<div class="ai-block-head"><span>MATERIALS</span><span>${String(breakdown.materials.length).padStart(2, "0")}</span></div>`;
    const list = document.createElement("ul");
    list.className = "ai-material-list";
    breakdown.materials.forEach((material) => {
      const item = document.createElement("li");
      item.textContent = material;
      list.append(item);
    });
    block.append(list);
    blocks.push(block);
  }
  if (breakdown.parts.length) {
    const block = document.createElement("div");
    block.className = "ai-block";
    block.innerHTML = `<div class="ai-block-head"><span>PART LIST</span><span>${String(breakdown.parts.length).padStart(2, "0")}</span></div>`;
    const list = document.createElement("div");
    list.className = "ai-part-list";
    breakdown.parts.forEach((part, index) => {
      const row = document.createElement("div");
      row.className = "ai-part-row";
      const idx = document.createElement("span");
      idx.className = "ai-part-index";
      idx.textContent = String(index + 1).padStart(2, "0");
      const name = document.createElement("span");
      name.className = "ai-part-name";
      name.textContent = part.name;
      if (part.note) {
        const note = document.createElement("span");
        note.className = "ai-part-note";
        note.textContent = part.note;
        name.append(note);
      }
      const qty = document.createElement("span");
      qty.className = "ai-part-qty";
      qty.textContent = part.qty ? `×${part.qty}` : "";
      row.append(idx, name, qty);
      list.append(row);
    });
    block.append(list);
    blocks.push(block);
  }
  blocks.forEach((block) => aiBreakdown.append(block));
}

function buildConceptPrompts(mode, promptText, hasSketch) {
  const subject = mode === "automotive"
    ? "an automotive vehicle concept"
    : "an architectural building concept";
  const sketchClause = hasSketch
    ? "The attached 2D sketch/blueprint is the reference. Keep its silhouette, proportions and key massing, and turn it into a photorealistic 3D concept render."
    : "No sketch was supplied, so realise the written brief as a photorealistic 3D concept render.";
  const imagePrompt = [
    `Create a photorealistic 3D concept render of ${subject}.`,
    sketchClause,
    promptText ? `Design brief: ${promptText}` : "",
    "Studio product photography, dramatic softbox lighting, dark graphite studio backdrop, 3/4 three-quarter hero view, high detail, sharp focus, no text, no watermarks, no people.",
  ].filter(Boolean).join(" ");

  const chatPrompt = [
    `You are a senior ${mode === "automotive" ? "automotive chassis and powertrain" : "structural and architectural"} engineer.`,
    `Produce an engineering breakdown for the following ${mode === "automotive" ? "vehicle" : "building"} concept.`,
    promptText ? `Concept brief: ${promptText}` : "Concept brief: derive a coherent concept from the title.",
    hasSketch ? "A 2D sketch/blueprint was provided as reference." : "",
    "Respond in plain text with exactly these four sections and nothing else:",
    "## Overview",
    "One short sentence.",
    "## Structural / Mechanical Specs",
    "6 to 8 bullet lines in the format `Key: value` (dimensions, weight, load, power, tolerances, etc.).",
    "## Materials",
    "4 to 6 bullet lines naming material and finish.",
    "## Part List",
    "6 to 10 bullet lines in the format `Part name - quantity and short note`.",
  ].filter(Boolean).join("\n");

  return { imagePrompt, chatPrompt };
}

function puterReady() {
  return typeof window.puter !== "undefined" && window.puter && window.puter.ai;
}

async function puterTxt2Img(prompt, imageFile) {
  if (!window.puter.ai.txt2img) throw new Error("Puter image generation is unavailable. Try reloading the page.");
  let result;
  // With a sketch attached, pass it as the reference image when the SDK supports it,
  // and fall back to text-only generation if the image argument is rejected.
  if (imageFile) {
    try {
      result = await window.puter.ai.txt2img(prompt, { image: imageFile });
    } catch (error) {
      result = await window.puter.ai.txt2img(prompt);
    }
  } else {
    result = await window.puter.ai.txt2img(prompt);
  }
  if (!result) throw new Error("Puter image generation returned no image.");
  if (typeof result === "string") return result;
  if (typeof result.src === "string" && result.src) return result.src;
  if (typeof result.toDataURL === "function") return result.toDataURL("image/png");
  throw new Error("Puter image generation returned an unsupported result.");
}

async function puterChat(prompt) {
  if (!window.puter.ai.chat) throw new Error("Puter AI chat is unavailable. Try reloading the page.");
  const response = await window.puter.ai.chat(prompt);
  if (typeof response === "string") return response;
  if (response?.text) return response.text;
  if (response?.message?.content) {
    const content = response.message.content;
    if (typeof content === "string") return content;
    if (Array.isArray(content)) return content.map((part) => (typeof part === "string" ? part : part?.text || "")).join("\n");
  }
  if (Array.isArray(response)) {
    return response.map((entry) => (typeof entry === "string" ? entry : entry?.text || entry?.message?.content || "")).join("\n");
  }
  return String(response ?? "");
}

function svgFallbackRender(title, subtitle) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#20242b"/><stop offset="1" stop-color="#111318"/></linearGradient>
      <radialGradient id="glow" cx="50%" cy="42%" r="60%"><stop offset="0" stop-color="#b6f36a" stop-opacity=".28"/><stop offset="1" stop-color="#b6f36a" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="1200" height="900" fill="url(#g)"/>
    <rect width="1200" height="900" fill="url(#glow)"/>
    <g stroke="#3a3e48" stroke-width="1" opacity=".55">
      <path d="M0 650 H1200 M0 700 H1200 M0 750 H1200 M0 800 H1200 M0 850 H1200"/>
      <path d="M150 560 L520 250 L900 350 L1050 600 L720 720 Z" fill="none" stroke="#b6f36a" stroke-width="3" opacity=".85"/>
      <path d="M150 560 L720 720 M520 250 L720 720 M900 350 L720 720" stroke="#b6f36a" stroke-width="2" opacity=".6"/>
    </g>
    <text x="600" y="430" text-anchor="middle" font-family="monospace" font-size="26" fill="#e8e9ed">${title}</text>
    <text x="600" y="465" text-anchor="middle" font-family="monospace" font-size="14" fill="#818692">${subtitle}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function generateConcept() {
  if (isGenerating) return;
  const promptText = aiPrompt.value.trim();
  if (!sketchFile && !promptText) {
    aiSetStatus("error", "Add a blueprint/sketch image or enter a text prompt first.");
    (sketchFile ? aiPrompt : aiSketchDrop).focus?.();
    return;
  }
  if (!puterReady()) {
    aiSetStatus("error", "AI service is not loaded. Check your connection and reload the page.");
    return;
  }
  isGenerating = true;
  aiGenerate.disabled = true;
  aiGenerate.classList.add("loading");
  aiGenerateLabel.textContent = "Generating concept…";
  aiSetStatus("busy", sketchFile
    ? "Generating photorealistic concept render from your sketch…"
    : "Generating photorealistic concept render from your prompt…");
  aiResult.hidden = false;
  aiBreakdown.replaceChildren();
  renderBreakdown(true);
  const mode = activeMode === "automotive" ? "automotive" : "architecture";
  const modeLabel = workspaceModes[mode].label;
  const prompts = buildConceptPrompts(mode, promptText, Boolean(sketchFile));

  let renderUrl = null;
  let imageError = null;
  let chatText = "";
  let chatError = null;

  // Run both AI calls together: the render is the visual, the chat is the breakdown.
  const imagePromise = puterTxt2Img(prompts.imagePrompt, sketchFile).catch((error) => {
    imageError = error;
    return null;
  });
  const chatPromise = puterChat(prompts.chatPrompt).catch((error) => {
    chatError = error;
    return "";
  });
  renderUrl = await imagePromise;
  if (!renderUrl) {
    const safeTitle = modeLabel + " CONCEPT";
    const safeSub = "AI RENDER UNAVAILABLE - SHOWING 3D VIEW";
    renderUrl = svgFallbackRender(safeTitle, safeSub);
    aiSetStatus("busy", "Image service unavailable. Showing a fallback concept preview…");
  }
  setConceptRender(renderUrl, renderUrl.startsWith("blob:"));
  aiStyleTag.textContent = workspaceModes[mode].styleTag;
  aiCompare.classList.toggle("single", !sketchFile);
  updateCompareAvailability();

  chatText = await chatPromise;
  if (!chatText && chatError) {
    chatText = `## Overview\nThe AI could not build a full breakdown for this concept (${chatError.message || "service error"}).`;
  } else if (!chatText) {
    chatText = "## Overview\nNo breakdown was returned for this concept.";
  }
  lastConcept = { breakdown: parseBreakdown(chatText), mode, prompt: promptText };
  renderBreakdown(false);
  try {
    buildGenerated3DModel(mode, promptText);
  } catch (error) {
    console.error("Unable to build the generated 3D concept assembly.", error);
  }

  if (imageError && !chatError) {
    aiSetStatus("done", "Concept preview and engineering breakdown ready (image service fallback used).");
  } else if (chatError && !imageError) {
    aiSetStatus("done", "Concept render ready. Breakdown used a short fallback.");
  } else if (imageError && chatError) {
    aiSetStatus("error", "AI service could not be reached. Check your connection and try again.");
  } else {
    aiSetStatus("done", "Concept render and AI engineering breakdown ready.");
  }
  isGenerating = false;
  aiGenerate.disabled = false;
  aiGenerate.classList.remove("loading");
  aiGenerateLabel.textContent = "Generate AI Concept";
}

// Mode switching
modeTabs.forEach((tab) => {
  tab.addEventListener("click", () => setWorkspaceMode(tab.dataset.mode));
});
modeTabs.forEach((tab, index) => {
  tab.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = (index + (event.key === "ArrowRight" ? 1 : -1) + modeTabs.length) % modeTabs.length;
    const target = modeTabs[next];
    target.focus();
    setWorkspaceMode(target.dataset.mode);
  });
});

// AI input tabs
document.querySelectorAll(".ai-tab").forEach((tab) => {
  tab.addEventListener("click", () => setAiInputTab(tab.dataset.aiInput));
});

// Sketch upload: file picker + drag and drop on the dropzone
aiSketchDrop.addEventListener("click", () => aiSketchInput.click());
aiSketchInput.addEventListener("change", (event) => {
  if (event.target.files.length) setSketchFile(event.target.files[0]);
  aiSketchInput.value = "";
});
["dragenter", "dragover"].forEach((type) => {
  aiSketchDrop.addEventListener(type, (event) => {
    event.preventDefault();
    event.stopPropagation();
    aiSketchDrop.classList.add("dragging");
  });
});
["dragleave", "drop"].forEach((type) => {
  aiSketchDrop.addEventListener(type, (event) => {
    event.preventDefault();
    event.stopPropagation();
    aiSketchDrop.classList.remove("dragging");
  });
});
aiSketchDrop.addEventListener("drop", (event) => {
  const files = event.dataTransfer?.files;
  if (!files?.length) return;
  const modelFile = Array.from(files).find((file) => /\.(glb|gltf|obj|stl)$/i.test(file.name));
  if (modelFile && files.length === 1) {
    // A 3D model dropped on the sketch zone is handed to the CAD loader.
    setWorkspaceMode("cad");
    loadCustomModel(files);
    return;
  }
  const imageFile = Array.from(files).find((file) => /^image\//.test(file.type) || /\.(png|jpe?g|webp|gif)$/i.test(file.name));
  if (imageFile) setSketchFile(imageFile);
});

// Generate + refine buttons
aiGenerate.addEventListener("click", generateConcept);
document.querySelector("#ai-refine")?.addEventListener("click", generateConcept);

// Before / after comparison slider (pointer + keyboard)
aiCompare.addEventListener("pointerdown", (event) => {
  if (aiCompare.classList.contains("single")) return;
  if (event.target === aiCompareHandle || event.target.closest?.("#ai-compare-handle")) {
    aiCompareHandle.focus?.();
  }
  compareDragging = true;
  try {
    // Capture on the event target (the track or the handle) so dragging can leave the card.
    event.target.setPointerCapture?.(event.pointerId);
  } catch (error) {
    // Non-active pointer id: dragging still works within the slider via window handlers.
  }
  const rect = aiCompare.getBoundingClientRect();
  setComparePosition(((event.clientX - rect.left) / rect.width) * 100);
});
const moveCompare = (event) => {
  if (!compareDragging) return;
  const rect = aiCompare.getBoundingClientRect();
  setComparePosition(((event.clientX - rect.left) / rect.width) * 100);
};
window.addEventListener("pointermove", moveCompare);
["pointerup", "pointercancel"].forEach((type) => {
  window.addEventListener(type, () => { compareDragging = false; });
});
aiCompareHandle.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    setComparePosition(comparePosition + (event.key === "ArrowRight" ? 5 : -5));
  } else if (event.key === "Home") {
    setComparePosition(0);
  } else if (event.key === "End") {
    setComparePosition(100);
  }
});

// Download render: keep the native anchor download, but if the AI returned a remote
// URL that the browser cannot download cross-origin, fetch it into a blob first.
aiDownload.addEventListener("click", async (event) => {
  if (!conceptRenderUrl || aiDownload.getAttribute("aria-disabled") === "true") {
    event.preventDefault();
    return;
  }
  if (conceptRenderUrl.startsWith("blob:") || conceptRenderUrl.startsWith("data:")) return;
  event.preventDefault();
  try {
    const response = await fetch(conceptRenderUrl);
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = aiDownload.getAttribute("download") || "engivision-concept.png";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
  } catch (error) {
    window.open(conceptRenderUrl, "_blank", "noopener");
  }
});

// Expose a tiny hook for automated checks and future integrations.
window.__engivision = {
  setWorkspaceMode,
  generateConcept,
  getMode: () => activeMode,
  getLastConcept: () => lastConcept,
  buildGenerated3DModel,
  getCamera: () => ({
    position: camera.position.toArray().map((v) => Number(v.toFixed(3))),
    rotation: [camera.rotation.x, camera.rotation.y, camera.rotation.z].map((v) => Number(v.toFixed(3))),
    target: controls ? controls.target.toArray().map((v) => Number(v.toFixed(3))) : null,
    controlsEnabled: controls ? controls.enabled : false,
  }),
  isWalking: () => walkthroughActive,
  isCrouching: () => walkCrouch,
  getVehicleState: () => ({
    active: vehicleControlsActive,
    hoodOpen: vehicleHoodOpen,
    engineExtracted: vehicleEngineExtracted,
    lightsOn: vehicleLightsOn,
    hoodProgress: Number(vehicleHoodProgress.toFixed(3)),
    engineProgress: Number(vehicleEngineProgress.toFixed(3)),
    lightsProgress: Number(vehicleLightsProgress.toFixed(3)),
    hoodAngle: vehicleParts?.hoodHinge ? Number(vehicleParts.hoodHinge.rotation.x.toFixed(3)) : null,
    hoodHingeAngleQuat: vehicleParts?.hoodHinge ? Number((2 * Math.acos(Math.min(1, Math.abs(vehicleParts.hoodHinge.quaternion.w)))).toFixed(3)) : null,
    engineY: vehicleParts?.engine[0] ? Number(vehicleParts.engine[0].position.y.toFixed(3)) : null,
    engineZ: vehicleParts?.engine[0] ? Number(vehicleParts.engine[0].position.z.toFixed(3)) : null,
    headlightEmissive: vehicleParts?.headlights[0]?.material?.emissiveIntensity ?? null,
    tailEmissive: vehicleParts?.tailLights[0]?.material?.emissiveIntensity ?? null,
    indicatorEmissive: vehicleParts?.indicators[0]?.material?.emissiveIntensity ?? null,
    indicatorCount: vehicleParts?.indicators.length ?? 0,
  }),
};

// Initial state: CAD Inspector is the default mode.
setWorkspaceMode("cad");
updateCompareAvailability();
aiSetStatus("", "Ready. Add an image or prompt, then generate.");

/* ---------- Puter auth: Connect Puter button ---------- */
const puterConnect = document.querySelector("#puter-connect");
const puterLabel = document.querySelector("#puter-label");

function setPuterConnected(username) {
  const name = String(username || "").replace(/^@+/, "").trim();
  if (!name) return;
  puterConnect.classList.add("connected");
  puterLabel.textContent = `@${name}`;
  puterConnect.title = `Signed in to Puter as @${name}`;
  puterConnect.setAttribute("aria-label", `Connected to Puter as @${name}`);
}

async function refreshPuterSession() {
  if (typeof puter === "undefined" || !puter.auth) return;
  try {
    if (!puter.auth.isSignedIn()) return;
    const user = await puter.auth.getUser();
    if (user?.username) setPuterConnected(user.username);
  } catch (error) {
    console.warn("Unable to read the Puter session.", error);
  }
}

if (puterConnect) {
  puterConnect.addEventListener("click", async () => {
    if (typeof puter === "undefined" || !puter.auth) {
      showToast("Puter is not available. Check your connection and reload.");
      return;
    }
    if (puter.auth.isSignedIn?.()) {
      await refreshPuterSession();
      return;
    }
    puterConnect.disabled = true;
    const previousLabel = puterLabel.textContent;
    puterLabel.textContent = "Connecting…";
    try {
      await puter.auth.signIn();
      const user = await puter.auth.getUser();
      if (user?.username) {
        setPuterConnected(user.username);
        showToast(`Connected to Puter as @${user.username}`);
      } else {
        puterLabel.textContent = previousLabel;
        showToast("Signed in, but no Puter username was returned.");
      }
    } catch (error) {
      console.error("Puter sign-in failed.", error);
      puterLabel.textContent = previousLabel;
      showToast("Puter sign-in was cancelled or failed.");
    } finally {
      puterConnect.disabled = false;
    }
  });
  // Keep the button in sync if the user returns to this tab after signing in elsewhere.
  window.addEventListener("focus", () => { refreshPuterSession(); });
  refreshPuterSession();
}

/* =====================================================================
 * First-person walkthrough (Architecture Lab only)
 * "Walk Inside (WASD)" disables OrbitControls and drops the camera inside
 * the building at eye level (y = 1.7). WASD / arrow keys walk, mouse-drag
 * looks around, "Crouch / Low View" drops to y = 0.75, and Esc (or Exit)
 * smoothly restores OrbitControls and the exterior ISO view.
 * ===================================================================== */

var walkthroughReady = false;
// Declared with var so render() (called during module init, before this block
// runs) can safely read it without hitting the temporal dead zone.
var walkthroughActive = false;
// Same reason: render() reads this on every frame before the vehicle block runs.
var vehicleControlsReady = false;
var vehicleControlsActive = false;

const WALK_EYE_HEIGHT = 1.7;
const WALK_CROUCH_HEIGHT = 0.75;
const WALK_SPEED = 2.6;          // units per second at eye level
const WALK_CROUCH_SPEED = 1.6;
const WALK_LOOK_SENSITIVITY = 0.0042;
const WALK_HEIGHT_LERP = 7;      // how fast eye/crouch height blends

let walkCrouch = false;
let walkYaw = 0;
let walkPitch = 0;
let walkTargetHeight = WALK_EYE_HEIGHT;
let walkCurrentHeight = WALK_EYE_HEIGHT;
let walkBounds = null;
let walkSavedState = null;
let walkLooking = false;
let walkLastPointer = null;
let walkTransition = null;
const walkKeys = new Set();

const walkToggle = document.querySelector("#walk-toggle");
const walkToggleLabel = document.querySelector("#walk-toggle-label");
const crouchToggle = document.querySelector("#crouch-toggle");
const crouchToggleLabel = document.querySelector("#crouch-toggle-label");
const walkHint = document.querySelector("#walk-hint");
const walkBanner = document.querySelector("#walk-banner");
const walkBannerMode = document.querySelector("#walk-banner-mode");
const walkExitButton = document.querySelector("#walk-exit");
const viewportEl = document.querySelector("#viewport");

function setWalkUi() {
  walkToggle.classList.toggle("active", walkthroughActive);
  walkToggle.setAttribute("aria-pressed", String(walkthroughActive));
  walkToggleLabel.textContent = walkthroughActive ? "Exit Walkthrough" : "Walk Inside (WASD)";
  crouchToggle.disabled = !walkthroughActive;
  crouchToggle.classList.toggle("active", walkthroughActive && walkCrouch);
  crouchToggle.setAttribute("aria-pressed", String(walkthroughActive && walkCrouch));
  crouchToggleLabel.textContent = walkthroughActive && walkCrouch ? "Crouch / Low View · ON" : "Crouch / Low View";
  viewportEl.classList.toggle("walkthrough", walkthroughActive);
  walkBanner.hidden = !walkthroughActive;
  if (walkthroughActive) {
    walkBannerMode.textContent = walkCrouch ? "LOW VIEW · y 0.75" : "EYE LEVEL · y 1.7";
    walkHint.textContent = walkCrouch
      ? "Low view at y = 0.75 — inspect under counters, sinks and foundation ducts. W A S D / arrows to move, drag to look, Esc to exit."
      : "You are inside at eye level (y = 1.7). Move with W A S D or the arrow keys, drag to look around. Esc exits.";
  } else {
    walkHint.textContent = "Enter the building at eye level (y = 1.7), move with W A S D or the arrow keys, and drag to look around. Esc exits.";
  }
}

function walkthroughStartPose() {
  // Stand in the open front-left bay just inside the glazed facade and look
  // diagonally into the room toward the mezzanine and dining table, so the
  // first view has a clear sightline instead of staring into the counter block.
  const bounds = getModelBounds();
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const height = Math.max(size.y, 0.001);
  const footY = bounds.min.y;
  const startY = footY + WALK_EYE_HEIGHT;
  const startX = center.x - size.x * 0.12;
  const startZ = center.z + size.z * 0.3;
  return {
    position: new THREE.Vector3(startX, startY, startZ),
    yaw: -0.26, // camera yaw 0 faces -Z; negative looks slightly right toward the room
    pitch: -0.08,
    bounds,
    footY,
    height,
  };
}

function enterWalkthrough() {
  if (walkthroughActive) return;
  if (activeMode !== "architecture") {
    showToast("Walkthrough is available in Architecture Lab.");
    return;
  }
  if (!controls) return;
  if (measureMode) document.querySelector("#measure-toggle")?.click();
  walkSavedState = {
    position: camera.position.clone(),
    quaternion: camera.quaternion.clone(),
    target: controls.target.clone(),
    enabled: controls.enabled,
  };
  const pose = walkthroughStartPose();
  walkBounds = pose.bounds;
  walkthroughActive = true;
  walkCrouch = false;
  walkTargetHeight = WALK_EYE_HEIGHT;
  walkCurrentHeight = pose.position.y;
  walkYaw = pose.yaw;
  walkPitch = pose.pitch;
  controls.enabled = false;
  walkKeys.clear();
  // Start from the current camera pose and glide to the interior start point.
  const fromPose = { yaw: camYawOf(camera), pitch: camPitchOf(camera), position: camera.position.clone() };
  walkTransition = {
    fromPos: fromPose.position,
    fromYaw: fromPose.yaw,
    fromPitch: fromPose.pitch,
    toPos: pose.position.clone(),
    toYaw: pose.yaw,
    toPitch: pose.pitch,
    startedAt: performance.now(),
    duration: 620,
  };
  applyWalkCameraPose(walkYaw, walkPitch, camera.position.y);
  setWalkUi();
  showToast("Walkthrough on — W A S D to move, drag to look, Esc to exit.");
}

function camYawOf(object) {
  const direction = new THREE.Vector3();
  object.getWorldDirection(direction);
  return Math.atan2(-direction.x, -direction.z);
}

function camPitchOf(object) {
  const direction = new THREE.Vector3();
  object.getWorldDirection(direction);
  return Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1));
}

function applyWalkCameraPose(yaw, pitch, height) {
  camera.rotation.order = "YXZ";
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;
  camera.rotation.z = 0;
  if (height !== undefined) camera.position.y = height;
}

function exitWalkthroughBare() {
  if (!walkthroughActive && !walkTransition) return;
  const wasWalking = walkthroughActive;
  walkthroughActive = false;
  walkCrouch = false;
  walkKeys.clear();
  walkLooking = false;
  walkLastPointer = null;
  if (walkTransition) cancelAnimationFrame(walkTransition);
  walkTransition = null;
  if (controls) {
    controls.enabled = walkSavedState?.enabled ?? true;
  }
  if (wasWalking) {
    // Put the exterior camera back immediately so the next mode starts outside.
    const saved = walkSavedState || {};
    const centered = getModelBounds().getCenter(new THREE.Vector3());
    const target = saved.target ? saved.target.clone() : centered;
    const home = computeExteriorCameraPose(target);
    camera.position.copy(home.position);
    camera.rotation.order = "XYZ";
    camera.lookAt(target);
    if (controls) {
      controls.target.copy(target);
      controls.update();
    }
  }
  walkSavedState = null;
  setWalkUi();
}

function exitWalkthrough() {
  if (!walkthroughActive) return;
  if (walkTransition && !walkTransition.toPos) return; // already exiting
  // Smoothly restore the exterior camera and OrbitControls.
  const fromPos = camera.position.clone();
  const fromQuat = camera.quaternion.clone();
  const saved = walkSavedState || {};
  const controlsTarget = saved.target ? saved.target.clone() : getModelBounds().getCenter(new THREE.Vector3());
  const home = computeExteriorCameraPose(controlsTarget);
  const homePos = home.position;
  walkthroughActive = false;
  walkCrouch = false;
  walkKeys.clear();
  walkLooking = false;
  walkLastPointer = null;
  walkTransition = null;
  controls.enabled = false; // handed back once the glide finishes
  const restoreCamera = new THREE.PerspectiveCamera();
  restoreCamera.position.copy(homePos);
  restoreCamera.lookAt(controlsTarget);
  const toQuat = restoreCamera.quaternion.clone();
  const startedAt = performance.now();
  const duration = 620;
  const tick = (now) => {
    const progress = Math.min((now - startedAt) / duration, 1);
    const eased = 1 - (1 - progress) ** 3;
    camera.position.lerpVectors(fromPos, homePos, eased);
    camera.quaternion.slerpQuaternions(fromQuat, toQuat, eased);
    if (progress < 1) {
      walkTransition = requestAnimationFrame(tick);
    } else {
      walkTransition = null;
      camera.position.copy(homePos);
      camera.quaternion.copy(toQuat);
      if (controls) {
        controls.target.copy(controlsTarget);
        controls.enabled = true;
        controls.update();
      }
      camera.rotation.order = "XYZ";
      walkSavedState = null;
    }
  };
  walkTransition = requestAnimationFrame(tick);
  setWalkUi();
  showToast("Walkthrough ended — exterior view restored.");
}

function computeExteriorCameraPose(center) {
  // Same framing rules as animateCamera("iso"): the generated building uses the
  // corner-projected fit, sample assemblies keep the original ISO fit.
  const direction = cameraPresets.iso.clone().normalize();
  const bounds = getModelBounds();
  let distance;
  if (activeModel.userData.aiConceptModel) {
    distance = fitDistanceForGeneratedModel(bounds, center, direction);
  } else {
    const size = bounds.getSize(new THREE.Vector3());
    const fitSize = new THREE.Vector3(size.z, size.y, size.z);
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
    const verticalFit = fitSize.y / (2 * Math.tan(halfFov));
    const horizontalFit = fitSize.x / (2 * Math.tan(halfFov) * camera.aspect);
    const minDistance = Math.max(2.8, fitSize.z * 0.62);
    distance = Math.max(verticalFit, horizontalFit, fitSize.z, minDistance) * 1.28;
  }
  return { position: center.clone().addScaledVector(direction, distance), direction };
}

function toggleWalkCrouch() {
  if (!walkthroughActive) return;
  walkCrouch = !walkCrouch;
  walkTargetHeight = walkCrouch ? WALK_CROUCH_HEIGHT : WALK_EYE_HEIGHT;
  setWalkUi();
}

function walkVerticalBounds() {
  if (!walkBounds) return { min: 0.4, max: 1.7 };
  const foot = walkBounds.min.y;
  return { min: foot + 0.45, max: foot + walkBounds.max.y - 0.25 };
}

function updateWalkthrough(delta) {
  // Intro glide from the exterior camera into the building.
  if (walkTransition && walkTransition.toPos) {
    const { fromPos, toPos, fromYaw, toYaw, fromPitch, toPitch, startedAt, duration } = walkTransition;
    const progress = Math.min((performance.now() - startedAt) / duration, 1);
    const eased = 1 - (1 - progress) ** 3;
    const yaw = fromYaw + (toYaw - fromYaw) * eased;
    const pitch = fromPitch + (toPitch - fromPitch) * eased;
    const pos = fromPos.clone().lerp(toPos, eased);
    walkYaw = yaw;
    walkPitch = pitch;
    walkCurrentHeight = pos.y;
    camera.position.copy(pos);
    applyWalkCameraPose(yaw, pitch, undefined);
    if (progress >= 1) walkTransition = null;
    return;
  }

  const forward = new THREE.Vector3(-Math.sin(walkYaw), 0, -Math.cos(walkYaw));
  const right = new THREE.Vector3(Math.cos(walkYaw), 0, -Math.sin(walkYaw));
  const move = new THREE.Vector3();
  if (walkKeys.has("KeyW") || walkKeys.has("ArrowUp")) move.add(forward);
  if (walkKeys.has("KeyS") || walkKeys.has("ArrowDown")) move.sub(forward);
  if (walkKeys.has("KeyD") || walkKeys.has("ArrowRight")) move.add(right);
  if (walkKeys.has("KeyA") || walkKeys.has("ArrowLeft")) move.sub(right);
  if (move.lengthSq() > 0) {
    move.normalize().multiplyScalar((walkCrouch ? WALK_CROUCH_SPEED : WALK_SPEED) * delta);
    camera.position.add(move);
  }
  // Clamp walking to the building footprint (with a small outside allowance).
  if (walkBounds) {
    const pad = 0.25;
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, walkBounds.min.x - pad, walkBounds.max.x + pad);
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, walkBounds.min.z - pad, walkBounds.max.z + pad);
  }
  // Blend the camera toward eye level (1.7) or crouch height (0.75) above the floor.
  const footY = walkBounds ? walkBounds.min.y : 0;
  const targetY = footY + walkTargetHeight;
  walkCurrentHeight += (targetY - walkCurrentHeight) * Math.min(1, WALK_HEIGHT_LERP * delta);
  walkCurrentHeight = Math.abs(targetY - walkCurrentHeight) < 0.002 ? targetY : walkCurrentHeight;
  const limits = walkVerticalBounds();
  camera.position.y = THREE.MathUtils.clamp(walkCurrentHeight, limits.min, limits.max);
  applyWalkCameraPose(walkYaw, walkPitch, undefined);
}

// Button + keyboard wiring
walkToggle.addEventListener("click", () => {
  if (walkthroughActive) exitWalkthrough();
  else enterWalkthrough();
});
crouchToggle.addEventListener("click", toggleWalkCrouch);
walkExitButton.addEventListener("click", exitWalkthrough);

window.addEventListener("keydown", (event) => {
  if (!walkthroughActive) return;
  if (event.key === "Escape") {
    event.preventDefault();
    exitWalkthrough();
    return;
  }
  if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) {
    event.preventDefault();
    walkKeys.add(event.code);
  }
});
window.addEventListener("keyup", (event) => {
  walkKeys.delete(event.code);
});
window.addEventListener("blur", () => walkKeys.clear());

// Mouse-drag look-around inside the viewport (no pointer lock needed).
function walkLookStart(event) {
  if (!walkthroughActive || (walkTransition && walkTransition.toPos)) return;
  if (event.button !== 0 && event.pointerType === "mouse") return;
  walkLooking = true;
  walkLastPointer = { x: event.clientX, y: event.clientY };
  renderer?.domElement.setPointerCapture?.(event.pointerId);
  event.preventDefault();
}
function walkLookMove(event) {
  if (!walkthroughActive || !walkLooking || !walkLastPointer) return;
  const dx = event.clientX - walkLastPointer.x;
  const dy = event.clientY - walkLastPointer.y;
  walkLastPointer = { x: event.clientX, y: event.clientY };
  walkYaw -= dx * WALK_LOOK_SENSITIVITY;
  walkPitch = THREE.MathUtils.clamp(walkPitch - dy * WALK_LOOK_SENSITIVITY, -1.25, 1.25);
}
function walkLookEnd() {
  walkLooking = false;
  walkLastPointer = null;
}
if (renderer) {
  renderer.domElement.addEventListener("pointerdown", walkLookStart);
  renderer.domElement.addEventListener("pointermove", walkLookMove);
  renderer.domElement.addEventListener("pointerup", walkLookEnd);
  renderer.domElement.addEventListener("pointercancel", walkLookEnd);
  renderer.domElement.addEventListener("pointerleave", walkLookEnd);
}

// Camera preset buttons and Reset View double as an exit while walking.
document.querySelectorAll(".preset-button").forEach((button) => {
  button.addEventListener("click", () => { if (walkthroughActive) exitWalkthrough(); });
});
document.querySelector("#reset-camera").addEventListener("click", () => { if (walkthroughActive) exitWalkthrough(); });

setWalkUi();
walkthroughReady = true;

/* =====================================================================
 * Automotive Lab mechanical controls
 * Three toggle buttons in the Automotive Lab sidebar drive the named parts
 * of the active AI vehicle: the Hood hinges open/closed around its rear
 * edge, the Engine_Block lifts up and forward out of the engine bay, and
 * the headlights / tail lights switch on while amber indicators blink.
 * All motion runs inside the main render loop and eases smoothly.
 * ===================================================================== */

const VEHICLE_PARTS = {
  hood: "Hood",
  hoodExtra: ["Hood_Vent", "Hood_Latch"],
  engine: ["Engine_Block", "Engine_Head", "Engine_Pulley", "Intake_Manifold"],
  headlights: ["Headlight_L", "Headlight_R"],
  tailLights: ["Tail_Light_L", "Tail_Light_R", "Tail_Light_Bar"],
  indicators: ["Turn_Signal_FL", "Turn_Signal_FR", "Turn_Signal_RL", "Turn_Signal_RR"],
};

const VEHICLE_ANIM = {
  hoodOpenRadians: -0.95,     // rotate about the rear hinge edge so the front lifts up
  engineUp: 0.62,
  engineForward: 0.55,
  lightsOnEmissive: 3.2,
  indicatorBlinkHz: 1.6,
};

let vehicleParts = null;
let vehicleHoodOpen = false;
let vehicleEngineExtracted = false;
let vehicleLightsOn = false;
let vehicleHoodProgress = 0;
let vehicleEngineProgress = 0;
let vehicleLightsProgress = 0;
let vehicleClock = 0;

const hoodToggle = document.querySelector("#hood-toggle");
const engineToggle = document.querySelector("#engine-toggle");
const lightsToggle = document.querySelector("#lights-toggle");
const vehicleHint = document.querySelector("#vehicle-hint");

function smooth01(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}



function findVehicleParts() {
  const parts = { hood: null, hoodHinge: null, engine: [], headlights: [], tailLights: [], indicators: [] };
  const byName = (name) => activeModel.getObjectByName(name);
  VEHICLE_PARTS.engine.forEach((name) => { const node = byName(name); if (node) parts.engine.push(node); });
  VEHICLE_PARTS.headlights.forEach((name) => { const node = byName(name); if (node) parts.headlights.push(node); });
  VEHICLE_PARTS.tailLights.forEach((name) => { const node = byName(name); if (node) parts.tailLights.push(node); });
  VEHICLE_PARTS.indicators.forEach((name) => { const node = byName(name); if (node) parts.indicators.push(node); });

  const hood = byName(VEHICLE_PARTS.hood);
  if (hood) {
    parts.hood = hood;
    const extras = VEHICLE_PARTS.hoodExtra.map((name) => byName(name)).filter(Boolean);
    activeModel.updateMatrixWorld(true);
    // The hinge sits on the hood's rear (min z) edge, centred left-right.
    hood.geometry.computeBoundingBox();
    const box = hood.geometry.boundingBox;
    const anchor = new THREE.Vector3((box.min.x + box.max.x) / 2, 0, box.min.z);
    hood.localToWorld(anchor);
    const hinge = new THREE.Group();
    hinge.name = "Hood_Hinge";
    hinge.position.copy(activeModel.worldToLocal(anchor));
    activeModel.add(hinge);
    hinge.updateMatrixWorld(true);
    // Reparent the hood (and its vent + latch) under the hinge, keeping pose.
    hinge.attach(hood);
    extras.forEach((extra) => hinge.attach(extra));
    parts.hoodHinge = hinge;
  }
  return parts;
}

function setupVehicleParts() {
  vehicleParts = findVehicleParts();
  vehicleParts.rest = new Map();
  const store = (object) => {
    if (!object || vehicleParts.rest.has(object)) return;
    vehicleParts.rest.set(object, {
      position: object.position.clone(),
      quaternion: object.quaternion.clone(),
      scale: object.scale.clone(),
    });
  };
  vehicleParts.engine.forEach(store);
  if (vehicleParts.hoodHinge) store(vehicleParts.hoodHinge);
  // Remember each light/indicator mesh's original emissive intensity.
  const remember = (object) => {
    if (!object || !object.material) return;
    const surfaces = Array.isArray(object.material) ? object.material : [object.material];
    surfaces.forEach((surface) => {
      if (surface?.emissive && object.userData.vehicleEmissiveBase === undefined) {
        object.userData.vehicleEmissiveBase = surface.emissiveIntensity ?? 1;
        surface.userData.vehicleEmissiveBase = object.userData.vehicleEmissiveBase;
      }
    });
  };
  [...vehicleParts.headlights, ...vehicleParts.tailLights, ...vehicleParts.indicators].forEach(remember);
  vehicleControlsActive = Boolean(vehicleParts.hood || vehicleParts.engine.length || vehicleParts.headlights.length || vehicleParts.tailLights.length || vehicleParts.indicators.length);
  vehicleHoodOpen = false;
  vehicleEngineExtracted = false;
  vehicleLightsOn = false;
  vehicleHoodProgress = 0;
  vehicleEngineProgress = 0;
  vehicleLightsProgress = 0;
  vehicleClock = 0;
  applyVehicleTransforms();
  setVehicleLightsIntensity();
  setVehicleButtonState();
}

function resetVehicleControls() {
  if (!vehicleControlsReady) return;
  vehicleHoodOpen = false;
  vehicleEngineExtracted = false;
  vehicleLightsOn = false;
  vehicleHoodProgress = 0;
  vehicleEngineProgress = 0;
  vehicleLightsProgress = 0;
  if (vehicleParts) {
    applyVehicleTransforms();
    setVehicleLightsIntensity();
  }
  setVehicleButtonState();
}

function applyVehicleTransforms() {
  if (!vehicleParts) return;
  const hoodT = smooth01(vehicleHoodProgress);
  if (vehicleParts.hoodHinge) {
    const rest = vehicleParts.rest.get(vehicleParts.hoodHinge);
    const openQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), VEHICLE_ANIM.hoodOpenRadians);
    // Rotating about +X with a negative angle lifts the front (+Z) of the hood upward.
    vehicleParts.hoodHinge.quaternion.copy(rest ? rest.quaternion : new THREE.Quaternion()).multiply(openQuat.clone().slerp(new THREE.Quaternion(), 1 - hoodT));
    vehicleParts.hoodHinge.updateMatrixWorld(true);
  }
  const engineT = smooth01(vehicleEngineProgress);
  vehicleParts.engine.forEach((node) => {
    const rest = vehicleParts.rest.get(node);
    if (!rest) return;
    // Slide up and forward (+Z) out of the engine bay.
    node.position.copy(rest.position).add(new THREE.Vector3(0, VEHICLE_ANIM.engineUp, VEHICLE_ANIM.engineForward).multiplyScalar(engineT));
    node.quaternion.copy(rest.quaternion);
    node.scale.copy(rest.scale);
  });
}

function setLightEmissive(node, intensity) {
  if (!node || !node.material) return;
  const surfaces = Array.isArray(node.material) ? node.material : [node.material];
  surfaces.forEach((surface) => {
    if (surface?.emissive) surface.emissiveIntensity = intensity;
  });
}

function setVehicleLightsIntensity() {
  if (!vehicleParts) return;
  const lit = smooth01(vehicleLightsProgress);
  const glow = VEHICLE_ANIM.lightsOnEmissive;
  const apply = (node) => {
    const base = node.userData.vehicleEmissiveBase ?? 1;
    setLightEmissive(node, base + (glow - base) * lit);
  };
  vehicleParts.headlights.forEach(apply);
  vehicleParts.tailLights.forEach(apply);
  // Amber indicators pulse smoothly while the lights are on.
  const blink = vehicleLightsOn
    ? 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(vehicleClock * Math.PI * 2 * VEHICLE_ANIM.indicatorBlinkHz))
    : 0;
  vehicleParts.indicators.forEach((node) => {
    const base = node.userData.vehicleEmissiveBase ?? 1;
    const target = VEHICLE_ANIM.lightsOnEmissive * 1.15;
    setLightEmissive(node, base + (target - base) * lit * blink);
  });
}

function setVehicleButtonState() {
  if (!hoodToggle) return;
  hoodToggle.classList.toggle("active", vehicleHoodOpen);
  hoodToggle.setAttribute("aria-pressed", String(vehicleHoodOpen));
  engineToggle.classList.toggle("active", vehicleEngineExtracted);
  engineToggle.setAttribute("aria-pressed", String(vehicleEngineExtracted));
  lightsToggle.classList.toggle("active", vehicleLightsOn);
  lightsToggle.setAttribute("aria-pressed", String(vehicleLightsOn));
  if (!vehicleHint) return;
  if (!vehicleParts || !vehicleControlsActive) {
    vehicleHint.textContent = "Generate a vehicle concept in Automotive Lab, then open the hood, lift out the engine block, or switch the lights and indicators on.";
    return;
  }
  const notes = [];
  if (vehicleHoodOpen) notes.push("Hood open");
  if (vehicleEngineExtracted) notes.push("Engine block extracted — orbit to inspect it from any side");
  if (vehicleLightsOn) notes.push("Headlights & tail lights on, amber indicators blinking");
  vehicleHint.textContent = notes.length ? `${notes.join(" · ")}. Click any part to inspect it.` : "Click any part of the car to highlight it; use the buttons above to move the hood and engine block.";
}

function updateVehicleControls(delta) {
  if (!vehicleParts) return;
  vehicleClock += delta;
  const hoodTarget = vehicleHoodOpen ? 1 : 0;
  const engineTarget = vehicleEngineExtracted ? 1 : 0;
  const lightsTarget = vehicleLightsOn ? 1 : 0;
  const blend = 1 - Math.exp(-10 * delta);
  vehicleHoodProgress += (hoodTarget - vehicleHoodProgress) * blend;
  vehicleEngineProgress += (engineTarget - vehicleEngineProgress) * blend;
  vehicleLightsProgress += (lightsTarget - vehicleLightsProgress) * blend;
  if (Math.abs(hoodTarget - vehicleHoodProgress) < 0.001) vehicleHoodProgress = hoodTarget;
  if (Math.abs(engineTarget - vehicleEngineProgress) < 0.001) vehicleEngineProgress = engineTarget;
  if (Math.abs(lightsTarget - vehicleLightsProgress) < 0.001) vehicleLightsProgress = lightsTarget;
  applyVehicleTransforms();
  setVehicleLightsIntensity();
}

function requireVehicle() {
  if (vehicleParts && vehicleControlsActive) return true;
  showToast("Generate an AI vehicle concept first (Automotive Lab → Generate AI Concept).");
  return false;
}

function toggleVehicleHood() {
  if (!requireVehicle()) return;
  vehicleHoodOpen = !vehicleHoodOpen;
  setVehicleButtonState();
}

function toggleVehicleEngine() {
  if (!requireVehicle()) return;
  vehicleEngineExtracted = !vehicleEngineExtracted;
  // Open the hood as the engine lifts so it clears the hood line.
  if (vehicleEngineExtracted && !vehicleHoodOpen && vehicleParts.hoodHinge) vehicleHoodOpen = true;
  setVehicleButtonState();
}

function toggleVehicleLights() {
  if (!requireVehicle()) return;
  vehicleLightsOn = !vehicleLightsOn;
  setVehicleButtonState();
}

if (hoodToggle) {
  hoodToggle.addEventListener("click", toggleVehicleHood);
  engineToggle.addEventListener("click", toggleVehicleEngine);
  lightsToggle.addEventListener("click", toggleVehicleLights);
}

setVehicleButtonState();
vehicleControlsActive = false;
vehicleControlsReady = true;
