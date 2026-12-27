"""Generate a low-poly SPDT slide switch -> assets/models/slide_switch.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
3 pins in a row along X with step = 1 * PITCH (0.254 cm):
    leg_1      at (-0.254, 0, 0)
    leg_common at (0.0,    0, 0)
    leg_2      at (+0.254, 0, 0)

Separate mesh switch_slider sits centered at (0, 0, TOP_Z) so Three.js can
slide it along X between position 0 (-0.14) and position 1 (+0.14).

Run headless:
    blender --background --python blender_scripts/gen_slide_switch.py
"""

from __future__ import annotations

import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bmesh

from common import (
    PITCH,
    add_box,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

BODY_BOTTOM_Z = 0.08
BODY_H = 0.36
BODY_TOP_Z = BODY_BOTTOM_Z + BODY_H


def _build_body(mat_metal, mat_base, mat_slot) -> None:
    bm = bmesh.new()

    # 3 metallic in-line legs
    for lx in (-PITCH, 0.0, +PITCH):
        add_box(bm, center=(lx, 0.0, -0.14), size=(0.064, 0.048, 0.44), mat_idx=0)

    # Dark phenolic bottom base
    add_box(bm, center=(0.0, 0.0, BODY_BOTTOM_Z + 0.06), size=(0.98, 0.44, 0.12), mat_idx=1)

    # Brushed metal shell around upper half
    add_box(bm, center=(0.0, 0.0, BODY_BOTTOM_Z + 0.24), size=(0.98, 0.44, 0.24), mat_idx=0)

    # Dark recessed track strip on top face
    add_box(bm, center=(0.0, 0.0, BODY_TOP_Z + 0.005), size=(0.72, 0.22, 0.02), mat_idx=2)

    create_mesh_object(
        "switch_body",
        bm,
        materials=(mat_metal, mat_base, mat_slot),
        smooth_angle_deg=30,
        extras={"role": "slide_switch_body"},
    )


def _build_slider(mat_slider, mat_marker) -> None:
    bm = bmesh.new()

    # Local origin centered at (0, 0, 0) sitting on top of switch housing
    add_box(bm, center=(0.0, 0.0, 0.17), size=(0.24, 0.21, 0.34), mat_idx=0)
    # Grip ridges along X
    for rx in (-0.07, 0.0, +0.07):
        add_box(bm, center=(rx, 0.0, 0.35), size=(0.032, 0.20, 0.03), mat_idx=0)
    # Orange indicator strip on front face
    add_box(bm, center=(0.0, -0.11, 0.21), size=(0.14, 0.02, 0.08), mat_idx=1)

    slider_obj = create_mesh_object(
        "switch_slider",
        bm,
        materials=(mat_slider, mat_marker),
        smooth_angle_deg=25,
        extras={"role": "switch_slider", "slide_axis": "X", "travel": 0.14},
    )
    slider_obj.location = (0.0, 0.0, BODY_TOP_Z)


def main() -> None:
    reset_scene()

    mat_metal = make_material("sw_metal", "#CBD5E1", metallic=0.90, roughness=0.28)
    mat_base = make_material("sw_base", "#334155", roughness=0.58)
    mat_slot = make_material("sw_slot", "#0F172A", roughness=0.72)
    mat_slider = make_material("sw_slider", "#18181B", roughness=0.45)
    mat_marker = make_material("sw_marker", "#F97316", roughness=0.38)

    _build_body(mat_metal, mat_base, mat_slot)
    _build_slider(mat_slider, mat_marker)

    create_empty("leg_1", (-PITCH, 0.0, 0.0), display_size=0.06, extras={"terminal": "1"})
    create_empty("leg_common", (0.0, 0.0, 0.0), display_size=0.06, extras={"terminal": "common"})
    create_empty("leg_2", (+PITCH, 0.0, 0.0), display_size=0.06, extras={"terminal": "2"})

    apply_transforms_and_export("slide_switch.glb")


if __name__ == "__main__":
    main()
