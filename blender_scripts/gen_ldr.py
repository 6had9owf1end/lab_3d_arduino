"""Generate a low-poly photoresistor (LDR) -> assets/models/ldr.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
2 legs spaced by 2 * PITCH = 0.508 cm:
    leg_1 at (-0.254, 0, 0)
    leg_2 at (+0.254, 0, 0)

Run headless:
    blender --background --python blender_scripts/gen_ldr.py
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
    add_cylinder,
    add_quad,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

LEG_HALF_SPAN = PITCH  # half of 2 * PITCH = 0.254
DISC_R = 0.26
DISC_Z0 = 0.60
DISC_Z1 = 0.80


def _build_body(mat_ceramic, mat_amber, mat_trace, mat_metal) -> None:
    bm = bmesh.new()

    # Ceramic body disc
    add_cylinder(bm, (0.0, 0.0, DISC_Z0), (0.0, 0.0, DISC_Z1), radius=DISC_R, segments=20, mat_idx=0)
    # Warm photosensitive amber top face
    add_cylinder(bm, (0.0, 0.0, DISC_Z1), (0.0, 0.0, DISC_Z1 + 0.004), radius=DISC_R - 0.025, segments=20, mat_idx=1)

    # Characteristic serpentine zigzag track on top face
    tz = DISC_Z1 + 0.007
    bar_ys = (-0.12, -0.06, 0.0, 0.06, 0.12)
    bar_half_len = 0.145
    hw = 0.013

    for y in bar_ys:
        add_quad(
            bm,
            (-bar_half_len, y - hw, tz),
            (+bar_half_len, y - hw, tz),
            (+bar_half_len, y + hw, tz),
            (-bar_half_len, y + hw, tz),
            mat_idx=2,
        )

    # Alternating vertical connecting end turns
    for i in range(len(bar_ys) - 1):
        y0 = bar_ys[i]
        y1 = bar_ys[i + 1]
        x = +bar_half_len - hw if i % 2 == 0 else -bar_half_len + hw
        add_quad(
            bm,
            (x - hw, y0 - hw, tz),
            (x + hw, y0 - hw, tz),
            (x + hw, y1 + hw, tz),
            (x - hw, y1 + hw, tz),
            mat_idx=2,
        )

    # Two small metallic end contact tabs on +/-X edges of top surface
    for sx in (-1.0, 1.0):
        add_cylinder(
            bm,
            (sx * 0.18, 0.0, DISC_Z1 + 0.004),
            (sx * 0.18, 0.0, DISC_Z1 + 0.009),
            radius=0.032,
            segments=8,
            mat_idx=3,
        )

    create_mesh_object(
        "ldr_body",
        bm,
        materials=(mat_ceramic, mat_amber, mat_trace, mat_metal),
        smooth_angle_deg=35,
        extras={"role": "ldr_body"},
    )


def _build_legs(mat_metal) -> None:
    bm = bmesh.new()
    for sx in (-1.0, 1.0):
        add_cylinder(bm, (sx * LEG_HALF_SPAN, 0.0, -0.38), (sx * LEG_HALF_SPAN, 0.0, DISC_Z0 + 0.02), radius=0.025, segments=8, mat_idx=0)
    create_mesh_object(
        "ldr_legs",
        bm,
        materials=mat_metal,
        smooth_angle_deg=45,
        extras={"role": "ldr_legs"},
    )


def main() -> None:
    reset_scene()

    mat_ceramic = make_material("ldr_ceramic", "#F1EFEA", roughness=0.48)
    mat_amber = make_material("ldr_face_amber", "#D97706", roughness=0.38)
    mat_trace = make_material("ldr_trace_red", "#7F1D1D", roughness=0.42)
    mat_metal = make_material("ldr_metal", "#CFD4DA", metallic=0.92, roughness=0.25)

    _build_body(mat_ceramic, mat_amber, mat_trace, mat_metal)
    _build_legs(mat_metal)

    create_empty("leg_1", (-LEG_HALF_SPAN, 0.0, 0.0), display_size=0.06, extras={"terminal": 1})
    create_empty("leg_2", (+LEG_HALF_SPAN, 0.0, 0.0), display_size=0.06, extras={"terminal": 2})

    apply_transforms_and_export("ldr.glb")


if __name__ == "__main__":
    main()
