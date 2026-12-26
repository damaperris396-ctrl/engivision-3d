import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const host = document.querySelector("#canvas-host");
const loadingState = document.querySelector("#loading-state");
const webglError = document.querySelector("#webgl-error");

const scene = new THREE.Scene();
scene.background = new THREE.Color("#171a20");
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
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
let activeModel = new THREE.Group();
scene.add(activeModel);
let modelName = "housing";

function mesh(geometry, surface = material, parent = activeModel, position = [0, 0, 0], rotation = [0, 0, 0]) {
  const object = new THREE.Mesh(geometry, surface);
  object.position.set(...position);
  object.rotation.set(...rotation);
  object.castShadow = true;
  object.receiveShadow = true;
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
  hub.position.y = 0.94;
  activeModel.add(hub);
  for (let index = 0; index < 9; index += 1) {
    const blade = mesh(new THREE.BoxGeometry(0.68, 0.09, 0.2), material, hub, [0.47, 0, 0], [0, 0, 0.16]);
    blade.rotation.y = (index / 9) * Math.PI * 2;
    blade.position.set(Math.cos((index / 9) * Math.PI * 2) * 0.45, 0, Math.sin((index / 9) * Math.PI * 2) * 0.45);
    blade.rotation.y = -(index / 9) * Math.PI * 2;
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

function setModel(name) {
  if (!modelDefinitions[name]) return;
  activeModel.traverse((object) => {
    if (object.isMesh) {
      object.geometry.dispose();
      if (Array.isArray(object.material)) object.material.forEach((entry) => entry.dispose());
      else if (![material, darkMaterial, accentMaterial].includes(object.material)) object.material.dispose();
    }
  });
  scene.remove(activeModel);
  activeModel = new THREE.Group();
  scene.add(activeModel);
  modelName = name;
  modelDefinitions[name].create();
  document.querySelector("#model-title").textContent = modelDefinitions[name].title;
  document.querySelector("#object-name").textContent = modelDefinitions[name].object;
  controls?.target.set(0, name === "gear" ? 0.45 : 0.9, 0);
  animateCamera("iso");
}

const cameraPresets = {
  iso: new THREE.Vector3(6.2, 4.7, 7.4),
  front: new THREE.Vector3(0, 1.25, 9.5),
  top: new THREE.Vector3(0.01, 11, 0.01),
  side: new THREE.Vector3(9.5, 1.25, 0),
};
let cameraAnimation;

function animateCamera(preset) {
  if (!controls) return;
  const targetPosition = cameraPresets[preset];
  if (!targetPosition) return;
  if (cameraAnimation) cancelAnimationFrame(cameraAnimation);
  const start = camera.position.clone();
  const target = targetPosition.clone();
  const startedAt = performance.now();
  const duration = 500;
  const tick = (now) => {
    const progress = Math.min((now - startedAt) / duration, 1);
    const eased = 1 - (1 - progress) ** 3;
    camera.position.lerpVectors(start, target, eased);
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
  controls.update(delta);
  renderer.render(scene, camera);
  if (!hasRendered) {
    hasRendered = true;
    loadingState.classList.add("hidden");
    window.setTimeout(() => { loadingState.hidden = true; }, 300);
  }
}

modelDefinitions.housing.create();
resize();
if (renderer) render();

document.querySelector("#model-select").addEventListener("change", (event) => setModel(event.target.value));
document.querySelectorAll(".preset-button").forEach((button) => {
  button.addEventListener("click", () => animateCamera(button.dataset.view));
});
document.querySelector("#reset-camera").addEventListener("click", () => {
  controls.target.set(0, modelName === "gear" ? 0.45 : 0.9, 0);
  animateCamera("iso");
});
document.querySelector("#wireframe-toggle").addEventListener("change", (event) => {
  [material, darkMaterial, accentMaterial].forEach((surface) => { surface.wireframe = event.target.checked; });
  document.querySelector("#render-mode-badge").textContent = event.target.checked ? "WIREFRAME" : "PBR MATERIAL";
});
document.querySelector("#grid-toggle").addEventListener("change", (event) => { grid.visible = event.target.checked; });
document.querySelector("#material-toggle").addEventListener("change", (event) => {
  const enabled = event.target.checked;
  [material, darkMaterial, accentMaterial].forEach((surface) => {
    surface.flatShading = !enabled;
    surface.needsUpdate = true;
  });
  if (enabled) {
    material.color.setHex(0x929eaa);
    darkMaterial.color.setHex(0x303844);
    accentMaterial.color.setHex(0x8cad60);
    [material, darkMaterial, accentMaterial].forEach((surface) => { surface.metalness = surface === accentMaterial ? 0.46 : 0.72; });
    document.querySelector("#render-mode-badge").textContent = document.querySelector("#wireframe-toggle").checked ? "WIREFRAME" : "PBR MATERIAL";
  } else {
    [material, darkMaterial, accentMaterial].forEach((surface) => { surface.color.setHex(0xd0d2d6); surface.metalness = 0; });
    document.querySelector("#render-mode-badge").textContent = "CLAY MATERIAL";
  }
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
document.querySelector("#fullscreen-button").addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) await document.querySelector(".app-shell").requestFullscreen();
    else await document.exitFullscreen();
  } catch (error) {
    console.error("Unable to toggle fullscreen.", error);
    const toast = document.querySelector("#toast");
    toast.textContent = "Fullscreen is not available in this browser.";
    toast.classList.add("visible");
    window.setTimeout(() => toast.classList.remove("visible"), 2200);
  }
});
