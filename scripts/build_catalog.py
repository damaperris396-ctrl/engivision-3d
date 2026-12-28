#!/usr/bin/env python3
"""
Panda Draft — catalog.json generator.

Runs after `scripts/process_blender.py` has produced intermediate `.glb` files
and per-asset manifests (`public/models/meta/*.manifest.json`).

Pipeline:
  1. Loads each manifest.
  2. Feeds it through the Cython/C++ analyzer (`fast_mesh_analyzer`) to compute
     exact floor `Y` elevations and part `(X, Y, Z)` pivots.
  3. Writes / updates `public/models/catalog.json` (and mirrors it to
     `warehouse-template/catalog.json` + the repo root if desired).

The Cython module is optional: if it isn't compiled (local dev without g++),
a pure-Python fallback computes the same values — CI always uses the native
extension.

Usage:
    python scripts/build_catalog.py \
        --models-dir public/models \
        --meta-dir public/models/meta \
        --catalog public/models/catalog.json
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

# --------------------------------------------------------------------------- #
#  Cython analyzer loading + pure-Python fallback                             #
# --------------------------------------------------------------------------- #

def load_analyzer():
    try:
        # The compiled extension lives next to this script (setup.py --inplace).
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import fast_mesh_analyzer  # type: ignore

        print("[panda-draft] Using native Cython/C++ analyzer (fast_mesh_analyzer)")
        return fast_mesh_analyzer
    except Exception as exc:  # pragma: no cover
        print(f"[panda-draft] Cython analyzer unavailable ({exc}) — using pure-Python fallback")
        return _PurePythonAnalyzer()


class _PurePythonAnalyzer:
    """Identical API to fast_mesh_analyzer, used when the .so isn't built."""

    @staticmethod
    def analyze_vertices(points):
        if not points:
            return {"bbox": {"min": [0, 0, 0], "max": [0, 0, 0], "extent": [0, 0, 0]}, "center": {"x": 0, "y": 0, "z": 0}, "vertex_count": 0}
        xs = [p[0] for p in points]
        ys = [p[1] for p in points]
        zs = [p[2] for p in points]
        n = len(points)
        return {
            "bbox": {
                "min": [min(xs), min(ys), min(zs)],
                "max": [max(xs), max(ys), max(zs)],
                "extent": [max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)],
            },
            "center": {"x": sum(xs) / n, "y": sum(ys) / n, "z": sum(zs) / n},
            "vertex_count": n,
        }

    @staticmethod
    def compute_floor_heights(points, band_tolerance=0.35):
        if not points:
            return [0.0]
        ys = sorted(p[1] for p in points)
        span = ys[-1] - ys[0]
        if span <= 0.001:
            return [0.0]
        bin_size = 0.25
        bins: dict[int, int] = {}
        for y in ys:
            key = int(round(y / bin_size))
            bins[key] = bins.get(key, 0) + 1
        threshold = max(2, len(ys) // 400)
        candidates = sorted((k * bin_size, c) for k, c in bins.items() if c >= threshold)
        floors: list[float] = []
        for y, _ in candidates:
            if not floors or y - floors[-1] > band_tolerance:
                floors.append(y)
        if floors:
            base = floors[0]
            floors = [round(y - base, 3) for y in floors]
        return floors[:6] or [0.0]

    @staticmethod
    def compute_part_pivots(meshes):
        pivots = {}
        for entry in meshes:
            name = entry.get("canonical") or entry.get("name") or "node"
            center = entry.get("center") or {}
            pivots[name] = {
                "x": round(float(center.get("x", 0.0)), 4),
                "y": round(float(center.get("y", 0.0)), 4),
                "z": round(float(center.get("z", 0.0)), 4),
                "bbox": entry.get("bbox") or {},
            }
        return pivots

    def analyze_asset_manifest(self, manifest):
        objects = manifest.get("objects") or []
        pts = []
        for obj in objects:
            bbox = obj.get("bbox") or {}
            mn = bbox.get("min") or {}
            mx = bbox.get("max") or {}
            for x in (mn.get("x", 0.0), mx.get("x", 0.0)):
                for y in (mn.get("y", 0.0), mx.get("y", 0.0)):
                    for z in (mn.get("z", 0.0), mx.get("z", 0.0)):
                        pts.append((x, y, z))
        parts: list[str] = []
        for obj in objects:
            canonical = obj.get("canonical") or obj.get("name")
            if canonical and canonical not in parts:
                parts.append(canonical)
        return {
            "floorHeights": self.compute_floor_heights(pts, 0.35),
            "pivots": self.compute_part_pivots(objects),
            "parts": parts,
            "stats": {
                "vertices": sum(int(o.get("vertices", 0)) for o in objects),
                "triangles": sum(int(o.get("triangles", 0)) for o in objects),
                "bounds": self.analyze_vertices(pts),
            },
        }


# --------------------------------------------------------------------------- #
#  Catalog assembly                                                           #
# --------------------------------------------------------------------------- #

def titleize(slug: str) -> str:
    return " ".join(w.capitalize() for w in slug.replace("_", "-").split("-") if w)


def build_catalog(models_dir: Path, meta_dir: Path, catalog_path: Path, mirror_path: Path | None) -> dict:
    analyzer = load_analyzer()

    # Load existing catalog so manual entries are preserved.
    existing: dict = {}
    for candidate in (catalog_path, mirror_path):
        if candidate and candidate.exists():
            try:
                existing = json.loads(candidate.read_text(encoding="utf-8"))
                break
            except Exception:
                existing = {}
    existing_models: dict[str, dict] = {}
    for model in existing.get("models", []):
        if isinstance(model, dict) and model.get("id"):
            existing_models[model["id"]] = model

    generated: list[dict] = []
    manifest_files = sorted(meta_dir.glob("*.manifest.json")) if meta_dir.exists() else []

    for manifest_file in manifest_files:
        try:
            manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
        except Exception as exc:
            print(f"[panda-draft] Skipping unreadable manifest {manifest_file}: {exc}")
            continue

        analysis = analyzer.analyze_asset_manifest(manifest)
        slug = manifest.get("slug") or manifest_file.stem.replace(".manifest", "")
        category = manifest.get("category") or "other"
        glb_rel = manifest.get("glbUrl") or f"models/{category}/{slug}.glb"
        glb_path = (models_dir.parent / glb_rel) if glb_rel.startswith("public/") else (models_dir.parent.parent / glb_rel)
        # Resolve size regardless of where models_dir points.
        for probe in (
            models_dir / category / f"{slug}.glb",
            models_dir.parent / category / f"{slug}.glb",
            Path(glb_rel),
        ):
            if probe.exists():
                glb_path = probe
                break

        floors = analysis["floorHeights"]
        pivots = analysis["pivots"]
        parts = analysis["parts"]
        stats = analysis["stats"]

        entry = {
            "id": slug,
            "title": manifest.get("title") or titleize(slug),
            "category": category,
            "glbUrl": glb_rel if glb_rel.startswith("models/") else f"models/{category}/{slug}.glb",
            "thumbnailUrl": None,
            "description": manifest.get("description") or f"Compiled from {manifest.get('source', slug)} via Blender + Cython analyzer.",
            "tags": sorted({category, *[p.replace("_", " ") for p in parts[:6]]}),
            "floorHeights": floors if category == "architecture" else [],
            "parts": parts,
            "pivots": pivots,
            "license": manifest.get("license") or "CC0-1.0",
            "author": manifest.get("author") or "Panda Draft pipeline",
            "sizeBytes": glb_path.stat().st_size if glb_path.exists() else manifest.get("sizeBytes"),
            "source": "warehouse",
            "updatedAt": time.strftime("%Y-%m-%d"),
        }
        # Preserve any admin-curated overrides (title/description/tags).
        if slug in existing_models:
            for field in ("title", "description", "tags", "author", "license", "thumbnailUrl"):
                if existing_models[slug].get(field):
                    entry[field] = existing_models[slug][field]
        generated.append(entry)

    # Merge: generated entries first (fresh analysis), then untouched manual ones.
    seen = {m["id"] for m in generated}
    preserved = [m for mid, m in existing_models.items() if mid not in seen]

    payload = {
        "name": "Panda Draft Model Warehouse",
        "version": int(existing.get("version", 1)) + 1,
        "updatedAt": time.strftime("%Y-%m-%d"),
        "generator": "blender + Cython/C++ + gltfpack",
        "models": [*generated, *preserved],
    }

    catalog_path.parent.mkdir(parents=True, exist_ok=True)
    catalog_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"[panda-draft] Wrote {catalog_path} ({len(payload['models'])} model(s), {len(generated)} freshly analysed)")

    if mirror_path and mirror_path.resolve() != catalog_path.resolve():
        mirror_path.parent.mkdir(parents=True, exist_ok=True)
        mirror_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        print(f"[panda-draft] Mirrored → {mirror_path}")

    return payload


def main() -> int:
    parser = argparse.ArgumentParser(description="Panda Draft catalog.json builder")
    parser.add_argument("--models-dir", default="public/models")
    parser.add_argument("--meta-dir", default="public/models/meta")
    parser.add_argument("--catalog", default="public/models/catalog.json")
    parser.add_argument("--mirror", default="warehouse-template/catalog.json")
    args = parser.parse_args()

    payload = build_catalog(
        Path(args.models_dir).resolve(),
        Path(args.meta_dir).resolve(),
        Path(args.catalog).resolve(),
        Path(args.mirror).resolve() if args.mirror else None,
    )
    print(f"CATALOG_MODELS={len(payload['models'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())