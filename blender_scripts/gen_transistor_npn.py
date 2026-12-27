"""Generate a low-poly NPN transistor (TO-92, e.g. 2N2222 / BC547) -> assets/models/transistor_npn.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
3 legs in a row along X with step = 1 * PITCH (0.254 cm):
    leg_e at (-0.254, 0, 0)  [Emitter]
    leg_b at (0.0,    0, 0)  [Base]
    leg_c at (+0.254, 0, 0)  [Collector]

Run headless:
    blender --background --python blender_scripts/gen_transistor_npn.py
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
    add_extruded_polygon_z,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)


def _build_transistor(mat_body, mat_metal, mat_label) -> None:
    bm = bmesh.new()

    # 3 metallic TO-92 legs entering breadboard
    for lx in (-PITCH, 0.0, +PITCH):
        add_box(bm, center=(lx, 0.0, 0.09), size=(0.052, 0.044, 0.78), mat_idx=1)

    # Classic D-shaped TO-92 epoxy package (flat front at -Y, rounded back at +Y)
    radius = 0.34
    flat_y = -0.17
    pts: list[tuple[float, float]] = [(-0.30, flat_y), (0.30, flat_y)]
    arc_steps = 10
    start_ang = math.atan2(flat_y, 0.30)
    end_ang = math.pi - start_ang
    for i in range(1, arc_steps):
        t = i / arc_steps
        ang = start_ang + (end_ang - start_ang) * t
        pts.append((radius * math.cos(ang), radius * math.sin(ang)))

    add_extruded_polygon_z(bm, pts, z0=0.46, z1=1.06, mat_idx=0)

    # Crisp light laser-marking bars on flat front face for readability
    add_box(bm, center=(0.0, flat_y - 0.008, 0.84), size=(0.40, 0.015, 0.07), mat_idx=2)
    add_box(bm, center=(0.0, flat_y - 0.008, 0.71), size=(0.30, 0.015, 0.05), mat_idx=2)

    create_mesh_object(
        "transistor_npn_body",
        bm,
        materials=(mat_body, mat_metal, mat_label),
        smooth_angle_deg=35,
        extras={"role": "transistor_npn", "package": "TO-92", "pinout": "E-B-C"},
    )


def main() -> None:
    reset_scene()

    mat_body = make_material("npn_body", "#18181B", roughness=0.42)
    mat_metal = make_material("npn_metal", "#D1D5DB", metallic=0.92, roughness=0.22)
    mat_label = make_material("npn_label", "#CBD5E1", roughness=0.55)

    _build_transistor(mat_body, mat_metal, mat_label)

    create_empty("leg_e", (-PITCH, 0.0, 0.0), display_size=0.06, extras={"pin": "emitter"})
    create_empty("leg_b", (0.0, 0.0, 0.0), display_size=0.06, extras={"pin": "base"})
    create_empty("leg_c", (+PITCH, 0.0, 0.0), display_size=0.06, extras={"pin": "collector"})

    apply_transforms_and_export("transistor_npn.glb")


if __name__ == "__main__":
    main()
