"""Generate a low-poly 10 kOhm potentiometer -> assets/models/potentiometer.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
3 legs in a row along X with step = 1 * PITCH (0.254 cm):
    leg_left  at (-0.254, 0, 0)
    leg_wiper at (0.0,    0, 0)
    leg_right at (+0.254, 0, 0)

Separate mesh pot_knob has its object pivot strictly on the rotation axis
at (0, 0, 0.56) so Three.js can rotate it directly around Y.

Run headless:
    blender --background --python blender_scripts/gen_potentiometer.py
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
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

KNOB_PIVOT_Z = 0.56


def _build_body(mat_blue, mat_collar, mat_metal) -> None:
    bm = bmesh.new()

    # Main square blue body
    add_box(bm, center=(0.0, 0.0, 0.29), size=(0.95, 0.95, 0.50), mat_idx=0)
    # Light-gray retaining collar
    add_cylinder(bm, (0.0, 0.0, 0.54), (0.0, 0.0, 0.58), radius=0.34, segments=16, mat_idx=1)

    # 3 metallic in-line legs
    for lx in (-PITCH, 0.0, +PITCH):
        add_box(bm, center=(lx, 0.0, -0.14), size=(0.064, 0.048, 0.44), mat_idx=2)

    create_mesh_object(
        "pot_body",
        bm,
        materials=(mat_blue, mat_collar, mat_metal),
        smooth_angle_deg=38,
        extras={"role": "pot_body", "resistance_ohms": 10000},
    )


def _build_knob(mat_knob, mat_marker) -> None:
    bm = bmesh.new()

    # Local geometry centered on (0, 0) in XY starting at local Z = 0
    add_cylinder(bm, (0.0, 0.0, 0.0), (0.0, 0.0, 0.72), radius=0.22, segments=16, mat_idx=0)
    add_cylinder(bm, (0.0, 0.0, 0.72), (0.0, 0.0, 0.88), radius=0.29, segments=16, mat_idx=0)
    # Contrasting pointer notch bar on top facing +Y
    add_box(bm, center=(0.0, 0.12, 0.885), size=(0.06, 0.22, 0.03), mat_idx=1)

    knob_obj = create_mesh_object(
        "pot_knob",
        bm,
        materials=(mat_knob, mat_marker),
        smooth_angle_deg=35,
        extras={
            "role": "pot_knob",
            "rotation_axis": "Y_in_threejs",
            "min_angle_deg": -135,
            "max_angle_deg": 135,
        },
    )
    knob_obj.location = (0.0, 0.0, KNOB_PIVOT_Z)


def main() -> None:
    reset_scene()

    mat_blue = make_material("pot_body_blue", "#1D4ED8", roughness=0.45)
    mat_collar = make_material("pot_collar_gray", "#CBD5E1", roughness=0.42)
    mat_metal = make_material("pot_metal", "#CFD4DA", metallic=0.92, roughness=0.25)
    mat_knob = make_material("pot_knob_white", "#F1F5F9", roughness=0.38)
    mat_marker = make_material("pot_knob_marker", "#EA580C", roughness=0.35)

    _build_body(mat_blue, mat_collar, mat_metal)
    _build_knob(mat_knob, mat_marker)

    create_empty("leg_left", (-PITCH, 0.0, 0.0), display_size=0.06, extras={"terminal": "left"})
    create_empty("leg_wiper", (0.0, 0.0, 0.0), display_size=0.06, extras={"terminal": "wiper"})
    create_empty("leg_right", (+PITCH, 0.0, 0.0), display_size=0.06, extras={"terminal": "right"})

    apply_transforms_and_export("potentiometer.glb")


if __name__ == "__main__":
    main()
