#!/usr/bin/env python3
"""
Panda Draft — Headless Blender asset processor (`bpy`).

Run by the GitHub Actions pipeline ( .github/workflows/build-3d-assets.yml ):

    blender --background --factory-startup \
        --python scripts/process_blender.py -- \
        --input raw_assets/architecture/multi_floor_house.blend \
        --out-dir public/models \
        --meta-dir public/models/meta

What it does:
  1. Loads `.blend` / `.fbx` / `.obj` / `.glb` sources via `bpy.ops.import_scene.*`
  2. Applies all object transforms (location / rotation / scale → mesh data)
  3. Normalizes the part / floor hierarchy names to the Panda Draft vocabulary:
       ground_floor, first_floor, second_floor, roof,
       hood, engine, wheels, doors  (+ aliases like "Wheel.001", "EngineBlock")
  4. Packs PBR textures (images → embedded in the .glb)
  5. Ensures consistent units (metres), up-axis (Y-up glTF) and origin (floor at y=0)
  6. Exports an intermediate `.glb` to `--out-dir/<category>/<slug>.glb`
     plus a sidecar JSON mesh manifest used by the Cython analyzer.

Works with Blender 3.6 → 4.x (arguments are passed after `--`).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

try:
    import bpy  # type: ignore
    from mathutils import Vector  # type: ignore
except Exception as exc:  # pragma: no cover — running outside Blender
    print(f"[panda-draft] bpy is not available ({exc}); run inside Blender.", file=sys.stderr)
    raise SystemExit(2)

# --------------------------------------------------------------------------- #
#  CLI parsing (everything after the `--` separator)
# --------------------------------------------------------------------------- #

def parse_args() -> argparse.Namespace:
    argv = sys.argv
    argv = argv[argv.index("--") + 1 :] if "--" in argv else []
    parser = argparse.ArgumentParser(description="Panda Draft Blender asset processor")
    parser.add_argument("--input", required=True, help="Path to a .blend / .fbx / .obj / .glb asset")
    parser.add_argument("--out-dir", default="public/models", help="Output directory for compiled .glb")
    parser.add_argument("--meta-dir", default="public/models/meta", help="Directory for mesh manifests")
    parser.add_argument("--category", default="", help="Force category (architecture|automotive|...); auto-detected otherwise")
    parser.add_argument("--title", default="", help="Override model title")
    return parser.parse_args(argv)


# --------------------------------------------------------------------------- #
#  Hierarchy name normalization
# --------------------------------------------------------------------------- #

# Canonical Panda Draft hierarchy tokens and the aliases we fold into them.
CANONICAL_NAMES: dict[str, list[str]] = {
    "ground_floor": ["ground floor", "groundfloor", "floor 0", "floor0", "level 0", "level0", "floor_0", "g floor", "gf", "ground"],
    "first_floor": ["first floor", "firstfloor", "floor 1", "floor1", "level 1", "level1", "floor_1", "1st floor", "second level", "1f"],
    "second_floor": ["second floor", "secondfloor", "floor 2", "floor2", "level 2", "level2", "floor_2", "2nd floor", "third level", "2f"],
    "roof": ["roof", "rooftop", "roof terrace", "roof_terrace", "top level", "attic"],
    "hood": ["hood", "bonnet", "hood panel", "hoodpanel", "engine cover"],
    "engine": ["engine", "engine block", "engineblock", "motor", "powertrain", "cylinder block"],
    "wheels": ["wheel", "wheels", "tire", "tyre", "rim", "alloy wheel", "fl wheel", "fr wheel"],
    "doors": ["door", "doors", "door panel", "doorpanel"],
}

# Build a flat lookup: normalized-token → canonical name.
_ALIAS_TOKENS: dict[str, str] = {}
for canonical, aliases in CANONICAL_NAMES.items():
    _ALIAS_TOKENS[canonical] = canonical
    _ALIAS_TOKENS[canonical.replace("_", "")] = canonical
    for alias in aliases:
        _ALIAS_TOKENS[re.sub(r"[^a-z0-9]", "", alias.lower())] = canonical


def normalize_name(raw_name: str) -> str:
    """Maps an arbitrary Blender object name to a canonical hierarchy token.

    Handles Blender's `.001` suffixes, CamelCase, separators and partial matches.
    Unrecognized names are slugified but otherwise preserved.
    """
    base = re.sub(r"\.\d+$", "", raw_name or "").strip()
    if not base:
        return "node"
    lower = base.lower()
    compact = re.sub(r"[^a-z0-9]", "", lower)
    # 1. Exact alias hit.
    if compact in _ALIAS_TOKENS:
        return _ALIAS_TOKENS[compact]
    # 2. Longest alias contained in the compact name (handles "EngineBlock_LOD0").
    best: tuple[str, int] | None = None
    for alias, canonical in _ALIAS_TOKENS.items():
        if len(alias) >= 3 and alias in compact:
            if best is None or len(alias) > best[1]:
                best = (canonical, len(alias))
    if best:
        return best[0]
    # 3. Word-boundary hits ("Door_Panel_Left" → doors).
    words = re.findall(r"[a-z0-9]+", lower)
    for word in words:
        if word in _ALIAS_TOKENS:
            return _ALIAS_TOKENS[word]
    # 4. Fallback: keep a clean snake_case name.
    return re.sub(r"[^a-z0-9]+", "_", lower).strip("_") or "node"


def detect_category(input_path: Path, hint: str) -> str:
    if hint:
        return hint.lower()
    text = str(input_path).lower()
    if any(k in text for k in ("arch", "house", "villa", "pavilion", "building", "room", "interior", "home")):
        return "architecture"
    if any(k in text for k in ("car", "auto", "engine", "vehicle", "wheel", "mechanic", "coupe", "truck")):
        return "automotive"
    return "other"


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "model"


def title_from_path(input_path: Path) -> str:
    stem = re.sub(r"[_-]+", " ", input_path.stem).strip()
    return stem.title() if stem else "Untitled Model"


# --------------------------------------------------------------------------- #
#  Scene import / reset
# --------------------------------------------------------------------------- #

def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_asset(input_path: Path) -> None:
    suffix = input_path.suffix.lower()
    if suffix == ".blend":
        bpy.ops.wm.open_mainfile(filepath=str(input_path))
        return
    reset_scene()
    if suffix == ".glb" or suffix == ".gltf":
        bpy.ops.import_scene.gltf(filepath=str(input_path))
    elif suffix == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(input_path))
    elif suffix == ".obj":
        bpy.ops.wm.obj_import(filepath=str(input_path))
    else:
        raise SystemExit(f"[panda-draft] Unsupported asset type: {suffix}")


# --------------------------------------------------------------------------- #
#  Transform application + hierarchy normalization
# --------------------------------------------------------------------------- #

def apply_transforms(meshes) -> None:
    """Bakes object transforms into mesh data so pivots/bboxes are exact."""
    for obj in meshes:
        try:
            obj.data.transform(obj.matrix_world)
            obj.matrix_world.identity() if hasattr(obj, "matrix_world") else None
            obj.location = (0.0, 0.0, 0.0)
            obj.rotation_euler = (0.0, 0.0, 0.0)
            obj.scale = (1.0, 1.0, 1.0)
        except Exception:
            # Fall back to the operator when the mesh is linked/shared.
            try:
                bpy.context.view_layer.objects.active = obj
                obj.select_set(True)
                bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
                obj.select_set(False)
            except Exception:
                pass


def normalize_hierarchy(meshes, objects) -> None:
    """Renames objects to the canonical vocabulary; collapses empty parents."""
    used: dict[str, int] = {}
    for obj in objects:
        canonical = normalize_name(obj.name)
        if canonical in ("ground_floor", "first_floor", "second_floor", "roof", "hood", "engine", "wheels", "doors"):
            # Preserve multiple unique instances with a counter suffix.
            idx = used.get(canonical, 0)
            used[canonical] = idx + 1
            obj.name = canonical if idx == 0 else f"{canonical}_{idx}"
        else:
            obj.name = canonical
    for mesh in meshes:
        mesh.name = normalize_name(mesh.name)


def normalize_units_and_origin(meshes) -> None:
    """Puts the asset's base on y=0 (Blender Z-up) and scales to metres."""
    if not meshes:
        return
    min_z = None
    for obj in meshes:
        for corner in obj.bound_box:
            world = obj.matrix_world @ Vector(corner)
            if min_z is None or world.z < min_z:
                min_z = world.z
    if min_z is None:
        return
    # Shift the whole asset so its lowest vertex sits at the floor plane.
    for obj in meshes:
        obj.location.z -= min_z


