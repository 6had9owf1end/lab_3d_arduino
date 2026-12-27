"""Generate a low-poly IR obstacle avoidance sensor -> assets/models/ir_obstacle.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
3 legs in a row along X with step = 1 * PITCH (0.254 cm):
    leg_out at (-0.254, 0, 0)
    leg_gnd at (0.0,    0, 0)
    leg_vcc at (+0.254, 0, 0)

Separate mesh obstacle_led on top of the PCB can be illuminated by Three.js.

Run headless:
    blender --background --python blender_scripts/gen_ir_obstacle.py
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
    add_revolved_profile,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

PCB_W = 1.40
PCB_L = 2.80
PCB_T = 0.16
PCB_Z = 0.36
PCB_TOP_Z = PCB_Z + PCB_T * 0.5
PCB_CENTER_Y = -1.25  # Extends forward toward -Y from header row at Y = 0


def _add_front_diode(bm: bmesh.types.BMesh, x: float, y_base: float, z: float, mat_idx: int) -> None:
    profile = [
        (0.0, 0.24),
        (-0.52, 0.24),
    ]
    steps = 5
    for step in range(1, steps):
        theta = (0.5 * math.pi * step) / steps
        profile.append((-0.52 - 0.24 * math.sin(theta), 0.24 * math.cos(theta)))
    profile.append((-0.76, 0.0))

    add_revolved_profile(
        bm,
        profile,
        segments=14,
        axis="Y",
        offset=(x, y_base, z),
        mat_indices=[mat_idx] * (len(profile) - 1),
        cap_start=True,
        cap_end=False,
    )


def _build_body(mat_blue, mat_pot_blue, mat_white, mat_black, mat_metal, mat_clear, mat_rx_black) -> None:
    bm = bmesh.new()

    # 3 metallic header pins entering breadboard
    for lx in (-PITCH, 0.0, +PITCH):
        add_box(bm, center=(lx, 0.0, 0.0), size=(0.064, 0.064, 0.72), mat_idx=4)

    # Black 3-pin header block
    add_box(bm, center=(0.0, 0.0, 0.16), size=(3 * PITCH + 0.06, 0.25, 0.24), mat_idx=3)

    # Horizontal blue PCB extending forward along -Y
    add_box(bm, center=(0.0, PCB_CENTER_Y, PCB_Z), size=(PCB_W, PCB_L, PCB_T), mat_idx=0)

    # Front pair of 5mm IR diodes (clear emitter + black receiver) facing -Y
    front_y = PCB_CENTER_Y - PCB_L * 0.5
    diode_z = PCB_TOP_Z + 0.25
    _add_front_diode(bm, -0.34, front_y + 0.08, diode_z, mat_idx=5)
    _add_front_diode(bm, +0.34, front_y + 0.08, diode_z, mat_idx=6)

    # Diode metal leads onto PCB pads
    for dx in (-0.34, +0.34):
        for lx_off in (-0.09, +0.09):
            add_box(bm, center=(dx + lx_off, front_y + 0.18, PCB_TOP_Z + 0.12), size=(0.04, 0.26, 0.22), mat_idx=4)

    # Blue trimmer potentiometer on top of PCB
    pot_y = -1.20
    add_box(bm, center=(0.0, pot_y, PCB_TOP_Z + 0.21), size=(0.66, 0.66, 0.42), mat_idx=1)
    add_cylinder(
        bm,
        (0.0, pot_y, PCB_TOP_Z + 0.42),
        (0.0, pot_y, PCB_TOP_Z + 0.46),
        radius=0.22,
        segments=12,
        mat_idx=2,
    )
    # Cross screw detail
    add_box(bm, center=(0.0, pot_y, PCB_TOP_Z + 0.465), size=(0.30, 0.055, 0.025), mat_idx=4)
    add_box(bm, center=(0.0, pot_y, PCB_TOP_Z + 0.465), size=(0.055, 0.30, 0.025), mat_idx=4)

    # Small LM393 comparator IC chip
    add_box(bm, center=(0.0, -2.02, PCB_TOP_Z + 0.09), size=(0.56, 0.42, 0.18), mat_idx=3)

    create_mesh_object(
        "ir_obstacle_body",
        bm,
        materials=(mat_blue, mat_pot_blue, mat_white, mat_black, mat_metal, mat_clear, mat_rx_black),
        smooth_angle_deg=38,
        extras={"role": "ir_obstacle_body", "model": "FC-51"},
    )


def _build_indicator_led(mat_led) -> None:
    bm = bmesh.new()
    # Small green SMD obstacle indicator LED near header
    add_box(bm, center=(-0.40, -0.52, PCB_TOP_Z + 0.06), size=(0.24, 0.16, 0.12), mat_idx=0)
    create_mesh_object(
        "obstacle_led",
        bm,
        materials=mat_led,
        smooth_angle_deg=None,
        extras={"role": "obstacle_led"},
    )


def main() -> None:
    reset_scene()

    mat_blue = make_material("ir_obs_pcb_blue", "#1D4ED8", roughness=0.45)
    mat_pot_blue = make_material("ir_obs_pot_blue", "#2563EB", roughness=0.42)
    mat_white = make_material("ir_obs_white", "#F1F5F9", roughness=0.40)
    mat_black = make_material("ir_obs_black", "#18181B", roughness=0.58)
    mat_metal = make_material("ir_obs_metal", "#CFD4DA", metallic=0.92, roughness=0.24)
    mat_clear = make_material("ir_obs_emitter_clear", "#E2E8F0", roughness=0.22, alpha=0.74)
    mat_rx_black = make_material("ir_obs_receiver_black", "#09090B", roughness=0.18)
    mat_led = make_material(
        "ir_obs_led_green",
        "#22C55E",
        roughness=0.28,
        emission_color="#22C55E",
        emission_strength=0.0,
    )

    _build_body(mat_blue, mat_pot_blue, mat_white, mat_black, mat_metal, mat_clear, mat_rx_black)
    _build_indicator_led(mat_led)

    create_empty("leg_out", (-PITCH, 0.0, 0.0), display_size=0.06, extras={"terminal": "out"})
    create_empty("leg_gnd", (0.0, 0.0, 0.0), display_size=0.06, extras={"terminal": "gnd"})
    create_empty("leg_vcc", (+PITCH, 0.0, 0.0), display_size=0.06, extras={"terminal": "vcc"})

    apply_transforms_and_export("ir_obstacle.glb")


if __name__ == "__main__":
    main()
