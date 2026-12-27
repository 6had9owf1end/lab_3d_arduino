"""Generate a low-poly VS1838B IR receiver -> assets/models/ir_receiver.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
3 legs in a row along X with step = 1 * PITCH (0.254 cm):
    leg_out at (-0.254, 0, 0)
    leg_gnd at (0.0,    0, 0)
    leg_vcc at (+0.254, 0, 0)

Run headless:
    blender --background --python blender_scripts/gen_ir_receiver.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bmesh

from common import (
    PITCH,
    add_box,
    add_revolved_profile,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

BODY_W = 0.64
BODY_D = 0.54
BODY_H = 0.72
BODY_BOTTOM_Z = 0.44
BODY_CENTER_Z = BODY_BOTTOM_Z + BODY_H * 0.5
DOME_R = 0.25


def _build_receiver(mat_black, mat_dome, mat_metal) -> None:
    bm = bmesh.new()

    # 3 metallic in-line legs
    for lx in (-PITCH, 0.0, +PITCH):
        add_box(bm, center=(lx, 0.0, 0.04), size=(0.056, 0.040, 0.84), mat_idx=2)

    # Black molded body
    add_box(bm, center=(0.0, 0.0, BODY_CENTER_Z), size=(BODY_W, BODY_D, BODY_H), mat_idx=0)

    # Front hemispherical IR eye dome protruding along -Y
    profile = [(0.0, DOME_R)]
    steps = 6
    for step in range(1, steps):
        theta = (0.5 * math.pi * step) / steps
        profile.append((-DOME_R * math.sin(theta), DOME_R * math.cos(theta)))
    profile.append((-DOME_R, 0.0))

    add_revolved_profile(
        bm,
        profile,
        segments=16,
        axis="Y",
        offset=(0.0, -BODY_D * 0.5 + 0.01, BODY_CENTER_Z + 0.02),
        mat_indices=[1] * (len(profile) - 1),
        cap_start=False,
        cap_end=False,
    )

    # Metallic EMI shield frame wrapping sides, top, back, and front border bars
    cage_t = 0.032
    add_box(bm, center=(0.0, 0.02, BODY_BOTTOM_Z + BODY_H + cage_t * 0.5), size=(BODY_W + 0.05, BODY_D + 0.03, cage_t), mat_idx=2)
    add_box(bm, center=(-(BODY_W * 0.5 + cage_t * 0.5), 0.02, BODY_CENTER_Z), size=(cage_t, BODY_D + 0.03, BODY_H + 0.02), mat_idx=2)
    add_box(bm, center=(+(BODY_W * 0.5 + cage_t * 0.5), 0.02, BODY_CENTER_Z), size=(cage_t, BODY_D + 0.03, BODY_H + 0.02), mat_idx=2)
    add_box(bm, center=(0.0, BODY_D * 0.5 + cage_t * 0.5, BODY_CENTER_Z), size=(BODY_W + 0.05, cage_t, BODY_H + 0.02), mat_idx=2)
    # Front horizontal shield crossbars above & below dome
    add_box(bm, center=(0.0, -BODY_D * 0.5 - 0.012, BODY_BOTTOM_Z + BODY_H - 0.06), size=(BODY_W + 0.05, 0.026, 0.10), mat_idx=2)
    add_box(bm, center=(0.0, -BODY_D * 0.5 - 0.012, BODY_BOTTOM_Z + 0.06), size=(BODY_W + 0.05, 0.026, 0.10), mat_idx=2)
    # Front vertical side clips
    add_box(bm, center=(-(BODY_W * 0.5 - 0.03), -BODY_D * 0.5 - 0.012, BODY_CENTER_Z), size=(0.08, 0.026, BODY_H), mat_idx=2)
    add_box(bm, center=(+(BODY_W * 0.5 - 0.03), -BODY_D * 0.5 - 0.012, BODY_CENTER_Z), size=(0.08, 0.026, BODY_H), mat_idx=2)

    create_mesh_object(
        "ir_receiver_body",
        bm,
        materials=(mat_black, mat_dome, mat_metal),
        smooth_angle_deg=38,
        extras={"role": "ir_receiver_body", "model": "VS1838B"},
    )


def main() -> None:
    reset_scene()

    mat_black = make_material("ir_rx_black", "#18181B", roughness=0.45)
    mat_dome = make_material("ir_rx_dome", "#09090B", roughness=0.16)
    mat_metal = make_material("ir_rx_metal", "#CFD4DA", metallic=0.92, roughness=0.22)

    _build_receiver(mat_black, mat_dome, mat_metal)

    create_empty("leg_out", (-PITCH, 0.0, 0.0), display_size=0.06, extras={"terminal": "out"})
    create_empty("leg_gnd", (0.0, 0.0, 0.0), display_size=0.06, extras={"terminal": "gnd"})
    create_empty("leg_vcc", (+PITCH, 0.0, 0.0), display_size=0.06, extras={"terminal": "vcc"})

    apply_transforms_and_export("ir_receiver.glb")


if __name__ == "__main__":
    main()