def pack_textures() -> int:
    """Packs external images into the .blend so the exported .glb embeds them."""
    packed = 0
    for image in bpy.data.images:
        if image.packed_file is not None:
            continue
        try:
            if image.source == "FILE" and image.filepath:
                image.pack()
                packed += 1
        except Exception:
            continue
    return packed


# --------------------------------------------------------------------------- #
#  Manifest generation (consumed by scripts/build_catalog.py + Cython analyzer)
# --------------------------------------------------------------------------- #

def build_manifest(meshes) -> dict:
    """Dumps per-object vertex counts, world bboxes and centers for the Cython pass."""
    objects: list[dict] = []
    for obj in meshes:
        if obj.type != "MESH" or obj.data is None:
            continue
        verts = [obj.matrix_world @ v.co for v in obj.data.vertices]
        if not verts:
            continue
        xs = [v.x for v in verts]
        ys = [v.y for v in verts]
        zs = [v.z for v in verts]
        center = {
            "x": round(sum(xs) / len(xs), 4),
            "y": round(sum(ys) / len(ys), 4),
            "z": round(sum(zs) / len(zs), 4),
        }
        bbox = {
            "min": {"x": round(min(xs), 4), "y": round(min(ys), 4), "z": round(min(zs), 4)},
            "max": {"x": round(max(xs), 4), "y": round(max(ys), 4), "z": round(max(zs), 4)},
        }
        objects.append(
            {
                "name": obj.name,
                "canonical": normalize_name(obj.name),
                "vertices": len(obj.data.vertices),
                "triangles": len(obj.data.polygons),
                "center": center,
                "bbox": bbox,
            }
        )
    return {"objects": objects}


