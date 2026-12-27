"""Generate a low-poly 8-LED WS2812B NeoPixel stick -> assets/models/neopixel_8.glb.

Origin (0, 0, 0) lies strictly on the breadboard entry plane (Z = 0).
3 pins in a row along X with step = 1 * PITCH (0.254 cm):
    leg_vcc at (-0.254, 0, 0)
    leg_din at (0.0,    0, 0)
    leg_gnd at (+0.254, 0, 0)

8 separate LED lens meshes named led_0 .. led_7, each with its own material
slot so Three.js can color and attach glow independently per pixel.

Run headless:
    blender --background --python blender_scripts/gen_neopixel.py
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

PCB_Z = 0.56
PCB_W = 5.40
PCB_D = 1.04
PCB_T = 0.16
LED_COUNT = 8
LED_SPACING = 0.635  # 2.5 * PITCH


def _build_pcb(mat_pcb, mat_frame, mat_metal, mat_black) -> None:
    bm = bmesh.new()

    # 3 header pins entering breadboard
    for lx in (-PITCH, 0.0, +PITCH):
        add_box(bm, center=(lx, 0.0, 0.18), size=(0.064, 0.064, 0.90), mat_idx=2)

    # Black plastic header shroud
    add_box(bm, center=(0.0, 0.0, 0.30), size=(3 * PITCH + 0.06, 0.25, 0.24), mat_idx=3)

    # Black PCB stick above header pins
    add_box(bm, center=(0.0, 0.0, PCB_Z + PCB_T * 0.5), size=(PCB_W, PCB_D, PCB_T), mat_idx=0)

    # 8 white 5050 SMD frames along X
    start_x = -0.5 * (LED_COUNT - 1) * LED_SPACING
    top_z = PCB_Z + PCB_T
    for i in range(LED_COUNT):
        cx = start_x + i * LED_SPACING
        add_box(bm, center=(cx, 0.0, top_z + 0.06), size=(0.50, 0.50, 0.12), mat_idx=1)

    # Small gold mounting/label pads at the two ends
    for px in (-PCB_W * 0.5 + 0.16, +PCB_W * 0.5 - 0.16):
        add_cylinder(bm, (px, 0.0, top_z - 0.01), (px, 0.0, top_z + 0.02), radius=0.09, segments=10, mat_idx=2)

    create_mesh_object(
        "neopixel_pcb",
        bm,
        materials=(mat_pcb, mat_frame, mat_metal, mat_black),
        smooth_angle_deg=25,
        extras={"role": "neopixel_pcb", "led_count": LED_COUNT},
    )


def _build_leds() -> None:
    start_x = -0.5 * (LED_COUNT - 1) * LED_SPACING
    lens_z = PCB_Z + PCB_T + 0.12
    for i in range(LED_COUNT):
        cx = start_x + i * LED_SPACING
        bm = bmesh.new()
        add_cylinder(
            bm,
            (0.0, 0.0, 0.0),
            (0.0, 0.0, 0.045),
            radius=0.18,
            segments=12,
            mat_idx=0,
        )
        mat_led = make_material(f"neopixel_led_mat_{i}", "#E2E8F0", roughness=0.22)
        obj = create_mesh_object(
            f"led_{i}",
            bm,
            materials=(mat_led,),
            smooth_angle_deg=45,
            extras={"role": "neopixel_pixel", "index": i},
        )
        obj.location = (cx, 0.0, lens_z)


def main() -> None:
    reset_scene()

    mat_pcb = make_material("neo_pcb_black", "#111827", roughness=0.45)
    mat_frame = make_material("neo_smd_white", "#F8FAFC", roughness=0.38)
    mat_metal = make_material("neo_metal", "#CBD5E1", metallic=0.92, roughness=0.24)
    mat_black = make_material("neo_header_black", "#1F2937", roughness=0.62)

    _build_pcb(mat_pcb, mat_frame, mat_metal, mat_black)
    _build_leds()

    create_empty("leg_vcc", (-PITCH, 0.0, 0.0), display_size=0.06, extras={"pin": "vcc"})
    create_empty("leg_din", (0.0, 0.0, 0.0), display_size=0.06, extras={"pin": "din"})
    create_empty("leg_gnd", (+PITCH, 0.0, 0.0), display_size=0.06, extras={"pin": "gnd"})

    apply_transforms_and_export("neopixel_8.glb")


if __name__ == "__main__":
    main()
