# Engivision 3D

Engivision is a lightweight, responsive engineering model viewer built with Three.js. It runs as a static site: no build step, server-side code, or package installation is required.

## Run locally

Because the app uses JavaScript modules, serve the project directory over HTTP rather than opening `index.html` directly. For example:

```sh
npx serve .
```

Then open the local URL printed by the server. The Three.js modules are loaded from jsDelivr and require an internet connection.

## Viewer controls

- Drag to orbit, scroll to zoom, and shift-drag to pan.
- Use ISO, FRONT, TOP, and SIDE to smoothly change the camera view.
- Select a precision housing, axial turbine, or drive gear in Scene inspector.
- Toggle wireframe, the ground grid, and the PBR material display.
- Adjust studio light intensity, light direction, and viewport background.
- Use Reset View to return to the isometric camera.
- Load `.glb`, `.gltf`, `.obj`, and `.stl` files with the model picker or by dropping them on the viewport. For `.gltf` or `.obj` files that reference sidecar buffers, materials, or textures, select/drop those files together with the model.
- Separate mesh parts with Exploded view, and enable an X/Y/Z clipping plane to inspect a cross-section.
- Turn on Measure and click two visible model points to read their distance and axis deltas. Click a mesh or a part-list entry to highlight it.
- Read live triangle, vertex, and bounding-box dimensions in the viewport HUD.

## Cloudflare Pages

Create a Pages project with this directory as its source. Use the root directory (`/`) as the build output directory and leave the build command empty. The site consists of `index.html`, `style.css`, and `app.js`; the CDN import map loads the pinned Three.js release and OrbitControls.

## Browser requirements

A modern browser with WebGL 2 support and internet access is required. The Three.js loaders are loaded from the pinned jsDelivr release. Uploaded models are processed locally in the browser; external and missing sidecar asset references are not fetched. If WebGL is unavailable, the viewer shows a fallback message instead of a blank canvas.
