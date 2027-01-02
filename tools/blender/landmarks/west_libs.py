"""Dedicated L1 procedural builders for 徐汇图书馆主馆 (west-lib-main) & 老图书馆 (west-lib-old)."""
from __future__ import annotations

from typing import Sequence
import bpy
import bmesh
from mathutils import Matrix

from ..lib.coords import Pt2, compute_obb_frame, ensure_ccw
from ..lib.facade import Facade, add_box_to_bm, add_wall_bay_detail, extrude_polygon_to_bm, offset_poly_simple
from ..lib.roof import add_pitched_bar_roof_into_bm, build_flat_roof_into_bm
from .porticos import build_portico


def build_west_lib_main(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """7F warm travertine main library with horizontal ribbon bands & 4-column east portico."""
    pts = ensure_ccw(poly_xy)
    plinth_h = 0.75
    levels = 7
    wall_top = 26.5
    fh = (wall_top - plinth_h) / levels

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "wall": idx("travertine_stone"),
        "trim": idx("cream_plaster"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "roof_flat": idx("dark_concrete"),
        "frost": idx("frosted_glass"),
        "sign": idx("sign_lib_main"),
    }

    bm = bmesh.new()
    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.20), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["wall"])

    # 64277: uninterrupted reading-room strips alternate with the high, closely spaced
    # stacks windows. The return at the east lobby is a mostly solid staircase.
    if len(pts) != 17:
        raise ValueError("Recheck library facade edges against the new footprint")
    walls = [Facade(bm, a, pts[(i+1) % len(pts)], mats, detail_level) for i,a in enumerate(pts)]
    for i, wall in enumerate(walls):
        w = wall.length
        if detail_level != "lod2":
            wall.box("trim", 0, 0.08, wall_top+0.65, w+0.25, 0.32, 0.20)
        for level in range(levels):
            base = plinth_h+level*fh
            z = base+fh*0.51
            if detail_level == "lod0":
                wall.panel("plinth", 0, 0.023, base+fh-0.16, w, 0.028)
            if w < 5.2 or (i == 0 and level == 0):
                continue
            if i in (4, 7, 11, 13):
                wall.window(0, z-0.25, 1.56, 2.32, lights=2, frame="trim")
            elif i == 15:
                if level <= 1:
                    wall.window(-w*0.25, z, 2.6, 0.88, lights=2, transom=False)
                elif level == 2:
                    wall.ribbon(0, z, w-0.95, 1.68, pitch=1.24)
                else:
                    for k in range(10):
                        wall.window((k-4.5)*1.43, z, 0.88, 2.25, lights=1, frame="trim", sill=False)
            elif i == 16:
                if level == 0:
                    wall.box("wall", 0, 0.89, 2.31, w-0.7, 1.8, 4.62)
                    wall.ribbon(0, 2.31, w-1.85, 3.18, pitch=2.7, glass="frost", v=1.8)
                    wall.box("trim", 0, 1.32, 4.63, w-0.12, 2.86, 0.46)
                elif level == 2:
                    wall.ribbon(0, z, w-0.68, 1.68)
            else:
                margin = 0.72 if w > 15 else 1.1
                if i == 0 and level == 1:
                    z += 0.18
                wall.ribbon(0, z, w-2*margin, 1.72 if level else 2.1, pitch=1.21)
                if detail_level == "lod0" and w > 16:
                    for k in (-1, 1):
                        wall.box("trim", k*(w-2*margin)/4, 0.12, z, 0.15, 0.24, 1.82 if level else 2.16)
    build_flat_roof_into_bm(bm, pts, wall_top, mats["wall"], mats["roof_flat"], mats["trim"], "lod2")
    for i, offset, length, depth, height in ((1, 0, 12.6, 6.0, 2.65), (14, 5, 13.2, 6.8, 3.2), (10, 0, 8, 4.6, 1.95)):
        wall = walls[i]
        wall.box("wall", offset, -depth/2-2, wall_top+height/2, length, depth, height)
        wall.box("trim", offset, -depth/2-2, wall_top+height, length+0.52, depth+0.52, 0.21)
        if detail_level != "lod2":
            for k in (-1, 0, 1):
                wall.panel("roof_flat", offset+k*1.85, -1.97, wall_top+height*0.65, 1.54, 0.7)
    entry = walls[0]
    build_portico(entry, "west-lib-main")
    if detail_level != "lod2":
        entry.box("wall", 0, 4.67, 4.7, 6.88, 0.22, 0.99)
        entry.sign(0, 4.81, 4.7, 6.72, 0.93)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"west-lib-main_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"west-lib-main_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def build_west_lib_old(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """4F historic red-brick Old Library (零点书房) with slate hipped roof & dark-granite entrance."""
    ang, cx, cy, length, width = compute_obb_frame(poly_xy)
    plinth_h = 0.75
    levels = 4
    wall_top = 14.8
    fh = (wall_top - plinth_h) / levels
    hl, hw = length * 0.5, width * 0.5

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "wall": idx("red_brick"),
        "ochre": idx("ochre_stucco"),
        "trim": idx("cream_plaster"),
        "dark": idx("dark_concrete"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "slate": idx("slate_tile"),
        "sign": idx("sign_lib_old"),
    }

    bm = bmesh.new()
    add_box_to_bm(bm, 0.0, 0.0, plinth_h * 0.5, length + 0.36, width + 0.36, plinth_h, 0.0, mats["plinth"])
    add_box_to_bm(bm, 0.0, 0.0, plinth_h + (wall_top - plinth_h) * 0.5, length, width, wall_top - plinth_h, 0.0, mats["wall"])

    rect = [(-hl, -hw), (hl, -hw), (hl, hw), (-hl, hw)]
    for i in range(4):
        add_wall_bay_detail(
            bm, rect[i], rect[(i + 1) % 4], plinth_h, levels, fh, 3.4,
            mats, spandrel_mat="ochre", ground_brick=True, detail_level=detail_level,
        )

    # South entrance (-Y in OBB frame, matching photo 62094 dark granite pillars & canopy)
    add_box_to_bm(bm, 0.0, -hw - 1.5, 4.65, 11.2, 3.2, 0.55, 0.0, mats["trim"])
    add_box_to_bm(bm, 0.0, -hw - 1.5, 4.95, 11.5, 3.4, 0.14, 0.0, mats["dark"])
    south = Facade(bm, rect[0], rect[1], mats, detail_level)
    south.box("dark",0,0.15,2.39,9.3,0.30,4.2)
    south.ribbon(0,2.43,8.8,3.78,pitch=1.1,frame="mullion",v=0.31)
    for k in range(4):
        south.box("plinth",0,0.58+0.34*k,0.068*(4-k),9.8+k*0.25,0.345,0.136*(4-k))
    for px in (-4.4, -2.2, 2.2, 4.4):
        add_box_to_bm(bm, px, -hw - 2.6, 2.35, 0.56, 0.56, 4.4, 0.0, mats["dark"])
    if detail_level != "lod2":
        south.box("dark",0,3.18,4.7,5.28,0.18,0.88)
        south.sign(0,3.29,4.7,5.2,0.82)

    add_pitched_bar_roof_into_bm(
        bm, cx=0.0, cy=0.0, length=length, width=width, angle=0.0,
        eave_z=wall_top, ridge_h=3.4, overhang=0.68,
        roof_mat_idx=mats["slate"], soffit_mat_idx=mats["trim"],
        fascia_mat_idx=mats["mullion"], ridge_mat_idx=mats["mullion"],
        hip_ends=(True, True), detail_level=detail_level,
    )

    xf = Matrix.Translation((cx, cy, 0.0)) @ Matrix.Rotation(ang, 4, "Z")
    bmesh.ops.transform(bm, matrix=xf, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"west-lib-old_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"west-lib-old_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
