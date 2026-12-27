"""Shared utilities and constants for parametric Arduino simulator models (bpy).

Unit convention:
    1 Blender unit = 1 cm (scene unit system = NONE, scale_length = 1.0).
    Standard pin/hole grid pitch: PITCH = 0.254 (2.54 mm).

Compatible with Blender 3.6 LTS through Blender 4.3+.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Iterable, Mapping, Sequence

import bmesh
import bpy
from mathutils import Matrix, Vector

PITCH: float = 0.254  # 2.54 mm in centimeters (1 BU = 1 cm)
PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent
MODELS_DIR: Path = PROJECT_ROOT / "assets" / "models"


def _srgb_channel_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_rgba(hex_color: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    """Convert an sRGB hex string like '#ECEBE4' to linear RGBA for Blender."""
    value = hex_color.lstrip("#")
    if len(value) != 6:
        raise ValueError(f"Expected 6-digit hex color, got {hex_color!r}")
    r = _srgb_channel_to_linear(int(value[0:2], 16) / 255.0)
    g = _srgb_channel_to_linear(int(value[2:4], 16) / 255.0)
    b = _srgb_channel_to_linear(int(value[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def _normalize_rgba(
    color: str | Sequence[float], alpha: float = 1.0
) -> tuple[float, float, float, float]:
    if isinstance(color, str):
        return hex_to_rgba(color, alpha=alpha)
    if len(color) == 3:
        return (float(color[0]), float(color[1]), float(color[2]), float(alpha))
    if len(color) == 4:
        return (float(color[0]), float(color[1]), float(color[2]), float(color[3]))
    raise ValueError(f"Unsupported color specification: {color!r}")


def _set_input(node, names: Sequence[str], value) -> None:
    """Set the first matching input socket on a shader node (3.6 / 4.x safe)."""
    for name in names:
        sock = node.inputs.get(name)
        if sock is not None:
            sock.default_value = value
            return


def reset_scene() -> bpy.types.Scene:
    """Reset Blender to an empty scene configured for 1 BU = 1 cm."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "NONE"
    scene.unit_settings.scale_length = 1.0
    return scene


def make_material(
    name: str,
    base_color: str | Sequence[float],
    metallic: float = 0.0,
    roughness: float = 0.5,
    emission_color: str | Sequence[float] | None = None,
    emission_strength: float = 0.0,
    alpha: float = 1.0,
    specular: float = 0.5,
    clearcoat: float = 0.0,
) -> bpy.types.Material:
    """Create a Principled BSDF material compatible with Blender 3.6 and 4.x."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True

    rgba = _normalize_rgba(base_color, alpha=alpha)
    mat.diffuse_color = rgba

    nodes = mat.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nodes.new(type="ShaderNodeBsdfPrincipled")

    _set_input(bsdf, ("Base Color",), rgba)
    _set_input(bsdf, ("Metallic",), float(metallic))
    _set_input(bsdf, ("Roughness",), float(roughness))
    _set_input(bsdf, ("Specular IOR Level", "Specular"), float(specular))
    _set_input(bsdf, ("Coat Weight", "Clearcoat"), float(clearcoat))
    _set_input(bsdf, ("Alpha",), float(alpha))

    if emission_color is not None:
        em_rgba = _normalize_rgba(emission_color, alpha=1.0)
        _set_input(bsdf, ("Emission Color", "Emission"), em_rgba)
    if emission_strength > 0.0 or emission_color is not None:
        _set_input(bsdf, ("Emission Strength",), float(emission_strength))

    if alpha < 1.0:
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
        if hasattr(mat, "shadow_method"):
            mat.shadow_method = "NONE"

    return mat


def _apply_smooth_split(bm: bmesh.types.BMesh, smooth_angle_deg: float) -> None:
    """Mark faces smooth and split edges sharper than smooth_angle_deg.

    Works consistently in Blender 3.6 and 4.1+ (without removed use_auto_smooth).
    """
    threshold = math.radians(smooth_angle_deg)
    for face in bm.faces:
        face.smooth = True

    sharp_edges = []
    for edge in bm.edges:
        if len(edge.link_faces) == 2:
            if edge.calc_face_angle(0.0) > threshold:
                sharp_edges.append(edge)

    if sharp_edges:
        bmesh.ops.split_edges(bm, edges=sharp_edges)


def create_mesh_object(
    name: str,
    bm: bmesh.types.BMesh,
    materials: bpy.types.Material | Sequence[bpy.types.Material] | None = None,
    smooth_angle_deg: float | None = None,
    extras: Mapping[str, object] | None = None,
) -> bpy.types.Object:
    """Finalize a BMesh into a scene mesh object and attach materials & extras."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if smooth_angle_deg is not None:
        _apply_smooth_split(bm, smooth_angle_deg)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    if materials is not None:
        if isinstance(materials, bpy.types.Material):
            mesh.materials.append(materials)
        else:
            for mat in materials:
                mesh.materials.append(mat)

    obj = bpy.data.objects.new(name, mesh)
    obj.location = (0.0, 0.0, 0.0)
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)
    bpy.context.scene.collection.objects.link(obj)

    if extras:
        for key, value in extras.items():
            obj[key] = value

    return obj


