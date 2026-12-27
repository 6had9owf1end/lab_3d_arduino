"""Generate a low-poly 400-point solderless breadboard -> assets/models/breadboard_400.glb.

Run headless:
    blender --background --python blender_scripts/gen_breadboard.py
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
    add_quad,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

# Dimensions in cm (1 BU = 1 cm)
BODY_W = 8.30
BODY_D = 5.50
BODY_H = 0.85

CHAMFER = 0.05
TRENCH_HALF_W = 0.21
TRENCH_Z = 0.72
GROOVE_Y = 1.59
GROOVE_HALF_W = 0.05
GROOVE_Z = 0.79

# Hole visual dimensions (no Booleans: recessed quad funnel + dark bottom)
HOLE_OUTER_HALF = 0.075
HOLE_INNER_HALF = 0.0525
HOLE_OUTER_Z = BODY_H + 0.006
HOLE_INNER_Z = BODY_H + 0.002

# Internal metallic spring buses (for X-ray mode)
RAIL_Z_BOT = 0.20
RAIL_Z_TOP = 0.68
RAIL_WALL = 0.025
RAIL_HALF_W = 0.078

MAIN_TOP_ROWS = (("E", 1.5), ("D", 2.5), ("C", 3.5), ("B", 4.5), ("A", 5.5))
MAIN_BOT_ROWS = (("F", -1.5), ("G", -2.5), ("H", -3.5), ("I", -4.5), ("J", -5.5))

POWER_RAILS = (
    ("rail_TP", +8.5 * PITCH, "positive"),
    ("rail_TN", +7.5 * PITCH, "negative"),
    ("rail_BP", -7.5 * PITCH, "positive"),
    ("rail_BN", -8.5 * PITCH, "negative"),
)


def main_col_x(col: int) -> float:
    """Return X coordinate for terminal column 1..30."""
    return (col - 15.5) * PITCH


def power_hole_x(idx_1based: int) -> float:
    """Return X coordinate for power rail hole 1..25 (5 groups of 5)."""
    i = idx_1based - 1
    slot = (i // 5) * 6 + (i % 5)
    return (slot - 14.0) * PITCH


def _add_extruded_band_profile_x(
    bm: bmesh.types.BMesh,
    top_profile_yz: list[tuple[float, float]],
    x0: float,
    x1: float,
    z_base: float,
    mat_idx: int = 0,
) -> None:
    """Extrude a Y-monotonic body cross-section along X with clean quad end caps.

    Splitting the side caps into vertical convex quads between z_base and
    top_profile_yz avoids concave n-gons completely.
    """
    n = len(top_profile_yz)
    v_top_l = [bm.verts.new((x0, y, z)) for y, z in top_profile_yz]
    v_top_r = [bm.verts.new((x1, y, z)) for y, z in top_profile_yz]
    v_bot_l = [bm.verts.new((x0, y, z_base)) for y, _ in top_profile_yz]
    v_bot_r = [bm.verts.new((x1, y, z_base)) for y, _ in top_profile_yz]

    # Top surface strips (along Y)
    for i in range(n - 1):
        f_top = bm.faces.new((v_top_l[i], v_top_l[i + 1], v_top_r[i + 1], v_top_r[i]))
        f_top.material_index = mat_idx

        f_bot = bm.faces.new((v_bot_r[i], v_bot_r[i + 1], v_bot_l[i + 1], v_bot_l[i]))
        f_bot.material_index = mat_idx

        # Left (-X) end cap quad
        f_left = bm.faces.new((v_bot_l[i], v_bot_l[i + 1], v_top_l[i + 1], v_top_l[i]))
        f_left.material_index = mat_idx

        # Right (+X) end cap quad
        f_right = bm.faces.new((v_bot_r[i + 1], v_bot_r[i], v_top_r[i], v_top_r[i + 1]))
        f_right.material_index = mat_idx

    # Outer front (-Y) and back (+Y) walls
    f_front = bm.faces.new((v_bot_r[0], v_bot_l[0], v_top_l[0], v_top_r[0]))
    f_front.material_index = mat_idx

    f_back = bm.faces.new((v_bot_l[-1], v_bot_r[-1], v_top_r[-1], v_top_l[-1]))
    f_back.material_index = mat_idx


def _build_body(mat_plastic, mat_red, mat_blue) -> None:
    bm = bmesh.new()
    hw = BODY_W * 0.5
    hd = BODY_D * 0.5

    # Y-Z top profile from -Y to +Y (monotonic in Y for clean quad end caps)
    top_profile = [
        (-hd, BODY_H - CHAMFER),
        (-hd + CHAMFER, BODY_H),
        (-GROOVE_Y - GROOVE_HALF_W, BODY_H),
        (-GROOVE_Y - GROOVE_HALF_W + 0.015, GROOVE_Z),
        (-GROOVE_Y + GROOVE_HALF_W - 0.015, GROOVE_Z),
        (-GROOVE_Y + GROOVE_HALF_W, BODY_H),
        (-TRENCH_HALF_W, BODY_H),
        (-TRENCH_HALF_W + 0.03, TRENCH_Z),
        (+TRENCH_HALF_W - 0.03, TRENCH_Z),
        (+TRENCH_HALF_W, BODY_H),
        (+GROOVE_Y - GROOVE_HALF_W, BODY_H),
        (+GROOVE_Y - GROOVE_HALF_W + 0.015, GROOVE_Z),
        (+GROOVE_Y + GROOVE_HALF_W - 0.015, GROOVE_Z),
        (+GROOVE_Y + GROOVE_HALF_W, BODY_H),
        (+hd - CHAMFER, BODY_H),
        (+hd, BODY_H - CHAMFER),
    ]

    _add_extruded_band_profile_x(bm, top_profile, -hw, +hw, z_base=0.0, mat_idx=0)

    # Low-poly interlocking side tabs on +X and +Y edges
    add_box(bm, center=(hw + 0.06, -1.35, 0.34), size=(0.14, 0.42, 0.38), mat_idx=0)
    add_box(bm, center=(hw + 0.06, +1.35, 0.34), size=(0.14, 0.42, 0.38), mat_idx=0)
    add_box(bm, center=(-1.90, hd + 0.06, 0.34), size=(0.42, 0.14, 0.38), mat_idx=0)
    add_box(bm, center=(+1.90, hd + 0.06, 0.34), size=(0.42, 0.14, 0.38), mat_idx=0)

    # Thin flush red/blue power bus stripes on top surface
    stripe_x0 = -3.72
    stripe_x1 = +3.72
    stripe_hw = 0.022
    stripe_z = BODY_H + 0.0025
    stripes = (
        (+2.44, 1),  # Top positive (red)
        (+1.68, 2),  # Top negative (blue)
        (-1.68, 1),  # Bottom positive (red)
        (-2.44, 2),  # Bottom negative (blue)
    )
    for sy, mat_idx in stripes:
        add_quad(
            bm,
            (stripe_x0, sy - stripe_hw, stripe_z),
            (stripe_x1, sy - stripe_hw, stripe_z),
            (stripe_x1, sy + stripe_hw, stripe_z),
            (stripe_x0, sy + stripe_hw, stripe_z),
            mat_idx=mat_idx,
        )

    create_mesh_object(
        "breadboard_body",
        bm,
        materials=(mat_plastic, mat_red, mat_blue),
        smooth_angle_deg=None,
        extras={"role": "breadboard_body", "points": 400, "pitch_cm": PITCH},
    )


def _add_hole_socket(bm: bmesh.types.BMesh, x: float, y: float) -> None:
    """Add a 10-triangle recessed hole funnel (bevel ring + dark bottom, no Booleans)."""
    oh = HOLE_OUTER_HALF
    ih = HOLE_INNER_HALF
    oz = HOLE_OUTER_Z
    iz = HOLE_INNER_Z

    o0 = bm.verts.new((x - oh, y - oh, oz))
    o1 = bm.verts.new((x + oh, y - oh, oz))
    o2 = bm.verts.new((x + oh, y + oh, oz))
    o3 = bm.verts.new((x - oh, y + oh, oz))

    i0 = bm.verts.new((x - ih, y - ih, iz))
    i1 = bm.verts.new((x + ih, y - ih, iz))
    i2 = bm.verts.new((x + ih, y + ih, iz))
    i3 = bm.verts.new((x - ih, y + ih, iz))

    for quad in ((o0, o1, i1, i0), (o1, o2, i2, i1), (o2, o3, i3, i2), (o3, o0, i0, i3)):
        f = bm.faces.new(quad)
        f.material_index = 0

    f_bot = bm.faces.new((i0, i1, i2, i3))
    f_bot.material_index = 1


def _build_holes_and_empties(mat_bevel, mat_dark) -> None:
    bm = bmesh.new()

    # Terminal strips: rows A-E (top) and F-J (bottom), columns 1..30
    for half_name, rows in (("top", MAIN_TOP_ROWS), ("bot", MAIN_BOT_ROWS)):
        for row_label, row_mult in rows:
            y = row_mult * PITCH
            for col in range(1, 31):
                x = main_col_x(col)
                _add_hole_socket(bm, x, y)
                create_empty(
                    name=f"hole_{row_label}{col}",
                    location=(x, y, BODY_H),
                    display_size=0.06,
                    extras={
                        "type": "terminal",
                        "row": row_label,
                        "col": col,
                        "net": f"col_{col}_{half_name}",
                    },
                )

    # Power rails: 4 rails × 25 holes
    for rail_prefix, ry, polarity in POWER_RAILS:
        for idx in range(1, 26):
            rx = power_hole_x(idx)
            _add_hole_socket(bm, rx, ry)
            create_empty(
                name=f"{rail_prefix}_{idx}",
                location=(rx, ry, BODY_H),
                display_size=0.06,
                extras={
                    "type": "power_rail",
                    "rail": rail_prefix,
                    "polarity": polarity,
                    "index": idx,
                    "net": rail_prefix,
                },
            )

    create_mesh_object(
        "breadboard_holes",
        bm,
        materials=(mat_bevel, mat_dark),
        smooth_angle_deg=None,
        extras={"role": "breadboard_holes", "hole_count": 400},
    )


def _add_u_channel(
    bm: bmesh.types.BMesh,
    center_x: float,
    center_y: float,
    length: float,
    along_x: bool,
    mat_idx: int = 0,
) -> None:
    """Add a lightweight low-poly U-channel metallic bus strip for X-ray view."""
    h = RAIL_Z_TOP - RAIL_Z_BOT
    zc = (RAIL_Z_TOP + RAIL_Z_BOT) * 0.5
    wall = RAIL_WALL
    hw = RAIL_HALF_W

    if along_x:
        # Bottom spine
        add_box(bm, (center_x, center_y, RAIL_Z_BOT + wall * 0.5), (length, hw * 2.0, wall), mat_idx)
        # Two spring walls along X
        add_box(bm, (center_x, center_y - hw + wall * 0.5, zc), (length, wall, h), mat_idx)
        add_box(bm, (center_x, center_y + hw - wall * 0.5, zc), (length, wall, h), mat_idx)
    else:
        # Bottom spine
        add_box(bm, (center_x, center_y, RAIL_Z_BOT + wall * 0.5), (hw * 2.0, length, wall), mat_idx)
        # Two spring walls along Y
        add_box(bm, (center_x - hw + wall * 0.5, center_y, zc), (wall, length, h), mat_idx)
        add_box(bm, (center_x + hw - wall * 0.5, center_y, zc), (wall, length, h), mat_idx)


def _build_internal_rails(mat_metal) -> None:
    bm = bmesh.new()

    # 60 terminal strips (5-hole vertical buses, A-E and F-J for cols 1..30)
    term_len = 4.0 * PITCH + 0.14
    for col in range(1, 31):
        x = main_col_x(col)
        _add_u_channel(bm, x, +3.5 * PITCH, term_len, along_x=False, mat_idx=0)
        _add_u_channel(bm, x, -3.5 * PITCH, term_len, along_x=False, mat_idx=0)

    # 4 horizontal power rail buses (spanning all 25 holes including 4 group gaps)
    power_len = 28.0 * PITCH + 0.14
    for _, ry, _ in POWER_RAILS:
        _add_u_channel(bm, 0.0, ry, power_len, along_x=True, mat_idx=0)

    create_mesh_object(
        "breadboard_rails",
        bm,
        materials=mat_metal,
        smooth_angle_deg=None,
        extras={"role": "breadboard_rails", "purpose": "xray_internal_buses"},
    )


def main() -> None:
    reset_scene()

    mat_plastic = make_material("bb_plastic", "#ECEBE4", roughness=0.42, specular=0.45)
    mat_red = make_material("bb_stripe_red", "#D63031", roughness=0.45)
    mat_blue = make_material("bb_stripe_blue", "#2471A3", roughness=0.45)
    mat_hole_bevel = make_material("bb_hole_bevel", "#C6C4BC", roughness=0.55)
    mat_hole_dark = make_material("bb_hole_dark", "#151518", roughness=0.85, specular=0.1)
    mat_metal = make_material("bb_metal_rail", "#C9CDD2", metallic=0.92, roughness=0.28)

    _build_body(mat_plastic, mat_red, mat_blue)
    _build_holes_and_empties(mat_hole_bevel, mat_hole_dark)
    _build_internal_rails(mat_metal)

    apply_transforms_and_export("breadboard_400.glb")


if __name__ == "__main__":
    main()
