"""Generate a low-poly HC-SR04 ultrasonic sensor -> assets/models/hcsr04.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
4 legs in a row along X with step = 1 * PITCH (0.254 cm):
    leg_vcc  at (-1.5 * PITCH, 0, 0)
    leg_trig at (-0.5 * PITCH, 0, 0)
    leg_echo at (+0.5 * PITCH, 0, 0)
    leg_gnd  at (+1.5 * PITCH, 0, 0)

Run headless:
    blender --background --python blender_scripts/gen_hcsr04.py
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

LEG_SPECS = (
    ("leg_vcc", -1.5 * PITCH, {"terminal": "vcc"}),
    ("leg_trig", -0.5 * PITCH, {"terminal": "trig"}),
    ("leg_echo", +0.5 * PITCH, {"terminal": "echo"}),
    ("leg_gnd", +1.5 * PITCH, {"terminal": "gnd"}),
)

PCB_W = 4.50
PCB_H = 2.00
PCB_T = 0.16
PCB_BOTTOM_Z = 0.30
PCB_CENTER_Z = PCB_BOTTOM_Z + PCB_H * 0.5
EYE_OFFSET_X = 1.28
EYE_Z = PCB_BOTTOM_Z + 1.00
EYE_R = 0.78
EYE_LEN = 1.18


def _build_sensor(mat_blue, mat_metal, mat_mesh_dark, mat_black, mat_silver) -> None:
    bm = bmesh.new()

    # 4 metallic pins entering breadboard
    for _, lx, _ in LEG_SPECS:
        add_box(bm, center=(lx, 0.0, -0.02), size=(0.064, 0.064, 0.68), mat_idx=1)

    # Black 4-pin header block
    add_box(bm, center=(0.0, 0.0, 0.18), size=(4 * PITCH + 0.06, 0.25, 0.24), mat_idx=3)

    # Upright blue PCB
    add_box(bm, center=(0.0, 0.0, PCB_CENTER_Z), size=(PCB_W, PCB_T, PCB_H), mat_idx=0)

    # Two metallic ultrasonic transducer cylinders ("eyes") facing -Y
    for ex in (-EYE_OFFSET_X, +EYE_OFFSET_X):
        y_back = -PCB_T * 0.5 + 0.02
        y_front = y_back - EYE_LEN
        add_cylinder(
            bm,
            (ex, y_back, EYE_Z),
            (ex, y_front, EYE_Z),
            radius=EYE_R,
            segments=20,
            mat_idx=1,
        )
        # Slightly smaller dark recessed acoustic grille disk on front
        add_cylinder(
            bm,
            (ex, y_front - 0.005, EYE_Z),
            (ex, y_front - 0.025, EYE_Z),
            radius=EYE_R * 0.78,
            segments=20,
            mat_idx=2,
        )

    # Top-center silver crystal oscillator on front of PCB
    add_box(bm, center=(0.0, -PCB_T * 0.5 - 0.16, PCB_BOTTOM_Z + 1.48), size=(0.95, 0.30, 0.36), mat_idx=4)

    # Rear IC chips (simple low-poly detail)
    for cx in (-1.0, 0.0, +1.0):
        add_box(bm, center=(cx, PCB_T * 0.5 + 0.08, PCB_BOTTOM_Z + 0.72), size=(0.62, 0.14, 0.38), mat_idx=3)

    create_mesh_object(
        "hcsr04_body",
        bm,
        materials=(mat_blue, mat_metal, mat_mesh_dark, mat_black, mat_silver),
        smooth_angle_deg=38,
        extras={"role": "hcsr04_body", "model": "HC-SR04"},
    )


def main() -> None:
    reset_scene()

    mat_blue = make_material("hcsr04_pcb_blue", "#1D4ED8", roughness=0.45)
    mat_metal = make_material("hcsr04_metal", "#CBD5E1", metallic=0.92, roughness=0.22)
    mat_mesh_dark = make_material("hcsr04_grille_dark", "#1E293B", metallic=0.4, roughness=0.72)
    mat_black = make_material("hcsr04_black", "#18181B", roughness=0.60)
    mat_silver = make_material("hcsr04_crystal", "#E2E8F0", metallic=0.9, roughness=0.20)

    _build_sensor(mat_blue, mat_metal, mat_mesh_dark, mat_black, mat_silver)

    for name, lx, extras in LEG_SPECS:
        create_empty(name, (lx, 0.0, 0.0), display_size=0.06, extras=extras)

    apply_transforms_and_export("hcsr04.glb")


if __name__ == "__main__":
    main()
