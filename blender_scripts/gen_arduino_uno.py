"""Generate a stylized low-poly Arduino Uno R3 -> assets/models/arduino_uno.glb.

Run headless:
    blender --background --python blender_scripts/gen_arduino_uno.py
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
    add_extruded_polygon_z,
    add_quad,
    apply_transforms_and_export,
    create_empty,
    create_mesh_object,
    make_material,
    reset_scene,
)

# Arduino Uno R3 dimensions in cm (1 BU = 1 cm)
PCB_W = 6.86
PCB_D = 5.34
PCB_H = 0.16
HEADER_H = 0.85
HEADER_W = 0.254
PIN_TOP_Z = PCB_H + HEADER_H

OFFSET_X = -PCB_W * 0.5
OFFSET_Y = -PCB_D * 0.5


def board_xy(x_local: float, y_local: float) -> tuple[float, float]:
    """Convert Uno bottom-left local coords (0..6.86, 0..5.34) to centered scene XY."""
    return (OFFSET_X + x_local, OFFSET_Y + y_local)


def _add_ring_pad(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    z: float,
    r_inner: float,
    r_outer: float,
    segments: int = 12,
    mat_idx: int = 2,
) -> None:
    """Add a flat annular brass mounting pad ring on the PCB surface (no Booleans)."""
    for i in range(segments):
        a0 = (2.0 * math.pi * i) / segments
        a1 = (2.0 * math.pi * (i + 1)) / segments
        p0 = (cx + r_inner * math.cos(a0), cy + r_inner * math.sin(a0), z)
        p1 = (cx + r_outer * math.cos(a0), cy + r_outer * math.sin(a0), z)
        p2 = (cx + r_outer * math.cos(a1), cy + r_outer * math.sin(a1), z)
        p3 = (cx + r_inner * math.cos(a1), cy + r_inner * math.sin(a1), z)
        add_quad(bm, p0, p1, p2, p3, mat_idx=mat_idx)


def _build_pcb(mat_teal, mat_silk, mat_copper) -> None:
    bm = bmesh.new()

    outline_local = [
        (0.0, 0.0),
        (6.604, 0.0),
        (6.86, 0.254),
        (6.86, 3.785),
        (6.604, 4.039),
        (6.604, 5.086),
        (6.350, 5.34),
        (0.0, 5.34),
    ]
    outline_xy = [board_xy(x, y) for x, y in outline_local]
    add_extruded_polygon_z(bm, outline_xy, 0.0, PCB_H, mat_idx=0)

    # Stylized silkscreen accents (header strips & board label block)
    silk_z = PCB_H + 0.0025
    silk_strips = (
        (5.588, 4.86, 1.90, 0.04),
        (3.150, 4.86, 2.60, 0.04),
        (5.842, 0.48, 1.60, 0.04),
        (3.810, 0.48, 2.10, 0.04),
        (4.10, 3.10, 2.20, 0.55),  # UNO branding badge
    )
    for lx, ly, w, h in silk_strips:
        cx, cy = board_xy(lx, ly)
        add_quad(
            bm,
            (cx - w * 0.5, cy - h * 0.5, silk_z),
            (cx + w * 0.5, cy - h * 0.5, silk_z),
            (cx + w * 0.5, cy + h * 0.5, silk_z),
            (cx - w * 0.5, cy + h * 0.5, silk_z),
            mat_idx=1,
        )

    # 4 brass mounting hole pads (flat rings, zero Booleans)
    mount_holes = (
        (1.40, 0.25),
        (1.52, 5.08),
        (6.60, 0.76),
        (6.60, 3.56),
    )
    for lx, ly in mount_holes:
        cx, cy = board_xy(lx, ly)
        _add_ring_pad(bm, cx, cy, PCB_H + 0.003, r_inner=0.14, r_outer=0.23, segments=12, mat_idx=2)

    create_mesh_object(
        "arduino_pcb",
        bm,
        materials=(mat_teal, mat_silk, mat_copper),
        smooth_angle_deg=None,
        extras={"role": "arduino_pcb", "width_cm": PCB_W, "depth_cm": PCB_D},
    )


def _add_socket_opening(bm: bmesh.types.BMesh, x: float, y: float, z: float, mat_idx: int = 1) -> None:
    hs = 0.062
    add_quad(
        bm,
        (x - hs, y - hs, z),
        (x + hs, y - hs, z),
        (x + hs, y + hs, z),
        (x - hs, y + hs, z),
        mat_idx=mat_idx,
    )


def _add_header_block(
    bm: bmesh.types.BMesh,
    pin_positions_local: list[tuple[float, float, str | None]],
) -> None:
    """Build a black female header housing with recessed socket squares and Empties."""
    xs = [p[0] for p in pin_positions_local]
    ys = [p[1] for p in pin_positions_local]
    x_min, x_max = min(xs), max(xs)
    y_min, y_max = min(ys), max(ys)

    cx, cy = board_xy((x_min + x_max) * 0.5, (y_min + y_max) * 0.5)
    length = (x_max - x_min) + PITCH
    depth = HEADER_W

    add_box(
        bm,
        center=(cx, cy, PCB_H + HEADER_H * 0.5),
        size=(length, depth, HEADER_H),
        mat_idx=0,
        bevel=0.012,
        bevel_segments=1,
    )

    for lx, ly, pin_name in pin_positions_local:
        px, py = board_xy(lx, ly)
        _add_socket_opening(bm, px, py, PIN_TOP_Z + 0.002, mat_idx=1)
        if pin_name is not None:
            create_empty(
                name=pin_name,
                location=(px, py, PIN_TOP_Z),
                display_size=0.07,
                extras={"pin_name": pin_name},
            )


def _add_icsp_header(bm: bmesh.types.BMesh, center_local: tuple[float, float]) -> None:
    """Add a 2x3 male ICSP header (black base + 6 metallic pins)."""
    cx, cy = board_xy(*center_local)
    base_h = 0.25
    add_box(bm, (cx, cy, PCB_H + base_h * 0.5), (PITCH * 2.0, PITCH * 3.0, base_h), mat_idx=0)
    for ix in (-0.5, 0.5):
        for iy in (-1.0, 0.0, 1.0):
            px = cx + ix * PITCH
            py = cy + iy * PITCH
            add_box(bm, (px, py, PCB_H + base_h + 0.30), (0.064, 0.064, 0.60), mat_idx=2)


def _build_headers_and_pins(mat_header, mat_hole_dark, mat_metal_pin) -> None:
    bm = bmesh.new()

    # Top-right 8-pin header: D0 (rightmost) .. D7
    y_top = 5.08
    top_right = [
        (6.477 - i * PITCH, y_top, f"pin_D{i}")
        for i in range(8)
    ]
    _add_header_block(bm, top_right)

    # Top-left 10-pin header: D8 .. D13, GND_1, AREF, SDA, SCL
    top_left_names = [
        "pin_D8",
        "pin_D9",
        "pin_D10",
        "pin_D11",
        "pin_D12",
        "pin_D13",
        "pin_GND_1",
        None,  # AREF
        None,  # SDA
        None,  # SCL
    ]
    top_left = [
        (4.293 - i * PITCH, y_top, name)
        for i, name in enumerate(top_left_names)
    ]
    _add_header_block(bm, top_left)

    # Bottom-right 6-pin header: A0 .. A5
    y_bot = 0.254
    bot_right = [
        (5.207 + i * PITCH, y_bot, f"pin_A{i}")
        for i in range(6)
    ]
    _add_header_block(bm, bot_right)

    # Bottom-left 8-pin power header: NC, IOREF, RESET, 3V3, 5V, GND_2, GND_3, VIN
    bot_left_names = [
        None,  # NC
        None,  # IOREF
        None,  # RESET
        "pin_3V3",
        "pin_5V",
        "pin_GND_2",
        "pin_GND_3",
        "pin_VIN",
    ]
    bot_left = [
        (2.921 + i * PITCH, y_bot, name)
        for i, name in enumerate(bot_left_names)
    ]
    _add_header_block(bm, bot_left)

    # Two standard 2x3 male ICSP headers
    _add_icsp_header(bm, (6.36, 2.75))
    _add_icsp_header(bm, (1.68, 4.28))

    create_mesh_object(
        "arduino_headers",
        bm,
        materials=(mat_header, mat_hole_dark, mat_metal_pin),
        smooth_angle_deg=None,
        extras={"role": "arduino_headers"},
    )


def _build_components(
    mat_ic_black,
    mat_metal_silver,
    mat_usb_tongue,
    mat_btn_cap,
    mat_cap_dark,
    mat_led_txrx,
    mat_hole_dark,
) -> None:
    bm = bmesh.new()

    # 1. USB-B connector (overhangs left PCB edge)
    usb_cx, usb_cy = board_xy(0.20, 3.80)
    usb_h = 1.08
    add_box(bm, (usb_cx, usb_cy, PCB_H + usb_h * 0.5), (1.60, 1.20, usb_h), mat_idx=1, bevel=0.04)
    # Recessed dark front cavity & white tongue (CCW viewed from -X -> normal -X)
    usb_front_x = usb_cx - 0.802
    add_quad(
        bm,
        (usb_front_x, usb_cy - 0.40, PCB_H + 0.16),
        (usb_front_x, usb_cy - 0.40, PCB_H + 0.90),
        (usb_front_x, usb_cy + 0.40, PCB_H + 0.90),
        (usb_front_x, usb_cy + 0.40, PCB_H + 0.16),
        mat_idx=6,
    )
    add_box(bm, (usb_cx - 0.68, usb_cy, PCB_H + 0.54), (0.24, 0.42, 0.22), mat_idx=2)

    # 2. DC Barrel Jack (bottom-left)
    dc_cx, dc_cy = board_xy(0.54, 0.77)
    dc_h = 1.10
    add_box(bm, (dc_cx, dc_cy, PCB_H + dc_h * 0.5), (1.44, 0.90, dc_h), mat_idx=0, bevel=0.03)
    # Front cylindrical collar + inner dark opening + center pin
    dc_front_x = dc_cx - 0.72
    add_cylinder(
        bm,
        (dc_front_x - 0.04, dc_cy, PCB_H + 0.64),
        (dc_front_x + 0.02, dc_cy, PCB_H + 0.64),
        radius=0.33,
        segments=12,
        mat_idx=0,
    )
    add_cylinder(
        bm,
        (dc_front_x - 0.045, dc_cy, PCB_H + 0.64),
        (dc_front_x - 0.035, dc_cy, PCB_H + 0.64),
        radius=0.25,
        segments=12,
        mat_idx=6,
    )
    add_cylinder(
        bm,
        (dc_front_x - 0.048, dc_cy, PCB_H + 0.64),
        (dc_front_x + 0.02, dc_cy, PCB_H + 0.64),
        radius=0.08,
        segments=8,
        mat_idx=1,
    )

    # 3. ATmega328P DIP-28 chip + socket + 28 metallic legs
    mcu_lx, mcu_ly = 4.63, 1.56
    mcu_cx, mcu_cy = board_xy(mcu_lx, mcu_ly)
    # DIP socket
    add_box(bm, (mcu_cx, mcu_cy, PCB_H + 0.14), (3.62, 0.96, 0.28), mat_idx=0, bevel=0.015)
    # IC package
    add_box(bm, (mcu_cx, mcu_cy, PCB_H + 0.42), (3.50, 0.68, 0.30), mat_idx=0, bevel=0.02)
    # Pin-1 notch indicator on -X end
    add_cylinder(
        bm,
        (mcu_cx - 1.72, mcu_cy, PCB_H + 0.56),
        (mcu_cx - 1.72, mcu_cy, PCB_H + 0.58),
        radius=0.10,
        segments=8,
        mat_idx=2,
    )
    # 28 legs (14 per side, spaced by PITCH)
    for i in range(14):
        leg_x = mcu_cx + (i - 6.5) * PITCH
        for side in (-1.0, 1.0):
            leg_y = mcu_cy + side * 0.40
            add_box(bm, (leg_x, leg_y, PCB_H + 0.22), (0.08, 0.08, 0.34), mat_idx=1)

    # 4. Reset tactile switch (top-left)
    rst_cx, rst_cy = board_xy(0.60, 4.82)
    add_box(bm, (rst_cx, rst_cy, PCB_H + 0.12), (0.58, 0.42, 0.24), mat_idx=1, bevel=0.015)
    add_cylinder(
        bm,
        (rst_cx, rst_cy, PCB_H + 0.24),
        (rst_cx, rst_cy, PCB_H + 0.38),
        radius=0.14,
        segments=10,
        mat_idx=3,
    )

    # 5. Electrolytic capacitors (2 cylindrical cans)
    for lx, ly in ((1.85, 0.78), (2.40, 0.78)):
        ccx, ccy = board_xy(lx, ly)
        add_cylinder(
            bm,
            (ccx, ccy, PCB_H),
            (ccx, ccy, PCB_H + 0.62),
            radius=0.22,
            segments=12,
            mat_idx=4,
        )
        add_cylinder(
            bm,
            (ccx, ccy, PCB_H + 0.61),
            (ccx, ccy, PCB_H + 0.63),
            radius=0.20,
            segments=12,
            mat_idx=1,
        )

    # 6. SOT-223 voltage regulator
    reg_cx, reg_cy = board_xy(1.55, 1.65)
    add_box(bm, (reg_cx, reg_cy, PCB_H + 0.09), (0.64, 0.36, 0.18), mat_idx=0, bevel=0.01)
    add_box(bm, (reg_cx, reg_cy + 0.22, PCB_H + 0.03), (0.34, 0.14, 0.06), mat_idx=1)

    # 7. ATmega16U2 USB-to-Serial QFP chip
    u2_cx, u2_cy = board_xy(1.68, 3.45)
    add_box(bm, (u2_cx, u2_cy, PCB_H + 0.06), (0.50, 0.50, 0.12), mat_idx=0, bevel=0.01)
    add_box(bm, (u2_cx, u2_cy, PCB_H + 0.02), (0.64, 0.64, 0.04), mat_idx=1)

    # 8. 16 MHz ceramic resonator / crystal can
    xt_cx, xt_cy = board_xy(2.35, 2.55)
    add_box(bm, (xt_cx, xt_cy, PCB_H + 0.12), (0.86, 0.34, 0.24), mat_idx=1, bevel=0.04)

    # 9. Static TX / RX SMD LEDs (decorative) + solder bases for LED_ON & LED_L
    for lx, ly in ((2.65, 3.25), (2.65, 3.55)):
        cx, cy = board_xy(lx, ly)
        add_box(bm, (cx, cy, PCB_H + 0.04), (0.20, 0.12, 0.08), mat_idx=5)

    for lx, ly in ((5.55, 3.85), (2.65, 3.85)):
        cx, cy = board_xy(lx, ly)
        add_box(bm, (cx, cy, PCB_H + 0.015), (0.28, 0.16, 0.03), mat_idx=1)

    create_mesh_object(
        "arduino_components",
        bm,
        materials=(
            mat_ic_black,
            mat_metal_silver,
            mat_usb_tongue,
            mat_btn_cap,
            mat_cap_dark,
            mat_led_txrx,
            mat_hole_dark,
        ),
        smooth_angle_deg=38,
        extras={"role": "arduino_components"},
    )


def _build_indicator_led(
    name: str,
    local_xy: tuple[float, float],
    material,
    extras: dict,
) -> None:
    bm = bmesh.new()
    cx, cy = board_xy(*local_xy)
    add_box(
        bm,
        center=(cx, cy, PCB_H + 0.07),
        size=(0.22, 0.14, 0.10),
        mat_idx=0,
        bevel=0.015,
        bevel_segments=1,
    )
    create_mesh_object(name, bm, materials=material, smooth_angle_deg=35, extras=extras)


def main() -> None:
    reset_scene()

    mat_pcb_teal = make_material("uno_pcb_teal", "#00878F", roughness=0.38, specular=0.55)
    mat_silk = make_material("uno_silkscreen", "#F2F4F4", roughness=0.50)
    mat_copper = make_material("uno_copper_pad", "#D4AF37", metallic=0.90, roughness=0.30)

    mat_header = make_material("uno_header_black", "#1A1A1E", roughness=0.55)
    mat_hole_dark = make_material("uno_socket_dark", "#0A0A0C", roughness=0.90, specular=0.1)
    mat_metal_pin = make_material("uno_metal_pin", "#D2D6DC", metallic=0.92, roughness=0.25)

    mat_ic_black = make_material("uno_ic_black", "#1C1C20", roughness=0.48)
    mat_metal_silver = make_material("uno_metal_silver", "#C8CDD4", metallic=0.92, roughness=0.25)
    mat_usb_tongue = make_material("uno_usb_tongue", "#E5E7EB", roughness=0.45)
    mat_btn_cap = make_material("uno_reset_btn", "#E03A3E", roughness=0.38)
    mat_cap_dark = make_material("uno_capacitor_dark", "#222630", roughness=0.40)
    mat_led_txrx = make_material("uno_led_txrx", "#B8860B", roughness=0.25)

    # Separate controllable LED materials (for Three.js emissive toggling)
    mat_led_on = make_material(
        "mat_LED_ON",
        "#2ECC71",
        roughness=0.20,
        emission_color="#2ECC71",
        emission_strength=1.5,
    )
    mat_led_l = make_material(
        "mat_LED_L",
        "#F39C12",
        roughness=0.20,
        emission_color="#FFA500",
        emission_strength=0.0,
    )

    _build_pcb(mat_pcb_teal, mat_silk, mat_copper)
    _build_headers_and_pins(mat_header, mat_hole_dark, mat_metal_pin)
    _build_components(
        mat_ic_black,
        mat_metal_silver,
        mat_usb_tongue,
        mat_btn_cap,
        mat_cap_dark,
        mat_led_txrx,
        mat_hole_dark,
    )

    _build_indicator_led(
        "LED_ON",
        (5.55, 3.85),
        mat_led_on,
        extras={"led_role": "power", "default_on": True},
    )
    _build_indicator_led(
        "LED_L",
        (2.65, 3.85),
        mat_led_l,
        extras={"led_role": "builtin_pin13", "pin": "D13", "default_on": False},
    )

    apply_transforms_and_export("arduino_uno.glb")


if __name__ == "__main__":
    main()