def create_empty(
    name: str,
    location: Sequence[float],
    display_size: float = 0.08,
    extras: Mapping[str, object] | None = None,
) -> bpy.types.Object:
    """Create a plain-axes Empty anchor with identity rotation and scale."""
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = float(display_size)
    obj.location = (float(location[0]), float(location[1]), float(location[2]))
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)
    bpy.context.scene.collection.objects.link(obj)

    if extras:
        for key, value in extras.items():
            obj[key] = value

    return obj


def add_quad(
    bm: bmesh.types.BMesh,
    p0: Sequence[float],
    p1: Sequence[float],
    p2: Sequence[float],
    p3: Sequence[float],
    mat_idx: int = 0,
) -> bmesh.types.BMFace:
    """Add a single quad face from 4 corner coordinates."""
    verts = [bm.verts.new(p) for p in (p0, p1, p2, p3)]
    face = bm.faces.new(verts)
    face.material_index = mat_idx
    return face


def add_box(
    bm: bmesh.types.BMesh,
    center: Sequence[float],
    size: Sequence[float],
    mat_idx: int = 0,
    bevel: float = 0.0,
    bevel_segments: int = 1,
) -> list[bmesh.types.BMFace]:
    """Add an axis-aligned box with optional edge bevel/chamfer."""
    cx, cy, cz = float(center[0]), float(center[1]), float(center[2])
    sx, sy, sz = float(size[0]), float(size[1]), float(size[2])
    mat = Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1.0))

    res = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = res["verts"]
    vert_set = set(verts)

    faces = [f for f in bm.faces if all(v in vert_set for v in f.verts)]
    for face in faces:
        face.material_index = mat_idx

    if bevel > 0.0:
        edges = [e for e in bm.edges if all(v in vert_set for v in e.verts)]
        bevel_res = bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=float(bevel),
            offset_type="OFFSET",
            segments=int(bevel_segments),
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
        for face in bevel_res.get("faces", []):
            face.material_index = mat_idx
            if face not in faces:
                faces.append(face)

    return faces


