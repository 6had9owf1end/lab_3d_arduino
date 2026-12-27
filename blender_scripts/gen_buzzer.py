"""Generate a low-poly piezo buzzer -> assets/models/buzzer.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
2 legs spaced by 3 * PITCH = 0.762 cm:
    leg_pos at (-0.381, 0, 0)  [longer pin, '+' mark side]
    leg_neg at (+0.381, 0, 0)

Run headless:
    blender --background --python blender_scripts/gen_buzzer.py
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
    add_revolved_profile,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

LEG_HALF_SPAN = 1.5 * PITCH  # half of 3 * PITCH = 0.381
BODY_R = 0.60
BODY_Z0 = 0.02
BODY_Z1 = 0.97
PORT_R = 0.15
PORT_Z = 0.85


def _build_body(mat_black, mat_white, mat_dark) -> None:
    bm = bmesh.new()

    # Revolved cylinder with recessed top sound port (no Booleans)
    profile = [
        (BODY_Z0, 0.0),
        (BODY_Z0, BODY_R),
        (BODY_Z1, BODY_R),
        (BODY_Z1, PORT_R + 0.02),
        (BODY_Z1 - 0.02, PORT_R),
        (PORT_Z, PORT_R),
        (PORT_Z, 0.0),
    ]
    mat_indices = [0, 0, 0, 0, 2, 2]
    add_revolved_profile(
        bm,
        profile,
        segments=24,
        axis="Z",
        offset=(0.0, 0.0, 0.0),
        mat_indices=mat_indices,
        cap_start=False,
        cap_end=False,
    )

    # Crisp white '+' polarity mark on the -X (leg_pos) side of the top face
    mz = BODY_Z1 + 0.003
    cx = -0.36
    arm = 0.09
    half_t = 0.022
    add_quad(
        bm,
        (cx - arm, -half_t, mz),
        (cx + arm, -half_t, mz),
        (cx + arm, +half_t, mz),
        (cx - arm, +half_t, mz),
        mat_idx=1,
    )
    add_quad(
        bm,
        (cx - half_t, -arm, mz),
        (cx + half_t, -arm, mz),
        (cx + half_t, +arm, mz),
        (cx - half_t, +arm, mz),
        mat_idx=1,
    )

    create_mesh_object(
        "buzzer_body",
        bm,
        materials=(mat_black, mat_white, mat_dark),
        smooth_angle_deg=35,
        extras={"role": "buzzer_body"},
    )


def _build_legs(mat_metal) -> None:
    bm = bmesh.new()
    # Positive pin slightly longer
    add_cylinder(bm, (-LEG_HALF_SPAN, 0.0, -0.45), (-LEG_HALF_SPAN, 0.0, 0.06), radius=0.030, segments=8, mat_idx=0)
    add_cylinder(bm, (+LEG_HALF_SPAN, 0.0, -0.35), (+LEG_HALF_SPAN, 0.0, 0.06), radius=0.030, segments=8, mat_idx=0)
    create_mesh_object(
        "buzzer_legs",
        bm,
        materials=mat_metal,
        smooth_angle_deg=45,
        extras={"role": "buzzer_legs"},
    )


def main() -> None:
    reset_scene()

    mat_black = make_material("buzzer_black", "#181A1F", roughness=0.52)
    mat_white = make_material("buzzer_plus_white", "#F1F5F9", roughness=0.45)
    mat_dark = make_material("buzzer_port_dark", "#0A0B0E", roughness=0.88)
    mat_metal = make_material("buzzer_metal", "#CFD4DA", metallic=0.92, roughness=0.25)

    _build_body(mat_black, mat_white, mat_dark)
    _build_legs(mat_metal)

    create_empty("leg_pos", (-LEG_HALF_SPAN, 0.0, 0.0), display_size=0.07, extras={"polarity": "positive", "pin": "+"})
    create_empty("leg_neg", (+LEG_HALF_SPAN, 0.0, 0.0), display_size=0.07, extras={"polarity": "negative", "pin": "-"})

    apply_transforms_and_export("buzzer.glb")


if __name__ == "__main__":
    main()
