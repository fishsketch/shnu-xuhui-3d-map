"""Dedicated L1 procedural builders in Blender 4.2 for 桂林路 100 号正门 (gate-west) & 桂林路 81 号东门 (gate-east)."""
from __future__ import annotations

import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Matrix, Vector

from ..lib.facade import add_box_to_bm


def _add_x_sign_plane(
    bm: bmesh.types.BMesh,
    x: float,
    y: float,
    z: float,
    w: float,
    h: float,
    facing: float,
    mat_idx: int,
) -> None:
    """Vertical signboard quad facing +X (facing=+1) or -X (facing=-1) with exact [0,1] UVs."""
    uv_lay = bm.loops.layers.uv.verify()
    hw, hh = w * 0.5, h * 0.5
    if facing >= 0:
        v0 = bm.verts.new((x, y - hw, z - hh))
        v1 = bm.verts.new((x, y + hw, z - hh))
        v2 = bm.verts.new((x, y + hw, z + hh))
        v3 = bm.verts.new((x, y - hw, z + hh))
    else:
        v0 = bm.verts.new((x, y + hw, z - hh))
        v1 = bm.verts.new((x, y - hw, z - hh))
        v2 = bm.verts.new((x, y - hw, z + hh))
        v3 = bm.verts.new((x, y + hw, z + hh))
    f = bm.faces.new([v0, v1, v2, v3])
    f.material_index = mat_idx
    for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_lay].uv = uv


def _add_pyramid_lattice_wing(
    bm: bmesh.types.BMesh,
    y_center: float,
    span_w: float,
    z_bot: float,
    z_top: float,
    depth_x: float,
    cols: int,
    rows: int,
    mat_idx: int,
    detail_level: str,
) -> None:
    """Signature 3D sculpted white concave diamond-pyramid perforated screen wall (photo 63478)."""
    if detail_level == "lod2":
        for c in range(5):
            u = y_center + ((c + 0.5) / 5.0 - 0.5) * span_w
            add_box_to_bm(bm, 0.0, u, 0.5 * (z_bot + z_top), depth_x, 0.22, z_top - z_bot, 0.0, mat_idx)
        for r in range(4):
            z = z_bot + ((r + 0.5) / 4.0) * (z_top - z_bot)
            add_box_to_bm(bm, 0.0, y_center, z, depth_x, span_w, 0.20, 0.0, mat_idx)
        return

    cw = span_w / cols
    ch = (z_top - z_bot) / rows
    hx = depth_x * 0.5
    hole_r = 0.28  # inner aperture half-fraction

    for r in range(rows):
        z0 = z_bot + r * ch
        z1 = z0 + ch
        zm = 0.5 * (z0 + z1)
        for c in range(cols):
            y0 = y_center - span_w * 0.5 + c * cw
            y1 = y0 + cw
            ym = 0.5 * (y0 + y1)
            # Outer cell corners (front +hx and back -hx) and recessed inner diamond-square rim
            iy0 = ym - cw * hole_r
            iy1 = ym + cw * hole_r
            iz0 = zm - ch * hole_r
            iz1 = zm + ch * hole_r
            for side_x in (hx, -hx):
                # 4 beveled pyramid facets sloping inward from outer square to inner aperture
                o0 = bm.verts.new((side_x, y0, z0))
                o1 = bm.verts.new((side_x, y1, z0))
                o2 = bm.verts.new((side_x, y1, z1))
                o3 = bm.verts.new((side_x, y0, z1))
                in_x = side_x * 0.25
                i0 = bm.verts.new((in_x, iy0, iz0))
                i1 = bm.verts.new((in_x, iy1, iz0))
                i2 = bm.verts.new((in_x, iy1, iz1))
                i3 = bm.verts.new((in_x, iy0, iz1))
                for quad in ([o0, o1, i1, i0], [o1, o2, i2, i1], [o2, o3, i3, i2], [o3, o0, i0, i3]):
                    if side_x < 0:
                        quad = list(reversed(quad))
                    try:
                        f = bm.faces.new(quad)
                        f.material_index = mat_idx
                    except ValueError:
                        pass


