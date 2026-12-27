"""Generate a low-poly DC motor with rotating propeller -> assets/models/dc_motor.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
2 header pins along X:
    leg_1 at (-PITCH, 0, 0)  [red lead]
    leg_2 at (+PITCH, 0, 0)  [black lead]

Separate mesh motor_shaft has its object pivot strictly on the shaft rotation
axis at (0, 0, SHAFT_BASE_Z) so Three.js can spin it smoothly around Y.

Run headless:
    blender --background --python blender_scripts/gen_dc_motor.py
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
    add_cylinder,
    add_extruded_polygon_z,
    add_tube_along_path,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

BODY_BOTTOM_Z = 0.56
BODY_TOP_Z = 2.48
SHAFT_BASE_Z = BODY_TOP_Z + 0.16


def _build_body(mat_yellow, mat_gray, mat_dark, mat_metal, mat_red) -> None:
    bm = bmesh.new()

    # 2 breadboard header pins
    for lx in (-PITCH, +PITCH):
        add_box(bm, center=(lx, 0.0, -0.10), size=(0.064, 0.064, 0.52), mat_idx=3)

    # Small black 2-pin connector block
    add_box(bm, center=(0.0, 0.0, 0.22), size=(2 * PITCH + 0.14, 0.26, 0.34), mat_idx=2)

    # Red & black leads up to motor base
    add_tube_along_path(
        bm,
        [(-PITCH, 0.0, 0.36), (-0.36, 0.0, 0.48), (-0.42, 0.0, BODY_BOTTOM_Z + 0.06)],
        radius=0.05,
        segments=6,
        mat_idx=4,
        cap_ends=True,
    )
    add_tube_along_path(
        bm,
        [(+PITCH, 0.0, 0.36), (+0.36, 0.0, 0.48), (+0.42, 0.0, BODY_BOTTOM_Z + 0.06)],
        radius=0.05,
        segments=6,
        mat_idx=2,
        cap_ends=True,
    )

    # Lower gray end-bell cap
    add_cylinder(
        bm,
        (0.0, 0.0, BODY_BOTTOM_Z),
        (0.0, 0.0, BODY_BOTTOM_Z + 0.30),
        radius=0.84,
        segments=18,
        mat_idx=1,
    )

    # Yellow brushed DC motor cylindrical sleeve
    add_cylinder(
        bm,
        (0.0, 0.0, BODY_BOTTOM_Z + 0.28),
        (0.0, 0.0, BODY_TOP_Z - 0.14),
        radius=0.88,
        segments=18,
        mat_idx=0,
    )

    # Metallic bearing collar on top
    add_cylinder(
        bm,
        (0.0, 0.0, BODY_TOP_Z - 0.16),
        (0.0, 0.0, BODY_TOP_Z + 0.04),
        radius=0.85,
        segments=18,
        mat_idx=1,
    )
    add_cylinder(
        bm,
        (0.0, 0.0, BODY_TOP_Z + 0.02),
        (0.0, 0.0, SHAFT_BASE_Z + 0.02),
        radius=0.30,
        segments=14,
        mat_idx=3,
    )

    create_mesh_object(
        "dc_motor_body",
        bm,
        materials=(mat_yellow, mat_gray, mat_dark, mat_metal, mat_red),
        smooth_angle_deg=42,
        extras={"role": "dc_motor_body", "resistance_ohms": 50},
    )


def _build_shaft_and_prop(mat_metal, mat_blade, mat_hub) -> None:
    bm = bmesh.new()

    # Steel shaft rising from local origin (0, 0, 0)
    add_cylinder(bm, (0.0, 0.0, -0.02), (0.0, 0.0, 0.62), radius=0.11, segments=12, mat_idx=0)

    # Center propeller hub
    add_cylinder(bm, (0.0, 0.0, 0.42), (0.0, 0.0, 0.72), radius=0.28, segments=14, mat_idx=2)

    # 3 high-contrast fan blades spaced 120 deg apart for unmistakable rotation
    for i in range(3):
        ang = math.radians(i * 120.0)
        ca, sa = math.cos(ang), math.sin(ang)
        raw_pts = [
            (0.20, -0.11),
            (1.18, -0.24),
            (1.32, 0.0),
            (1.18, 0.24),
            (0.20, 0.11),
        ]
        rot_pts = [(x * ca - y * sa, x * sa + y * ca) for x, y in raw_pts]
        add_extruded_polygon_z(bm, rot_pts, z0=0.52, z1=0.61, mat_idx=1)

    shaft_obj = create_mesh_object(
        "motor_shaft",
        bm,
        materials=(mat_metal, mat_blade, mat_hub),
        smooth_angle_deg=35,
        extras={"role": "motor_shaft", "rotation_axis": "Y_in_threejs"},
    )
    shaft_obj.location = (0.0, 0.0, SHAFT_BASE_Z)


def main() -> None:
    reset_scene()

    mat_yellow = make_material("motor_yellow", "#EAB308", roughness=0.36)
    mat_gray = make_material("motor_gray", "#64748B", metallic=0.35, roughness=0.42)
    mat_dark = make_material("motor_dark", "#18181B", roughness=0.62)
    mat_metal = make_material("motor_metal", "#CBD5E1", metallic=0.92, roughness=0.22)
    mat_red = make_material("motor_red", "#DC2626", roughness=0.42)
    mat_blade = make_material("motor_blade_blue", "#0EA5E9", roughness=0.30)
    mat_hub = make_material("motor_hub_white", "#F8FAFC", roughness=0.35)

    _build_body(mat_yellow, mat_gray, mat_dark, mat_metal, mat_red)
    _build_shaft_and_prop(mat_metal, mat_blade, mat_hub)

    create_empty("leg_1", (-PITCH, 0.0, 0.0), display_size=0.06, extras={"terminal": "1"})
    create_empty("leg_2", (+PITCH, 0.0, 0.0), display_size=0.06, extras={"terminal": "2"})

    apply_transforms_and_export("dc_motor.glb")


if __name__ == "__main__":
    main()
