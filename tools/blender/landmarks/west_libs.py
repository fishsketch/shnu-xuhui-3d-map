"""Dedicated L1 procedural builders for 徐汇图书馆主馆 (west-lib-main) & 老图书馆 (west-lib-old)."""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh
from mathutils import Matrix

from ..lib.coords import Pt2, compute_obb_frame, ensure_ccw
from ..lib.facade import add_box_to_bm, add_wall_bay_detail, extrude_polygon_to_bm, offset_poly_simple
from ..lib.roof import add_pitched_bar_roof_into_bm, build_flat_roof_into_bm


def _add_oriented_sign(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    cz: float,
    w: float,
    h: float,
    ux: float,
    uy: float,
    mat_idx: int,
) -> None:
    """Create a vertical signboard quad facing outward along (uy, -ux) when (ux, uy) runs CCW."""
    uv_lay = bm.loops.layers.uv.verify()
    hw, hh = w * 0.5, h * 0.5
    v0 = bm.verts.new((cx - ux * hw, cy - uy * hw, cz - hh))
    v1 = bm.verts.new((cx + ux * hw, cy + uy * hw, cz - hh))
    v2 = bm.verts.new((cx + ux * hw, cy + uy * hw, cz + hh))
    v3 = bm.verts.new((cx - ux * hw, cy - uy * hw, cz + hh))
    f = bm.faces.new([v0, v1, v2, v3])
    f.material_index = mat_idx
    for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_lay].uv = uv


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
        "sign": idx("sign_lib_main"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.20), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["wall"])

    n = len(pts)
    for i in range(n):
        add_wall_bay_detail(
            bm, pts[i], pts[(i + 1) % n], plinth_h, levels, fh, 4.2,
            mats, spandrel_mat="trim", ground_brick=False, detail_level=detail_level,
        )
        # Continuous horizontal ribbon-band molding at each floor slab
        if detail_level != "lod2":
            p0, p1 = pts[i], pts[(i + 1) % n]
            dx, dy = p1[0] - p0[0], p1[1] - p0[1]
            elen = math.hypot(dx, dy)
            if elen >= 4.0:
                ang = math.atan2(dy, dx)
                ux, uy = dx / elen, dy / elen
                nx, ny = uy, -ux
                mx = 0.5 * (p0[0] + p1[0]) + nx * 0.14
                my = 0.5 * (p0[1] + p1[1]) + ny * 0.14
                for lv in range(1, levels):
                    add_box_to_bm(bm, mx, my, plinth_h + lv * fh, elen + 0.20, 0.22, 0.24, ang, mats["trim"])

    build_flat_roof_into_bm(bm, pts, wall_top, mats["trim"], mats["roof_flat"], mats["trim"], detail_level)

    # Stepped reading-room penthouse safely centered on the eastern main wing
    wing_ang = math.radians(-170.07)
    add_box_to_bm(bm, 18.0, 2.0, wall_top + 1.5, 16.0, 10.0, 3.0, wing_ang, mats["wall"])
    add_box_to_bm(bm, 18.0, 2.0, wall_top + 3.18, 16.8, 10.8, 0.36, wing_ang, mats["trim"])

    # Find east-plaza entrance edge closest to local (40.45, 16.83)
    best_i = 0
    best_d = 1e9
    for i in range(n):
        p0, p1 = pts[i], pts[(i + 1) % n]
        elen = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
        if elen < 10.0:
            continue
        mx, my = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
        d = math.hypot(mx - 40.45, my - 16.83)
        if d < best_d:
            best_d = d
            best_i = i

    p0, p1 = pts[best_i], pts[(best_i + 1) % n]
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    elen = math.hypot(dx, dy) or 1.0
    ang_e = math.atan2(dy, dx)
    ux, uy = dx / elen, dy / elen
    nx, ny = uy, -ux
    ex, ey = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])

    # 4-column cantilevered white portico + steps + glazed entrance + plaque
    portico_w = min(18.0, elen - 1.2)
    portico_d = 4.6
    canopy_z = 7.4
    for s in range(3):
        sh = 0.22 * (3 - s)
        add_box_to_bm(bm, ex + nx * (1.2 + s * 0.35), ey + ny * (1.2 + s * 0.35), sh * 0.5, portico_w * 0.85, 2.2 + s * 0.5, sh, ang_e, mats["plinth"])
    add_box_to_bm(bm, ex + nx * 0.14, ey + ny * 0.14, 3.6, portico_w * 0.72, 0.24, 5.8, ang_e, mats["glass"])
    add_box_to_bm(bm, ex + nx * (portico_d * 0.5), ey + ny * (portico_d * 0.5), canopy_z + 0.55, portico_w, portico_d, 1.1, ang_e, mats["trim"])
    for k in range(4):
        u = (k / 3.0 - 0.5) * (portico_w - 2.2)
        px = ex + ux * u + nx * (portico_d - 0.75)
        py = ey + uy * u + ny * (portico_d - 0.75)
        add_box_to_bm(bm, px, py, canopy_z * 0.5, 0.68, 0.68, canopy_z, ang_e, mats["trim"])
    if detail_level != "lod2":
        _add_oriented_sign(bm, ex + nx * 0.25, ey + ny * 0.25, 9.6, 12.0, 1.45, ux, uy, mats["sign"])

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
    bm.loops.layers.uv.verify()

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
    add_box_to_bm(bm, 0.0, -hw - 0.10, 2.5, 7.6, 0.16, 3.6, 0.0, mats["glass"])
    for px in (-4.4, -2.2, 2.2, 4.4):
        add_box_to_bm(bm, px, -hw - 2.6, 2.35, 0.56, 0.56, 4.4, 0.0, mats["dark"])
    if detail_level != "lod2":
        _add_oriented_sign(bm, 0.0, -hw - 3.16, 4.7, 5.2, 0.86, 1.0, 0.0, mats["sign"])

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
