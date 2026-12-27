"""Generate a low-poly 6x6 mm tactile push button -> assets/models/button_4pin.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
4 legs in 2x2 layout spanning 2 * PITCH (X) by 3 * PITCH (Y):
    leg_1a (-0.254, +0.381, 0), leg_1b (-0.254, -0.381, 0)  [pair 1]
    leg_2a (+0.254, +0.381, 0), leg_2b (+0.254, -0.381, 0)  [pair 2]

Run headless:
    blender --background --python blender_scripts/gen_button.py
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

LEG_X = PITCH          # half of 2 * PITCH = 0.254
LEG_Y = 1.5 * PITCH    # half of 3 * PITCH = 0.381
LEG_BOTTOM_Z = -0.32


def _build_body(mat_black, mat_metal) -> None:
    bm = bmesh.new()

    # Black square housing (6 x 6 mm)
    add_box(bm, center=(0.0, 0.0, 0.20), size=(0.62, 0.62, 0.36), mat_idx=0)
    # Brushed metal top retainer plate
    add_box(bm, center=(0.0, 0.0, 0.40), size=(0.60, 0.60, 0.04), mat_idx=1)

    # 4 corner black plastic staking rivets
    for sx in (-0.23, 0.23):
        for sy in (-0.23, 0.23):
            add_cylinder(bm, (sx, sy, 0.42), (sx, sy, 0.445), radius=0.042, segments=6, mat_idx=0)

    # 4 gull-wing metal legs exiting sides and dropping vertically through Z = 0
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            pts = [
                (sx * 0.254, sy * 0.28, 0.14),
                (sx * 0.254, sy * 0.35, 0.12),
                (sx * LEG_X, sy * LEG_Y, 0.05),
                (sx * LEG_X, sy * LEG_Y, 0.0),
                (sx * LEG_X, sy * LEG_Y, LEG_BOTTOM_Z),
            ]
            add_tube_along_path(bm, pts, radius=0.026, segments=6, mat_idx=1, cap_ends=True)

    create_mesh_object(
        "button_body",
        bm,
        materials=(mat_black, mat_metal),
        smooth_angle_deg=None,
        extras={"role": "button_body"},
    )


def _build_cap(mat_cap) -> None:
    bm = bmesh.new()
    # Base collar + cylindrical plunger (separate mesh for vertical press animation)
    add_cylinder(bm, (0.0, 0.0, 0.40), (0.0, 0.0, 0.44), radius=0.195, segments=16, mat_idx=0)
    add_cylinder(bm, (0.0, 0.0, 0.44), (0.0, 0.0, 0.58), radius=0.170, segments=16, mat_idx=0)
    create_mesh_object(
        "button_cap",
        bm,
        materials=mat_cap,
        smooth_angle_deg=35,
        extras={"role": "button_cap", "press_travel_cm": 0.07},
    )


def main() -> None:
    reset_scene()

    mat_black = make_material("btn_housing_black", "#1F2329", roughness=0.58)
    mat_cap = make_material("btn_cap_black", "#111317", roughness=0.45)
    mat_metal = make_material("btn_metal", "#CFD4DA", metallic=0.92, roughness=0.25)

    _build_body(mat_black, mat_metal)
    _build_cap(mat_cap)

    create_empty("leg_1a", (-LEG_X, +LEG_Y, 0.0), display_size=0.06, extras={"pair": 1})
    create_empty("leg_1b", (-LEG_X, -LEG_Y, 0.0), display_size=0.06, extras={"pair": 1})
    create_empty("leg_2a", (+LEG_X, +LEG_Y, 0.0), display_size=0.06, extras={"pair": 2})
    create_empty("leg_2b", (+LEG_X, -LEG_Y, 0.0), display_size=0.06, extras={"pair": 2})

    apply_transforms_and_export("button_4pin.glb")


if __name__ == "__main__":
    main()
