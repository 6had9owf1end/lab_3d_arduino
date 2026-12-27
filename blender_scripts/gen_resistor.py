"""Generate a low-poly 1/4 W axial resistor -> assets/models/resistor.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
Lead spacing = 4 * PITCH = 1.016 cm:
    leg_1 at (-2 * PITCH, 0, 0) = (-0.508, 0, 0)
    leg_2 at (+2 * PITCH, 0, 0) = (+0.508, 0, 0)

Body includes 4 separate material slots (band_1..band_4) for dynamic recoloring
in Three.js (default color code: 220 Ω ±5% — red, red, brown, gold).

Run headless:
    blender --background --python blender_scripts/gen_resistor.py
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
    add_revolved_profile,
    add_tube_along_path,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

LEG_SPAN = 4.0 * PITCH  # 1.016 cm
LEG_HALF_SPAN = LEG_SPAN * 0.5  # 0.508 cm
BODY_CENTER_Z = 0.24
LEAD_RADIUS = 0.028
LEAD_BOTTOM_Z = -0.35
BEND_RADIUS = 0.085


def _build_resistor_body(mat_ceramic, mat_b1, mat_b2, mat_b3, mat_b4) -> None:
    bm = bmesh.new()

    r_end = 0.120
    r_mid = 0.102

    # (x_pos, radius) rings from -0.315 to +0.315 cm (peanut / dog-bone profile)
    # Material indices per segment between consecutive rings:
    #   0 = resistor_ceramic
    #   1 = band_1 (-0.225 .. -0.165)
    #   2 = band_2 (-0.105 .. -0.045)
    #   3 = band_3 (+0.015 .. +0.075)
    #   4 = band_4 (+0.165 .. +0.225)
    profile = [
        (-0.315, 0.0),
        (-0.315, 0.055),
        (-0.295, 0.102),
        (-0.265, r_end),
        (-0.225, r_end),   # start band_1
        (-0.165, 0.114),   # end band_1
        (-0.125, r_mid),
        (-0.105, r_mid),   # start band_2
        (-0.045, r_mid),   # end band_2
        (+0.015, r_mid),   # start band_3
        (+0.075, r_mid),   # end band_3
        (+0.125, r_mid),
        (+0.165, 0.114),   # start band_4
        (+0.225, r_end),   # end band_4
        (+0.265, r_end),
        (+0.295, 0.102),
        (+0.315, 0.055),
        (+0.315, 0.0),
    ]
    mat_indices = [
        0, 0, 0, 0,   # left ceramic cap
        1,            # band_1
        0, 0,         # gap
        2,            # band_2
        0,            # gap
        3,            # band_3
        0, 0,         # gap
        4,            # band_4
        0, 0, 0, 0,   # right ceramic cap
    ]

    add_revolved_profile(
        bm,
        profile,
        segments=16,
        axis="X",
        offset=(0.0, 0.0, BODY_CENTER_Z),
        mat_indices=mat_indices,
        cap_start=False,
        cap_end=False,
    )

    create_mesh_object(
        "resistor_body",
        bm,
        materials=(mat_ceramic, mat_b1, mat_b2, mat_b3, mat_b4),
        smooth_angle_deg=45,
        extras={
            "role": "resistor_body",
            "default_ohms": 220,
            "tolerance": "5%",
            "bands": ["band_1", "band_2", "band_3", "band_4"],
            "pitch_span": 4,
        },
    )


def _bent_lead_points(side: float) -> tuple[list[tuple[float, float, float]], list[float]]:
    """Build polyline points and radii for one bent resistor lead (side = -1 or +1)."""
    pts: list[tuple[float, float, float]] = []
    radii: list[float] = []

    def push(x: float, z: float, r: float = LEAD_RADIUS) -> None:
        pts.append((side * x, 0.0, z))
        radii.append(r)

    # Horizontal exit from body end cap
    push(0.300, BODY_CENTER_Z)

    bend_cx = LEG_HALF_SPAN - BEND_RADIUS
    bend_cz = BODY_CENTER_Z - BEND_RADIUS

    # Smooth 90-degree quarter arc bending downward
    arc_steps = 5
    for i in range(arc_steps + 1):
        ang = math.pi * 0.5 * (1.0 - i / arc_steps)
        px = bend_cx + BEND_RADIUS * math.cos(ang)
        pz = bend_cz + BEND_RADIUS * math.sin(ang)
        push(px, pz)

    # Vertical shaft crossing Z = 0 breadboard entry plane
    push(LEG_HALF_SPAN, 0.0)
    push(LEG_HALF_SPAN, LEAD_BOTTOM_Z + 0.05)
    push(LEG_HALF_SPAN, LEAD_BOTTOM_Z, r=0.012)
    return pts, radii


def _build_resistor_legs(mat_wire) -> None:
    bm = bmesh.new()
    for side in (-1.0, 1.0):
        pts, radii = _bent_lead_points(side)
        add_tube_along_path(bm, pts, radius=LEAD_RADIUS, segments=8, mat_idx=0, cap_ends=True, radii=radii)

    create_mesh_object(
        "resistor_legs",
        bm,
        materials=mat_wire,
        smooth_angle_deg=45,
        extras={"role": "resistor_legs", "pitch_span": 4},
    )


def main() -> None:
    reset_scene()

    # Material slots 0..4 (band_1..band_4 match exact spec for Three.js recoloring)
    mat_ceramic = make_material("resistor_ceramic", "#D9B98B", roughness=0.45, specular=0.45)
    mat_band_1 = make_material("band_1", "#C82829", roughness=0.38)
    mat_band_2 = make_material("band_2", "#C82829", roughness=0.38)
    mat_band_3 = make_material("band_3", "#6B3A1E", roughness=0.38)
    mat_band_4 = make_material("band_4", "#D4AF37", metallic=0.85, roughness=0.25)
    mat_wire = make_material("resistor_wire_metal", "#CFD4DA", metallic=0.94, roughness=0.22)

    _build_resistor_body(mat_ceramic, mat_band_1, mat_band_2, mat_band_3, mat_band_4)
    _build_resistor_legs(mat_wire)

    create_empty(
        "leg_1",
        location=(-LEG_HALF_SPAN, 0.0, 0.0),
        display_size=0.06,
        extras={"terminal": 1, "leg_bottom_z": LEAD_BOTTOM_Z},
    )
    create_empty(
        "leg_2",
        location=(+LEG_HALF_SPAN, 0.0, 0.0),
        display_size=0.06,
        extras={"terminal": 2, "leg_bottom_z": LEAD_BOTTOM_Z},
    )

    apply_transforms_and_export("resistor.glb")


if __name__ == "__main__":
    main()
