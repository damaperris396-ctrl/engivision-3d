#!/usr/bin/env python3
"""
Panda Draft — build script for the Cython/C++ mesh analyzer.

Used by the GitHub Actions pipeline:

    cd scripts
    python setup.py build_ext --inplace

This compiles `fast_mesh_analyzer.pyx` into a native extension module
(`fast_mesh_analyzer.cpython-3xx-x86_64-linux-gnu.so`) with the C++ standard
library, so `scripts/build_catalog.py` can `import fast_mesh_analyzer` and run
the bounding-box / floor-elevation / part-pivot pass at native speed.

If a C++ compiler is unavailable (local dev without g++), the pipeline still
works: `build_catalog.py` transparently falls back to a pure-Python
implementation of the same math.
"""

from __future__ import annotations

import os
import sys

from setuptools import Extension, setup
from Cython.Build import cythonize

# Language standard + aggressive optimisations for the vertex loops.
COMPILE_ARGS = ["-O3", "-std=c++17", "-march=native"]
LINK_ARGS = ["-std=c++17"]

extensions = [
    Extension(
        "fast_mesh_analyzer",
        sources=["fast_mesh_analyzer.pyx"],
        language="c++",
        extra_compile_args=COMPILE_ARGS,
        extra_link_args=LINK_ARGS,
    )
]

setup(
    name="panda-draft-fast-mesh-analyzer",
    version="1.0.0",
    description="Cython/C++ bounding-box, floor-elevation and part-pivot extractor for Panda Draft 3D assets.",
    ext_modules=cythonize(
        extensions,
        compiler_directives={
            "language_level": "3",
            "boundscheck": False,
            "wraparound": False,
            "cdivision": True,
        },
        annotate=False,
        quiet=os.environ.get("CYTHON_QUIET", "0") == "1",
    ),
    zip_safe=False,
)

# Hint for CI logs.
if __name__ == "__main__" and "build_ext" in sys.argv:
    print("[panda-draft] Cython extension built — import as `fast_mesh_analyzer`.")