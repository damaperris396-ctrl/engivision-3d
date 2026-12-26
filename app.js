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
  const partName = selectedMesh.name.trim() || `Mesh ${modelMeshes.indexOf(selectedMesh) + 1}`;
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
    name.textContent = object.name.trim() || `Mesh ${String(index + 1).padStart(2, "0")}`;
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
  explosionEntries = modelMeshes.map((object, index) => {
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

function selectMesh(object) {
  if (!object || object === selectedMesh) return;
  clearSelection();
  selectedMesh = object;
  selectedOriginalMaterials = object.material;
  const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
  const partName = object.name.trim() || `Mesh ${modelMeshes.indexOf(object) + 1}`;
  object.name = partName;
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
  materials.forEach((entry) => entry.dispose());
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

function animateCamera(preset) {
  if (!controls) return;
  const target = controls.target.clone();
  const direction = cameraPresets[preset]?.clone().normalize();
  if (!direction) return;
  const bounds = getModelBounds();
  const size = bounds.getSize(new THREE.Vector3());
  const fitSize = preset === "iso" ? new THREE.Vector3(size.z, size.y, size.z) : size;
  const verticalFit = fitSize.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  const horizontalFit = fitSize.x / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
  const minDistance = Math.max(2.8, fitSize.z * 0.62);
  const distance = Math.max(verticalFit, horizontalFit, fitSize.z, minDistance) * 1.28;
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
  controls.update(Math.min(clock.getDelta(), 0.05));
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
