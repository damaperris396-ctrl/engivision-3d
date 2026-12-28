# Raw 3D Assets — Panda Draft Heavy Compute Pipeline

Drop your source **`.blend`**, **`.fbx`**, **`.obj`** or **`.glb`** files here:

```
raw_assets/
├── architecture/
│   ├── multi_floor_house.blend
│   └── glass_pavilion.fbx
└── automotive/
    ├── apex_gt_coupe.blend
    └── v8_engine.blend
```

A push that touches any file in this folder automatically triggers
`.github/workflows/build-3d-assets.yml`, which:

1. Installs headless **Blender**, **Python 3**, **Cython**, **g++** and **`gltfpack`**.
2. Runs **`scripts/process_blender.py`** to normalise hierarchy names
   (`ground_floor`, `first_floor`, `second_floor`, `roof`, `hood`, `engine`, `wheels`, `doors`),
   apply transforms, pack PBR textures and export an intermediate `.glb`.
3. Compiles and runs **`scripts/fast_mesh_analyzer.pyx`** (Cython/C++) to compute
   exact floor `Y` elevations and part `(X, Y, Z)` pivot centers, writing them
   into `catalog.json`.
4. Runs **`gltfpack -cc`** to compress each `.glb` by 80–90% into `public/models/`.
5. Auto-commits the compressed `.glb` files + updated `catalog.json`.

## Hierarchy naming contract

The Blender preprocessor recognises these canonical tokens (case/spacing/suffix
insensitive — `Floor.001`, `EngineBlock_LOD0`, `Wheel Front` all normalise):

| Canonical token | Recognised aliases |
| --- | --- |
| `ground_floor` | ground floor, floor 0, GF, ground |
| `first_floor` | first floor, floor 1, 1st floor, level 1 |
| `second_floor` | second floor, floor 2, 2nd floor, level 2 |
| `roof` | roof, rooftop, roof terrace, attic |
| `hood` | hood, bonnet, hood panel, engine cover |
| `engine` | engine, engine block, motor, powertrain |
| `wheels` | wheel(s), tire, rim, alloy wheel |
| `doors` | door, doors, door panel |

Name your objects with these words and the Floor Switcher / hinge-pivot
coordinates land in `catalog.json` automatically — no manual editing needed.

> **No raw assets yet?** Both viewports ship with a built-in procedural
> fallback scene (a multi-floor modern house in `studio.tsx` and a modular V8
> engine in `mechanic.tsx`), so Panda Draft works immediately before any
> `.blend` file is uploaded.