def _orthonormal_basis(tangent: Vector) -> tuple[Vector, Vector]:
    """Return two unit vectors perpendicular to tangent."""
    t = tangent.normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(t.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    u = t.cross(ref).normalized()
    v = t.cross(u).normalized()
    return u, v


def add_cylinder(
    bm: bmesh.types.BMesh,
    p0: Sequence[float],
    p1: Sequence[float],
    radius: float,
    segments: int = 12,
    mat_idx: int = 0,
    cap_ends: bool = True,
    radius_end: float | None = None,
) -> list[bmesh.types.BMFace]:
    """Add a cylinder (or truncated cone) between p0 and p1."""
    start = Vector((float(p0[0]), float(p0[1]), float(p0[2])))
    end = Vector((float(p1[0]), float(p1[1]), float(p1[2])))
    axis = end - start
    if axis.length < 1e-8:
        return []

    r0 = float(radius)
    r1 = float(radius if radius_end is None else radius_end)
    u, v = _orthonormal_basis(axis)

    ring0 = []
    ring1 = []
    for i in range(segments):
        ang = (2.0 * math.pi * i) / segments
        ca, sa = math.cos(ang), math.sin(ang)
        dir_vec = u * ca + v * sa
        ring0.append(bm.verts.new(start + dir_vec * r0))
        ring1.append(bm.verts.new(end + dir_vec * r1))

    created: list[bmesh.types.BMFace] = []
    for i in range(segments):
        j = (i + 1) % segments
        f = bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
        f.material_index = mat_idx
        created.append(f)

    if cap_ends:
        if r0 > 1e-6:
            f_start = bm.faces.new(list(reversed(ring0)))
            f_start.material_index = mat_idx
            created.append(f_start)
        if r1 > 1e-6:
            f_end = bm.faces.new(ring1)
            f_end.material_index = mat_idx
            created.append(f_end)

    return created


def add_extruded_polygon_z(
    bm: bmesh.types.BMesh,
    pts_xy: Sequence[tuple[float, float]],
    z0: float,
    z1: float,
    mat_idx: int = 0,
) -> list[bmesh.types.BMFace]:
    """Extrude a 2D polygon in the XY plane from z0 to z1."""
    bottom = [bm.verts.new((float(x), float(y), float(z0))) for x, y in pts_xy]
    top = [bm.verts.new((float(x), float(y), float(z1))) for x, y in pts_xy]

    created: list[bmesh.types.BMFace] = []
    n = len(pts_xy)
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
        f.material_index = mat_idx
        created.append(f)

    f_bot = bm.faces.new(list(reversed(bottom)))
    f_bot.material_index = mat_idx
    f_top = bm.faces.new(top)
    f_top.material_index = mat_idx
    created.extend((f_bot, f_top))
    return created


def add_revolved_profile(
    bm: bmesh.types.BMesh,
    profile_zr: Sequence[tuple[float, float]],
    segments: int = 16,
    axis: str = "Z",
    offset: Sequence[float] = (0.0, 0.0, 0.0),
    mat_indices: Sequence[int] | None = None,
    cap_start: bool = True,
    cap_end: bool = True,
    clamp_x_max: Mapping[int, float] | float | None = None,
) -> list[bmesh.types.BMFace]:
    """Revolve a (axial_pos, radius) profile around X, Y, or Z axis.

    Parameters
    ----------
    profile_zr:
        Sequence of (axial_position, radius) rings. A radius of 0.0 creates a
        single pole vertex for clean fan triangulation.
    mat_indices:
        Optional material index per band between consecutive rings
        (length == len(profile_zr) - 1).
    clamp_x_max:
        For Z-axis profiles (e.g. LED cathode flat skirt cut), either a float
        applied to all rings or a dict {ring_index: max_x} clamping local X
        before offset is applied.
    """
    if len(profile_zr) < 2:
        return []

    ox, oy, oz = float(offset[0]), float(offset[1]), float(offset[2])
    rings: list[list[bmesh.types.BMVert]] = []

    for r_idx, (pos, radius) in enumerate(profile_zr):
        pos_f = float(pos)
        rad_f = float(radius)

        if rad_f <= 1e-6:
            if axis == "Z":
                pt = (ox, oy, oz + pos_f)
            elif axis == "X":
                pt = (ox + pos_f, oy, oz)
            elif axis == "Y":
                pt = (ox, oy + pos_f, oz)
            else:
                raise ValueError(f"Unsupported axis: {axis!r}")
            rings.append([bm.verts.new(pt)])
            continue

        x_cap = None
        if isinstance(clamp_x_max, Mapping):
            x_cap = clamp_x_max.get(r_idx)
        elif clamp_x_max is not None:
            x_cap = float(clamp_x_max)

        ring_verts = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            c = rad_f * math.cos(ang)
            sn = rad_f * math.sin(ang)

            if axis == "Z":
                lx, ly, lz = c, sn, pos_f
                if x_cap is not None and lx > x_cap:
                    lx = float(x_cap)
                ring_verts.append(bm.verts.new((ox + lx, oy + ly, oz + lz)))
            elif axis == "X":
                ring_verts.append(bm.verts.new((ox + pos_f, oy + c, oz + sn)))
            elif axis == "Y":
                ring_verts.append(bm.verts.new((ox + sn, oy + pos_f, oz + c)))
            else:
                raise ValueError(f"Unsupported axis: {axis!r}")
        rings.append(ring_verts)

    created: list[bmesh.types.BMFace] = []
    for i in range(len(rings) - 1):
        mat_idx = int(mat_indices[i]) if mat_indices is not None else 0
        a = rings[i]
        b = rings[i + 1]
        if len(a) == 1 and len(b) == 1:
            continue
        elif len(a) == 1:
            pole = a[0]
            for s in range(segments):
                ns = (s + 1) % segments
                f = bm.faces.new((pole, b[ns], b[s]))
                f.material_index = mat_idx
                created.append(f)
        elif len(b) == 1:
            pole = b[0]
            for s in range(segments):
                ns = (s + 1) % segments
                f = bm.faces.new((a[s], a[ns], pole))
                f.material_index = mat_idx
                created.append(f)
        else:
            for s in range(segments):
                ns = (s + 1) % segments
                f = bm.faces.new((a[s], a[ns], b[ns], b[s]))
                f.material_index = mat_idx
                created.append(f)

    if cap_start and len(rings[0]) > 1:
        mat0 = int(mat_indices[0]) if mat_indices is not None else 0
        f_start = bm.faces.new(list(reversed(rings[0])))
        f_start.material_index = mat0
        created.append(f_start)

    if cap_end and len(rings[-1]) > 1:
        mat_last = int(mat_indices[-1]) if mat_indices is not None else 0
        f_end = bm.faces.new(rings[-1])
        f_end.material_index = mat_last
        created.append(f_end)

    return created


def add_tube_along_path(
    bm: bmesh.types.BMesh,
    points: Sequence[Sequence[float]],
    radius: float,
    segments: int = 8,
    mat_idx: int = 0,
    cap_ends: bool = True,
    radii: Sequence[float] | None = None,
) -> list[bmesh.types.BMFace]:
    """Sweep a circular cross-section along a 3D polyline using parallel transport."""
    pts = [Vector((float(p[0]), float(p[1]), float(p[2]))) for p in points]
    if len(pts) < 2:
        return []

    tangents: list[Vector] = []
    for i in range(len(pts)):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == len(pts) - 1:
            t = pts[-1] - pts[-2]
        else:
            t1 = (pts[i] - pts[i - 1]).normalized()
            t2 = (pts[i + 1] - pts[i]).normalized()
            t = t1 + t2
            if t.length < 1e-6:
                t = t2
        tangents.append(t.normalized())

    u, v = _orthonormal_basis(tangents[0])
    rings: list[list[bmesh.types.BMVert]] = []

    for i, (pt, t) in enumerate(zip(pts, tangents)):
        if i > 0:
            # Project previous u onto plane perpendicular to new tangent.
            u_proj = u - t * u.dot(t)
            if u_proj.length < 1e-6:
                u, v = _orthonormal_basis(t)
            else:
                u = u_proj.normalized()
                v = t.cross(u).normalized()

        r = float(radii[i]) if radii is not None else float(radius)
        ring = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            offset = (u * math.cos(ang) + v * math.sin(ang)) * r
            ring.append(bm.verts.new(pt + offset))
        rings.append(ring)

    created: list[bmesh.types.BMFace] = []
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segments):
            ns = (s + 1) % segments
            f = bm.faces.new((r0[s], r0[ns], r1[ns], r1[s]))
            f.material_index = mat_idx
            created.append(f)

    if cap_ends:
        f_start = bm.faces.new(list(reversed(rings[0])))
        f_start.material_index = mat_idx
        f_end = bm.faces.new(rings[-1])
        f_end.material_index = mat_idx
        created.extend((f_start, f_end))

    return created


def _count_triangles(mesh: bpy.types.Mesh) -> int:
    return sum(max(0, len(poly.vertices) - 2) for poly in mesh.polygons)


def apply_transforms_and_export(filename: str) -> Path:
    """Apply Rotation & Scale to all meshes, report stats, and export GLB."""
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    out_path = MODELS_DIR / filename

    bpy.ops.object.select_all(action="DESELECT")
    mesh_objs = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    empty_objs = [obj for obj in bpy.context.scene.objects if obj.type == "EMPTY"]

    if mesh_objs:
        for obj in mesh_objs:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = mesh_objs[0]
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    for obj in empty_objs:
        obj.rotation_euler = (0.0, 0.0, 0.0)
        obj.scale = (1.0, 1.0, 1.0)

    total_tris = 0
    print(f"\n=== Export Summary: {filename} ===")
    for obj in mesh_objs:
        tris = _count_triangles(obj.data)
        total_tris += tris
        mats = [m.name for m in obj.data.materials if m is not None]
        print(f"  Mesh {obj.name}: {tris} tris | materials={mats}")
    print(f"  Total triangles: {total_tris}")
    print(f"  Empties: {len(empty_objs)}")
    print(f"  Output: {out_path}")

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_extras=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    return out_path
