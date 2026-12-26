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

## Cloudflare Pages

Create a Pages project with this directory as its source. Use the root directory (`/`) as the build output directory and leave the build command empty. The site consists of `index.html`, `style.css`, and `app.js`; the CDN import map loads the pinned Three.js release and OrbitControls.

## Browser requirements

A modern browser with WebGL 2 support and internet access is required. If WebGL is unavailable, the viewer shows a fallback message instead of a blank canvas.
