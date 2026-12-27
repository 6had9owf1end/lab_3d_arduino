"""Generate a low-poly SG90 micro servo -> assets/models/servo_sg90.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
3 pins in a row along X with step = 1 * PITCH (0.254 cm):
    leg_gnd at (-0.254, 0, 0)  [brown wire]
    leg_vcc at (0.0,    0, 0)  [red wire]
    leg_sig at (+0.254, 0, 0)  [orange wire]

Separate mesh servo_horn has its object pivot strictly on the output shaft
rotation axis so Three.js can rotate it smoothly around Y (0..180 deg).

Run headless:
    blender --background --python blender_scripts/gen_servo.py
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
    add_extruded_polygon_z,
    add_tube_along_path,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

SHAFT_X = -0.55
SHAFT_Y = 0.0
BODY_BOTTOM_Z = 0.56
BODY_TOP_Z = 2.81
BODY_H = BODY_TOP_Z - BODY_BOTTOM_Z
BODY_W = 2.25
BODY_D = 1.18
SHAFT_TOP_Z = 3.22


def _build_body(mat_blue, mat_white, mat_black, mat_metal, mat_brown, mat_red, mat_orange) -> None:
    bm = bmesh.new()

    # 3 metallic header pins entering breadboard
    for lx in (-PITCH, 0.0, +PITCH):
        add_box(bm, center=(lx, 0.0, -0.10), size=(0.064, 0.064, 0.52), mat_idx=3)

    # Black 3-pin Dupont connector block above Z = 0
    add_box(bm, center=(0.0, 0.0, 0.22), size=(3 * PITCH + 0.06, 0.26, 0.36), mat_idx=2)

    # 3 colored wire leads (GND brown, VCC red, SIG orange) rising into servo case
    leads = (
        (-PITCH, 4),
        (0.0, 5),
        (+PITCH, 6),
    )
    for lx, mat_idx in leads:
        pts = [
            (lx, 0.0, 0.38),
            (lx, 0.0, 0.50),
            (lx * 0.9, 0.0, 0.62),
        ]
        add_tube_along_path(bm, pts, radius=0.045, segments=6, mat_idx=mat_idx, cap_ends=True)

    # Main translucent-look solid blue SG90 case
    add_box(
        bm,
        center=(0.0, 0.0, BODY_BOTTOM_Z + BODY_H * 0.5),
        size=(BODY_W, BODY_D, BODY_H),
        mat_idx=0,
    )

    # Side mounting ears (flanges) near upper third of case
    ear_z = BODY_BOTTOM_Z + 1.66
    add_box(bm, center=(-(BODY_W * 0.5 + 0.24), 0.0, ear_z), size=(0.48, BODY_D, 0.22), mat_idx=0)
    add_box(bm, center=(+(BODY_W * 0.5 + 0.24), 0.0, ear_z), size=(0.48, BODY_D, 0.22), mat_idx=0)

    # Upper gearbox cylindrical bosses
    add_cylinder(
        bm,
        (SHAFT_X, SHAFT_Y, BODY_TOP_Z - 0.02),
        (SHAFT_X, SHAFT_Y, BODY_TOP_Z + 0.28),
        radius=0.56,
        segments=16,
        mat_idx=0,
    )
    add_cylinder(
        bm,
        (SHAFT_X + 0.42, SHAFT_Y, BODY_TOP_Z - 0.02),
        (SHAFT_X + 0.42, SHAFT_Y, BODY_TOP_Z + 0.16),
        radius=0.25,
        segments=12,
        mat_idx=0,
    )

    # White output shaft spline cylinder
    add_cylinder(
        bm,
        (SHAFT_X, SHAFT_Y, BODY_TOP_Z + 0.24),
        (SHAFT_X, SHAFT_Y, SHAFT_TOP_Z + 0.02),
        radius=0.21,
        segments=14,
        mat_idx=1,
    )

    create_mesh_object(
        "servo_body",
        bm,
        materials=(mat_blue, mat_white, mat_black, mat_metal, mat_brown, mat_red, mat_orange),
        smooth_angle_deg=38,
        extras={"role": "servo_body", "model": "SG90"},
    )


def _build_horn(mat_white, mat_metal) -> None:
    bm = bmesh.new()

    # Local origin strictly at shaft rotation center (0, 0, 0)
    add_cylinder(bm, (0.0, 0.0, -0.02), (0.0, 0.0, 0.20), radius=0.30, segments=14, mat_idx=0)

    # Tapered single-arm horn extending along +X from center hub
    arm_pts = [
        (0.0, -0.22),
        (1.42, -0.10),
        (1.52, 0.0),
        (1.42, 0.10),
        (0.0, 0.22),
    ]
    add_extruded_polygon_z(bm, arm_pts, z0=0.08, z1=0.20, mat_idx=0)

    # Rounded tip boss
    add_cylinder(bm, (1.42, 0.0, 0.08), (1.42, 0.0, 0.20), radius=0.11, segments=10, mat_idx=0)

    # Center metal retaining screw
    add_cylinder(bm, (0.0, 0.0, 0.20), (0.0, 0.0, 0.24), radius=0.12, segments=10, mat_idx=1)

    horn_obj = create_mesh_object(
        "servo_horn",
        bm,
        materials=(mat_white, mat_metal),
        smooth_angle_deg=35,
        extras={
            "role": "servo_horn",
            "rotation_axis": "Y_in_threejs",
            "min_angle_deg": 0,
            "max_angle_deg": 180,
        },
    )
    horn_obj.location = (SHAFT_X, SHAFT_Y, SHAFT_TOP_Z)


def main() -> None:
    reset_scene()

    mat_blue = make_material("servo_body_blue", "#1D4ED8", roughness=0.38)
    mat_white = make_material("servo_horn_white", "#F8FAFC", roughness=0.36)
    mat_black = make_material("servo_header_black", "#18181B", roughness=0.60)
    mat_metal = make_material("servo_metal", "#CFD4DA", metallic=0.92, roughness=0.24)
    mat_brown = make_material("servo_wire_gnd", "#78350F", roughness=0.55)
    mat_red = make_material("servo_wire_vcc", "#DC2626", roughness=0.50)
    mat_orange = make_material("servo_wire_sig", "#F97316", roughness=0.50)

    _build_body(mat_blue, mat_white, mat_black, mat_metal, mat_brown, mat_red, mat_orange)
    _build_horn(mat_white, mat_metal)

    create_empty("leg_gnd", (-PITCH, 0.0, 0.0), display_size=0.06, extras={"wire": "brown"})
    create_empty("leg_vcc", (0.0, 0.0, 0.0), display_size=0.06, extras={"wire": "red"})
    create_empty("leg_sig", (+PITCH, 0.0, 0.0), display_size=0.06, extras={"wire": "orange"})

    apply_transforms_and_export("servo_sg90.glb")


if __name__ == "__main__":
    main()
