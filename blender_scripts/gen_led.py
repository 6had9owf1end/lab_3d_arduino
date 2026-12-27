"""Generate a low-poly 5 mm through-hole LED -> assets/models/led_5mm.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
    leg_anode   at (-PITCH/2, 0, 0)  (longer leg)
    leg_cathode at (+PITCH/2, 0, 0)  (shorter leg, flat cut on bulb skirt)

Run headless:
    blender --background --python blender_scripts/gen_led.py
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

ANODE_X = -PITCH * 0.5
CATHODE_X = +PITCH * 0.5

# Vertical profile (cm, relative to breadboard entry plane Z = 0)
SKIRT_Z0 = 0.55
SKIRT_Z1 = 0.65
BODY_TOP_Z = 1.16
BODY_R = 0.25   # Ø 5.0 mm
SKIRT_R = 0.29  # Ø 5.8 mm
FLAT_CUT_X = 0.25  # Flat D-cut on cathode (+X) side of skirt

ANODE_BOTTOM_Z = -0.55    # Longer leg
CATHODE_BOTTOM_Z = -0.35  # 2 mm shorter leg
LEG_TOP_Z = 0.58


def _build_bulb(mat_bulb) -> None:
    bm = bmesh.new()

    profile = [
        (SKIRT_Z0, 0.0),
        (SKIRT_Z0, SKIRT_R),
        (SKIRT_Z1, SKIRT_R),
        (SKIRT_Z1, BODY_R),
        (BODY_TOP_Z, BODY_R),
    ]
    clamp_rings = {1: FLAT_CUT_X, 2: FLAT_CUT_X}

    # Hemispherical dome (7 latitude rings smoothly closing at pole)
    dome_steps = 7
    for step in range(1, dome_steps):
        theta = (0.5 * math.pi * step) / dome_steps
        profile.append((BODY_TOP_Z + BODY_R * math.sin(theta), BODY_R * math.cos(theta)))
    profile.append((BODY_TOP_Z + BODY_R, 0.0))

    add_revolved_profile(
        bm,
        profile,
        segments=24,
        axis="Z",
        offset=(0.0, 0.0, 0.0),
        mat_indices=[0] * (len(profile) - 1),
        cap_start=False,
        cap_end=False,
        clamp_x_max=clamp_rings,
    )

    create_mesh_object(
        "led_bulb",
        bm,
        materials=mat_bulb,
        smooth_angle_deg=35,
        extras={"role": "led_bulb", "color": "red", "diameter_mm": 5.0},
    )


def _add_led_leg(bm: bmesh.types.BMesh, x: float, z_bottom: float, mat_idx: int = 0) -> None:
    """Create a square-section LED lead with a subtle tapered insertion tip."""
    tip_h = 0.06
    shaft_z0 = z_bottom + tip_h
    shaft_h = LEG_TOP_Z - shaft_z0
    add_box(bm, center=(x, 0.0, shaft_z0 + shaft_h * 0.5), size=(0.048, 0.048, shaft_h), mat_idx=mat_idx)
    add_cylinder(
        bm,
        (x, 0.0, shaft_z0),
        (x, 0.0, z_bottom),
        radius=0.032,
        radius_end=0.012,
        segments=4,
        mat_idx=mat_idx,
    )


def _build_legs_and_leadframe(mat_metal) -> None:
    bm = bmesh.new()

    # External leads: anode is longer than cathode
    _add_led_leg(bm, ANODE_X, ANODE_BOTTOM_Z, mat_idx=0)
    _add_led_leg(bm, CATHODE_X, CATHODE_BOTTOM_Z, mat_idx=0)

    # Internal metallic lead-frame (visible through translucent led_bulb)
    # Anode: narrower post
    add_box(bm, center=(ANODE_X + 0.03, 0.0, 0.78), size=(0.042, 0.060, 0.40), mat_idx=0)
    # Cathode: wider reflector anvil cup
    add_box(bm, center=(CATHODE_X - 0.04, 0.0, 0.76), size=(0.095, 0.090, 0.36), mat_idx=0)
    add_box(bm, center=(CATHODE_X - 0.075, 0.0, 0.96), size=(0.145, 0.110, 0.06), mat_idx=0)

    create_mesh_object(
        "led_legs",
        bm,
        materials=mat_metal,
        smooth_angle_deg=None,
        extras={"role": "led_legs"},
    )


def main() -> None:
    reset_scene()

    mat_bulb = make_material(
        "led_bulb_red",
        "#E62020",
        roughness=0.12,
        specular=0.75,
        clearcoat=0.6,
        alpha=0.78,
        emission_color="#FF1A1A",
        emission_strength=0.15,
    )
    mat_metal = make_material("led_metal", "#CFD4DA", metallic=0.94, roughness=0.22)

    _build_bulb(mat_bulb)
    _build_legs_and_leadframe(mat_metal)

    create_empty(
        "leg_anode",
        location=(ANODE_X, 0.0, 0.0),
        display_size=0.06,
        extras={"polarity": "anode", "pin": "+", "leg_bottom_z": ANODE_BOTTOM_Z},
    )
    create_empty(
        "leg_cathode",
        location=(CATHODE_X, 0.0, 0.0),
        display_size=0.06,
        extras={"polarity": "cathode", "pin": "-", "leg_bottom_z": CATHODE_BOTTOM_Z},
    )

    apply_transforms_and_export("led_5mm.glb")


if __name__ == "__main__":
    main()
