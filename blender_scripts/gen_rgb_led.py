"""Generate a low-poly 5 mm common-cathode RGB LED -> assets/models/rgb_led.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
4 legs in a row along X with step = 1 * PITCH (0.254 cm):
    leg_r       at (-0.381, 0, 0)
    leg_cathode at (-0.127, 0, 0)  [common cathode — longest leg!]
    leg_g       at (+0.127, 0, 0)
    leg_b       at (+0.381, 0, 0)

Run headless:
    blender --background --python blender_scripts/gen_rgb_led.py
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
    add_revolved_profile,
    add_tube_along_path,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

LEG_XS = (
    ("leg_r", -1.5 * PITCH, -0.40, {"channel": "R"}),
    ("leg_cathode", -0.5 * PITCH, -0.55, {"polarity": "cathode", "common": True}),
    ("leg_g", +0.5 * PITCH, -0.38, {"channel": "G"}),
    ("leg_b", +1.5 * PITCH, -0.34, {"channel": "B"}),
)

SKIRT_Z0 = 0.55
SKIRT_Z1 = 0.65
BODY_TOP_Z = 1.16
BODY_R = 0.25
SKIRT_R = 0.29


def _build_bulb(mat_bulb) -> None:
    bm = bmesh.new()

    profile = [
        (SKIRT_Z0, 0.0),
        (SKIRT_Z0, SKIRT_R),
        (SKIRT_Z1, SKIRT_R),
        (SKIRT_Z1, BODY_R),
        (BODY_TOP_Z, BODY_R),
    ]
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
    )

    # Flat D-cut on the -X skirt side (common cathode/R side)
    for v in bm.verts:
        if v.co.z <= SKIRT_Z1 + 1e-4 and v.co.x < -0.25:
            v.co.x = -0.25

    create_mesh_object(
        "rgb_bulb",
        bm,
        materials=mat_bulb,
        smooth_angle_deg=35,
        extras={"role": "rgb_bulb", "common": "cathode", "diameter_mm": 5.0},
    )


def _build_legs(mat_metal) -> None:
    bm = bmesh.new()

    top_xs = (-0.15, -0.05, +0.05, +0.15)
    for (name, bot_x, z_bot, _), top_x in zip(LEG_XS, top_xs):
        pts = [
            (top_x, 0.0, 0.56),
            (bot_x * 0.72, 0.0, 0.36),
            (bot_x, 0.0, 0.22),
            (bot_x, 0.0, 0.0),
            (bot_x, 0.0, z_bot),
        ]
        add_tube_along_path(bm, pts, radius=0.022, segments=6, mat_idx=0, cap_ends=True)

        # Tiny internal die posts visible inside frosted bulb
        post_h = 0.28 if name == "leg_cathode" else 0.20
        add_box(bm, center=(top_x, 0.0, 0.56 + post_h * 0.5), size=(0.036, 0.044, post_h), mat_idx=0)

    create_mesh_object(
        "rgb_legs",
        bm,
        materials=mat_metal,
        smooth_angle_deg=None,
        extras={"role": "rgb_legs"},
    )


def main() -> None:
    reset_scene()

    # Frosted milky translucent MeshStandardMaterial (no clearcoat/specular/transmission)
    mat_bulb = make_material(
        "rgb_bulb_frosted",
        "#F4F6F8",
        roughness=0.32,
        alpha=0.76,
        emission_color="#FFFFFF",
        emission_strength=0.0,
    )
    mat_metal = make_material("rgb_metal", "#CFD4DA", metallic=0.92, roughness=0.25)

    _build_bulb(mat_bulb)
    _build_legs(mat_metal)

    for name, lx, _, extras in LEG_XS:
        create_empty(name, (lx, 0.0, 0.0), display_size=0.055, extras=extras)

    apply_transforms_and_export("rgb_led.glb")


if __name__ == "__main__":
    main()