def build_gate_west(mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """桂林路 100 号正门: travertine monumental portal + 3D diamond-pyramid perforated wings (photo 63478)."""
    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "stone": idx("travertine_stone"),
        "plinth": idx("dark_concrete"),
        "lattice": idx("cream_plaster"),
        "grille": idx("dark_wood"),
        "sign": idx("sign_gate_west"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    # Main top lintel beam (width=34.8 along Y, depth=2.15 along X, z=7.28..8.83)
    add_box_to_bm(bm, 0.0, 0.0, 8.05, 2.15, 34.8, 1.55, 0.0, mats["stone"])
    add_box_to_bm(bm, 0.0, 0.0, 8.91, 2.34, 35.1, 0.18, 0.0, mats["plinth"])
    # Lower vehicle-portal transom beam (z=5.56..5.88)
    add_box_to_bm(bm, 0.0, 0.0, 5.72, 1.68, 16.2, 0.32, 0.0, mats["stone"])

    # Vertical grille louvers in central frieze (z=5.88..7.28)
    n_louvers = 15 if detail_level != "lod2" else 7
    for k in range(n_louvers):
        ly = (k / (n_louvers - 1) - 0.5) * 14.2
        add_box_to_bm(bm, 0.0, ly, 6.58, 1.20, 0.16, 1.40, 0.0, mats["grille"])

    # Subtle bevel on main travertine edges on lod0 BEFORE adding planar sign quads
    if detail_level == "lod0":
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.02, segments=1, affect="EDGES", clamp_overlap=True)

    # Front (+X) & Back (-X) monumental「上 海 师 范 大 学」plaques
    if detail_level != "lod2":
        _add_x_sign_plane(bm, 1.11, 0.0, 8.05, 11.2, 1.22, 1.0, mats["sign"])
        _add_x_sign_plane(bm, -1.11, 0.0, 8.05, 11.2, 1.22, -1.0, mats["sign"])

    # 6 Travertine piers with dark granite bases (3 each side: inner, mid, outer)
    for side in (-1.0, 1.0):
        for py in (7.7, 11.55, 16.85):
            add_box_to_bm(bm, 0.0, side * py, 3.64, 1.72, 0.84, 7.28, 0.0, mats["stone"])
            add_box_to_bm(bm, 0.0, side * py, 0.28, 1.86, 0.96, 0.56, 0.0, mats["plinth"])
        # Base curb under perforated lattice wing
        add_box_to_bm(bm, 0.0, side * 14.2, 0.34, 1.38, 4.7, 0.68, 0.0, mats["plinth"])
        cols = 7 if detail_level == "lod0" else 5
        rows = 8 if detail_level == "lod0" else 5
        _add_pyramid_lattice_wing(bm, side * 14.2, 4.5, 0.68, 7.26, 0.64, cols, rows, mats["lattice"], detail_level)

    # Rotate outward East (+0.12927 rad)
    ang = math.atan2(0.13, 1.0)
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(ang, 4, "Z"), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"gate-west_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"gate-west_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def build_gate_east(mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """桂林路 81 号东门: brick & stone piers with globe lanterns + campus name monument + guardhouse."""
    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "brick": idx("red_brick"),
        "stone": idx("travertine_stone"),
        "plinth": idx("dark_concrete"),
        "glass": idx("window_glass"),
        "white": idx("cream_plaster"),
        "sign": idx("sign_gate_east"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    # Twin monumental piers at y = +-15.8m (width=30m carriageway)
    for side in (-1.0, 1.0):
        py = side * 15.8
        add_box_to_bm(bm, 0.0, py, 2.55, 1.60, 1.60, 5.10, 0.0, mats["brick"])
        add_box_to_bm(bm, 0.0, py, 0.22, 1.76, 1.76, 0.44, 0.0, mats["plinth"])
        add_box_to_bm(bm, 0.0, py, 5.25, 1.92, 1.92, 0.30, 0.0, mats["stone"])
        # Globe lantern pedestal & lamp
        add_box_to_bm(bm, 0.0, py, 5.55, 0.22, 0.22, 0.30, 0.0, mats["plinth"])
        res = bmesh.ops.create_icosphere(bm, subdivisions=2 if detail_level == "lod0" else 1, radius=0.28)
        bmesh.ops.transform(bm, matrix=Matrix.Translation((0.0, py, 5.95)), verts=res["verts"])
        vset = set(res["verts"])
        for f in bm.faces:
            if all(v in vset for v in f.verts):
                f.material_index = mats["glass"]

    # Campus Nameplate Monument (校名石) on south side (-Y)
    sy = -20.4
    add_box_to_bm(bm, 0.0, sy, 0.16, 1.05, 6.8, 0.32, 0.0, mats["plinth"])
    add_box_to_bm(bm, 0.0, sy, 0.98, 0.56, 6.4, 1.35, 0.0, mats["stone"])
    if detail_level != "lod2":
        _add_x_sign_plane(bm, 0.30, sy, 1.00, 5.8, 0.96, 1.0, mats["sign"])

    # Guardhouse (门卫室) inside north flank
    gx, gy = -2.4, 17.6
    add_box_to_bm(bm, gx, gy, 1.35, 2.8, 3.2, 2.7, 0.0, mats["stone"])
    add_box_to_bm(bm, gx, gy, 2.82, 3.3, 3.7, 0.24, 0.0, mats["plinth"])
    add_box_to_bm(bm, gx + 0.04, gy, 1.70, 1.6, 3.26, 1.1, 0.0, mats["glass"])

    # Raised barrier arm & housing
    add_box_to_bm(bm, -3.2, 11.0, 0.55, 0.32, 0.32, 1.1, 0.0, mats["plinth"])
    add_box_to_bm(bm, -3.2, 11.0, 3.40, 0.10, 0.10, 4.6, 0.0, mats["white"])

    # Rotate outward West (pi + 0.1573 rad)
    ang = math.pi + math.atan2(0.1586, 1.0)
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(ang, 4, "Z"), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"gate-east_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"gate-east_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def render_gate_cycles_preview(obj: bpy.types.Object, out_png: Path, cam_offset: tuple[float, float, float]) -> None:
    """Render an authentic Blender Cycles preview of a gate for visual inspection."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.filepath = str(out_png)
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -2.2

    world = scene.world or bpy.data.worlds.new("GatePreviewWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"
    sky.sun_elevation = math.radians(38)
    sky.sun_rotation = math.radians(40)
    bg.inputs["Strength"].default_value = 0.85
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Ground plane
    bpy.ops.mesh.primitive_plane_add(size=90, location=(0, 0, -0.02))
    ground = bpy.context.active_object
    gmat = bpy.data.materials.new("PreviewAsphalt")
    gmat.use_nodes = True
    gmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.05, 0.055, 0.065, 1.0)
    ground.data.materials.append(gmat)

    # Camera looking at gate center (0, 0, 3.6)
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 35
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = Vector(cam_offset)
    direction = Vector((0.0, 0.0, 3.6)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    out_png.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.render.render(write_still=True)