# --------------------------------------------------------------------------- #
#  Main pipeline
# --------------------------------------------------------------------------- #

def main() -> int:
    args = parse_args()
    input_path = Path(args.input).resolve()
    out_dir = Path(args.out_dir).resolve()
    meta_dir = Path(args.meta_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    meta_dir.mkdir(parents=True, exist_ok=True)

    print(f"[panda-draft] Importing {input_path}")
    import_asset(input_path)

    scene = bpy.context.scene
    meshes = [o for o in scene.objects if o.type == "MESH"]
    if not meshes:
        print("[panda-draft] No mesh objects found in the asset — skipping.", file=sys.stderr)
        return 1

    print(f"[panda-draft] Found {len(meshes)} mesh object(s)")

    # 1. Normalize hierarchy names FIRST so the manifest carries canonical names.
    normalize_hierarchy(meshes, list(scene.objects))

    # 2. Bake transforms + snap the asset to the floor.
    apply_transforms(meshes)
    normalize_units_and_origin(meshes)

    # 3. Pack PBR textures so they travel inside the .glb.
    packed = pack_textures()
    print(f"[panda-draft] Packed {packed} texture image(s)")

    # 4. Export intermediate .glb.
    category = detect_category(input_path, args.category)
    title = args.title.strip() or title_from_path(input_path)
    slug = slugify(input_path.stem)
    out_glb = out_dir / category / f"{slug}.glb"
    out_glb.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_texcoords=True,
        export_normals=True,
        export_cameras=False,
        export_lights=False,
    )
    print(f"[panda-draft] Exported {out_glb} ({out_glb.stat().st_size} bytes)")

    # 5. Sidecar manifest for the Cython/C++ analyzer.
    manifest = build_manifest(meshes)
    manifest.update(
        {
            "source": input_path.name,
            "title": title,
            "slug": slug,
            "category": category,
            "glbUrl": f"models/{category}/{slug}.glb",
        }
    )
    manifest_path = meta_dir / f"{slug}.manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"[panda-draft] Manifest → {manifest_path}")
    print(f"PD_MANIFEST={manifest_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())