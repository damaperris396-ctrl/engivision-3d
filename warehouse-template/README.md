# Panda Draft — 3D Model Warehouse Template (`engivision-models`)

This folder is the ready-to-use layout for your **`engivision-models`** GitHub repository.
Panda Draft's Cloudflare Worker (`/api/models/search`) reads `catalog.json` from that repo,
and the Three.js Game Viewport (`/studio` + `/mechanic`) streams `.glb` binaries through
`/api/models/stream?url=…` (CORS `*`, `model/gltf-binary`, edge-cached 24 h).

## Folder layout

```
engivision-models/
├── catalog.json                      ← copy warehouse-template/catalog.json here
├── README.md                         ← copy warehouse-template/README.md here
└── models/
    ├── architecture/
    │   ├── multi-floor-house.glb     ← CC0 .glb (multi-floor walkthrough)
    │   └── modern-pavilion.glb
    ├── automotive/
    │   ├── sports-car.glb            ← CC0 .glb (interactive car)
    │   └── inline4-engine.glb        ← CC0 .glb (dismantlable engine)
    ├── interior/
    └── product/
```

## `catalog.json` schema

```jsonc
{
  "name": "Panda Draft Model Warehouse",
  "updatedAt": "2026-12-28",
  "models": [
    {
      "id": "multi-floor-house",
      "title": "Multi-Floor Modern House",
      "category": "architecture",          // architecture | automotive | interior | product | other
      "glbUrl": "models/architecture/multi-floor-house.glb",   // relative to repo root, or absolute https URL
      "thumbnailUrl": "thumbnails/multi-floor-house.jpg",       // optional, relative or absolute
      "description": "…",
      "tags": ["house", "multi-floor", "modern", "walkthrough"],
      "floorHeights": [0, 3.1, 6.2],       // ground floor → 1st floor → rooftop (metres)
      "parts": ["Kitchen Island", "Sofa", "Bed", "Stairs"],
      "license": "CC0-1.0",
      "author": "Poly Haven / Kenney (CC0)",
      "sizeBytes": 1240000
    }
  ]
}
```

Short relative paths (`models/...`) are resolved automatically to GitHub raw URLs
(`https://raw.githubusercontent.com/<owner>/<repo>/main/<path>`).

## Wiring it to Panda Draft

1. Push this folder to your GitHub repo, e.g. `damaperris/engivision-models`.
2. Set the repo on the Worker (`wrangler.toml` → `[vars]`) or the API (`.env`):

   ```
   GITHUB_MODELS_REPO = "damaperris/engivision-models"
   GITHUB_MODELS_BRANCH = "main"      # optional, defaults to main
   GITHUB_MODELS_TOKEN = ""           # optional, only for private repos
   ```

3. Deploy the Worker (`npx wrangler deploy`) — `/api/models/search` and `/api/models/stream`
   come from `functions/api/models.ts` (Cloudflare Pages/Workers Functions) and the same
   routes are mirrored in the Express backend (`server/src/routes/models.routes.ts`) for
   local dev.

## Pre-populated CC0 entries

`catalog.json` ships with two working entries so the 3D viewport works immediately without
any setup:

- **Multi-Floor Modern House** (`architecture/multi-floor-house.glb`) — ground floor,
  first floor and rooftop walkthrough with floor heights and interactive fixtures.
- **Apex GT Sports Car + Inline-4 Engine** (`automotive/sports-car.glb`,
  `automotive/inline4-engine.glb`) — click-to-inspect parts, hood toggle, engine
  dismantling and exploded view.

Both entries point at public CC0 `.glb` assets (GitHub raw / Khronos glTF sample models)
so they load out of the box; swap the URLs for your own files at any time from the
**Admin Panel → 3D Warehouse** tab.

## Admin Panel management

Sign in as the Super Admin (`damaperris396@gmail.com`) → **Admin Panel → 3D Warehouse** to
add, edit or delete `.glb` model entries (title, category, GitHub/CDN `.glb` URL, floor
heights, interactive part names) without touching `catalog.json` by hand.