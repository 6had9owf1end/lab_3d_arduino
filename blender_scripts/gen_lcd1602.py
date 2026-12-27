"""Generate a low-poly LCD 1602 I2C display module -> assets/models/lcd_1602.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
4 pins in a row along X with step = 1 * PITCH (0.254 cm):
    leg_gnd at (-1.5 * PITCH, 0, 0)
    leg_vcc at (-0.5 * PITCH, 0, 0)
    leg_sda at (+0.5 * PITCH, 0, 0)
    leg_scl at (+1.5 * PITCH, 0, 0)

Separate flat mesh lcd_screen has an exact 0..1 UVMap so Three.js can bind a
2x16 CanvasTexture directly onto the screen.

Run headless:
    blender --background --python blender_scripts/gen_lcd1602.py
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
    ("leg_gnd", -1.5 * PITCH, {"terminal": "gnd"}),
    ("leg_vcc", -0.5 * PITCH, {"terminal": "vcc"}),
    ("leg_sda", +0.5 * PITCH, {"terminal": "sda"}),
    ("leg_scl", +1.5 * PITCH, {"terminal": "scl"}),
)

PCB_W = 8.00
PCB_D = 3.60
PCB_T = 0.16
PCB_Z = 0.62
PCB_TOP_Z = PCB_Z + PCB_T * 0.5
PCB_CENTER_Y = 0.0

BEZEL_W = 7.12
BEZEL_D = 2.52
BEZEL_H = 0.64
WIN_W = 6.45
WIN_D = 1.60


def _build_body(mat_green, mat_bezel, mat_black, mat_metal, mat_gold, mat_pot_blue) -> None:
    bm = bmesh.new()

    # 4 metallic I2C pins entering breadboard
    for _, lx, _ in LEG_SPECS:
        add_box(bm, center=(lx, 0.0, -0.02), size=(0.064, 0.064, 0.68), mat_idx=3)

    # Black 4-pin header block
    add_box(bm, center=(0.0, 0.0, 0.18), size=(4 * PITCH + 0.06, 0.25, 0.24), mat_idx=2)

    # Compact I2C backpack board underneath main LCD PCB
    add_box(bm, center=(0.0, 0.0, 0.42), size=(4.10, 1.85, 0.22), mat_idx=2)
    # Tiny blue contrast trimmer on side of backpack
    add_box(bm, center=(-1.55, 0.0, 0.40), size=(0.48, 0.48, 0.28), mat_idx=5)

    # Green main LCD PCB
    add_box(bm, center=(0.0, PCB_CENTER_Y, PCB_Z), size=(PCB_W, PCB_D, PCB_T), mat_idx=0)

    # 4 golden corner mounting pads
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            add_cylinder(
                bm,
                (sx * 3.74, PCB_CENTER_Y + sy * 1.54, PCB_TOP_Z - 0.01),
                (sx * 3.74, PCB_CENTER_Y + sy * 1.54, PCB_TOP_Z + 0.018),
                radius=0.16,
                segments=12,
                mat_idx=4,
            )

    # Dark bezel perimeter built from 4 bars (zero Boolean)
    bezel_z = PCB_TOP_Z + BEZEL_H * 0.5
    bar_x = (BEZEL_W - WIN_W) * 0.5
    bar_y = (BEZEL_D - WIN_D) * 0.5
    # Left & right vertical bezel walls
    add_box(bm, center=(-(WIN_W * 0.5 + bar_x * 0.5), PCB_CENTER_Y, bezel_z), size=(bar_x, BEZEL_D, BEZEL_H), mat_idx=1)
    add_box(bm, center=(+(WIN_W * 0.5 + bar_x * 0.5), PCB_CENTER_Y, bezel_z), size=(bar_x, BEZEL_D, BEZEL_H), mat_idx=1)
    # Top & bottom horizontal bezel walls
    add_box(bm, center=(0.0, PCB_CENTER_Y + (WIN_D * 0.5 + bar_y * 0.5), bezel_z), size=(WIN_W, bar_y, BEZEL_H), mat_idx=1)
    add_box(bm, center=(0.0, PCB_CENTER_Y - (WIN_D * 0.5 + bar_y * 0.5), bezel_z), size=(WIN_W, bar_y, BEZEL_H), mat_idx=1)

    create_mesh_object(
        "lcd_body",
        bm,
        materials=(mat_green, mat_bezel, mat_black, mat_metal, mat_gold, mat_pot_blue),
        smooth_angle_deg=None,
        extras={"role": "lcd_body", "model": "LCD1602_I2C"},
    )


def _build_screen(mat_screen) -> None:
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    hw = WIN_W * 0.5
    hd = WIN_D * 0.5
    screen_z = PCB_TOP_Z + BEZEL_H - 0.14

    # Single quad facing +Z (Three.js +Y) with explicit 0..1 UVs
    v_bl = bm.verts.new((-hw, PCB_CENTER_Y - hd, screen_z))
    v_br = bm.verts.new((+hw, PCB_CENTER_Y - hd, screen_z))
    v_tr = bm.verts.new((+hw, PCB_CENTER_Y + hd, screen_z))
    v_tl = bm.verts.new((-hw, PCB_CENTER_Y + hd, screen_z))

    face = bm.faces.new((v_bl, v_br, v_tr, v_tl))
    face.material_index = 0
    uvs = ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv

    create_mesh_object(
        "lcd_screen",
        bm,
        materials=mat_screen,
        smooth_angle_deg=None,
        extras={"role": "lcd_screen", "rows": 2, "cols": 16},
    )


def main() -> None:
    reset_scene()

    mat_green = make_material("lcd_pcb_green", "#15803D", roughness=0.45)
    mat_bezel = make_material("lcd_bezel_dark", "#18181B", roughness=0.48)
    mat_black = make_material("lcd_black", "#111827", roughness=0.58)
    mat_metal = make_material("lcd_metal", "#CFD4DA", metallic=0.92, roughness=0.24)
    mat_gold = make_material("lcd_pad_gold", "#EAB308", metallic=0.90, roughness=0.26)
    mat_pot_blue = make_material("lcd_pot_blue", "#2563EB", roughness=0.42)
    mat_screen = make_material(
        "lcd_screen_mat",
        "#4ADE80",
        roughness=0.42,
        emission_color="#22C55E",
        emission_strength=0.18,
    )

    _build_body(mat_green, mat_bezel, mat_black, mat_metal, mat_gold, mat_pot_blue)
    _build_screen(mat_screen)

    for name, lx, extras in LEG_SPECS:
        create_empty(name, (lx, 0.0, 0.0), display_size=0.06, extras=extras)

    apply_transforms_and_export("lcd_1602.glb")


if __name__ == "__main__":
    main()
