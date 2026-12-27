"""Generate a low-poly 9V battery ("Krona") -> assets/models/battery_9v.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
2 header pins along X with step = 2 * PITCH:
    leg_pos at (-PITCH, 0, 0)  [red lead]
    leg_neg at (+PITCH, 0, 0)  [black lead]

Run headless:
    blender --background --python blender_scripts/gen_battery_9v.py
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
    add_cylinder,
    add_tube_along_path,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

BODY_BOTTOM_Z = 0.62
BODY_H = 4.20
BODY_W = 2.50
BODY_D = 1.60


def _build_battery(mat_black, mat_gold, mat_metal, mat_red, mat_cap) -> None:
    bm = bmesh.new()

    # 2 breadboard header pins
    for lx in (-PITCH, +PITCH):
        add_box(bm, center=(lx, 0.0, -0.10), size=(0.064, 0.064, 0.52), mat_idx=2)

    # Small black 2-pin connector housing
    add_box(bm, center=(0.0, 0.0, 0.22), size=(2 * PITCH + 0.16, 0.28, 0.34), mat_idx=4)

    # Red (+) and black (-) insulated leads rising from header into battery bottom/snap side
    add_tube_along_path(
        bm,
        [(-PITCH, 0.0, 0.36), (-0.42, 0.0, 0.50), (-0.52, 0.0, BODY_BOTTOM_Z + 0.04)],
        radius=0.055,
        segments=6,
        mat_idx=3,
        cap_ends=True,
    )
    add_tube_along_path(
        bm,
        [(+PITCH, 0.0, 0.36), (+0.42, 0.0, 0.50), (+0.52, 0.0, BODY_BOTTOM_Z + 0.04)],
        radius=0.055,
        segments=6,
        mat_idx=0,
        cap_ends=True,
    )

    # Main 9V battery body: black lower section + classic gold upper collar
    lower_h = BODY_H * 0.66
    upper_h = BODY_H - lower_h
    add_box(
        bm,
        center=(0.0, 0.0, BODY_BOTTOM_Z + lower_h * 0.5),
        size=(BODY_W, BODY_D, lower_h),
        mat_idx=0,
    )
    add_box(
        bm,
        center=(0.0, 0.0, BODY_BOTTOM_Z + lower_h + upper_h * 0.5),
        size=(BODY_W + 0.01, BODY_D + 0.01, upper_h),
        mat_idx=1,
    )

    # Top metallic plate rim
    top_z = BODY_BOTTOM_Z + BODY_H
    add_box(bm, center=(0.0, 0.0, top_z + 0.05), size=(BODY_W - 0.12, BODY_D - 0.12, 0.10), mat_idx=2)

    # Positive male snap button (-X side)
    add_cylinder(bm, (-0.62, 0.0, top_z + 0.08), (-0.62, 0.0, top_z + 0.36), radius=0.22, segments=12, mat_idx=2)
    # Red '+' marker bar near positive terminal
    add_box(bm, center=(-0.62, -BODY_D * 0.5 - 0.015, top_z - 0.45), size=(0.48, 0.03, 0.12), mat_idx=3)
    add_box(bm, center=(-0.62, -BODY_D * 0.5 - 0.015, top_z - 0.45), size=(0.12, 0.03, 0.48), mat_idx=3)

    # Negative female octagonal/hex snap terminal (+X side)
    add_cylinder(bm, (+0.62, 0.0, top_z + 0.08), (+0.62, 0.0, top_z + 0.34), radius=0.33, segments=6, mat_idx=2)
    # White/silver '-' marker bar
    add_box(bm, center=(+0.62, -BODY_D * 0.5 - 0.015, top_z - 0.45), size=(0.48, 0.03, 0.12), mat_idx=2)

    create_mesh_object(
        "battery_9v_body",
        bm,
        materials=(mat_black, mat_gold, mat_metal, mat_red, mat_cap),
        smooth_angle_deg=32,
        extras={"role": "battery_9v", "voltage": 9.0},
    )


def main() -> None:
    reset_scene()

    mat_black = make_material("bat9v_black", "#18181B", roughness=0.45)
    mat_gold = make_material("bat9v_gold", "#D97706", metallic=0.55, roughness=0.30)
    mat_metal = make_material("bat9v_metal", "#CBD5E1", metallic=0.92, roughness=0.24)
    mat_red = make_material("bat9v_red", "#DC2626", roughness=0.42)
    mat_cap = make_material("bat9v_header", "#1F2937", roughness=0.62)

    _build_battery(mat_black, mat_gold, mat_metal, mat_red, mat_cap)

    create_empty("leg_pos", (-PITCH, 0.0, 0.0), display_size=0.06, extras={"polarity": "+"})
    create_empty("leg_neg", (+PITCH, 0.0, 0.0), display_size=0.06, extras={"polarity": "-"})

    apply_transforms_and_export("battery_9v.glb")


if __name__ == "__main__":
    main()
