"""Dedicated L1 procedural builder for 综合办公楼 (admin) matching photo 63568."""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh

from ..lib.coords import Pt2, compute_obb_frame, ensure_ccw
from ..lib.facade import add_box_to_bm, add_wall_bay_detail, extrude_polygon_to_bm, offset_poly_simple
from ..lib.roof import build_flat_roof_into_bm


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


def build_admin(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """11F warm sandstone-tile tower + 2F dark-brown granite podium + curved white roof crown (photo 63568)."""
    pts = ensure_ccw(poly_xy)
    plinth_h = 0.75
    pod_h = 8.2
    wall_top = 40.7
    pod_levels = 2
    tw_levels = 9
    pod_fh = (pod_h - plinth_h) / pod_levels
    tw_fh = (wall_top - pod_h) / tw_levels

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("dark_concrete"),
        "podium": idx("dark_brown_granite"),
        "wall": idx("sandstone_tower"),
        "ochre": idx("ochre_stucco"),
        "trim": idx("cream_plaster"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "roof_flat": idx("dark_concrete"),
        "sign": idx("sign_admin"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    # 1. Plinth + 2F dark-brown granite podium + 9F warm sandstone tower
    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.20), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, pod_h, mats["podium"])
    extrude_polygon_to_bm(bm, pts, pod_h, wall_top, mats["wall"])

    # 2. Facade bays on podium (2F) & tower (9F)
    n = len(pts)
    podium_mats = {**mats, "wall": mats["podium"]}
    for i in range(n):
        add_wall_bay_detail(
            bm, pts[i], pts[(i + 1) % n], plinth_h, pod_levels, pod_fh, 4.0,
            podium_mats, spandrel_mat="plinth", ground_brick=False, detail_level=detail_level,
        )
        add_wall_bay_detail(
            bm, pts[i], pts[(i + 1) % n], pod_h, tw_levels, tw_fh, 3.8,
            mats, spandrel_mat="ochre", ground_brick=False, detail_level=detail_level,
        )
        # Signature full-height vertical glazed stairwell on longest north/west facade
        p0, p1 = pts[i], pts[(i + 1) % n]
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        elen = math.hypot(dx, dy)
        if elen > 32.0:
            ang_e = math.atan2(dy, dx)
            ux, uy = dx / elen, dy / elen
            nx, ny = uy, -ux
            sx = 0.5 * (p0[0] + p1[0]) + ux * (elen * 0.22) + nx * 0.22
            sy = 0.5 * (p0[1] + p1[1]) + uy * (elen * 0.22) + ny * 0.22
            add_box_to_bm(bm, sx, sy, plinth_h + (wall_top - plinth_h) * 0.5, 4.2, 0.36, wall_top - plinth_h, ang_e, mats["glass"])
            if detail_level != "lod2":
                _add_oriented_sign(bm, 0.5 * (p0[0] + p1[0]) + nx * 0.26, 0.5 * (p0[1] + p1[1]) + ny * 0.26, 7.2, 6.4, 1.0, ux, uy, mats["sign"])

    build_flat_roof_into_bm(bm, pts, wall_top, mats["trim"], mats["roof_flat"], mats["trim"], detail_level)

    # 3. Signature cantilevered curved white roof canopy crown (photo 63568 top)
    ang, cx, cy, length, width = compute_obb_frame(pts)
    ca, sa = math.cos(ang), math.sin(ang)
    crown_w = min(14.0, length * 0.38)
    crown_d = min(10.5, width * 0.44)
    crown_z = wall_top + 4.0
    for sx in (-crown_w * 0.38, crown_w * 0.38):
        for sy in (-crown_d * 0.36, crown_d * 0.36):
            px = cx + sx * ca - sy * sa
            py = cy + sx * sa + sy * ca
            add_box_to_bm(bm, px, py, wall_top + 2.0, 0.55, 0.55, 4.0, ang, mats["trim"])
    add_box_to_bm(bm, cx, cy, crown_z, crown_w, crown_d, 0.48, ang, mats["trim"])
    if detail_level != "lod2":
        # Arched roof rib crest
        for k in range(5):
            t = (k / 4.0 - 0.5)
            arc_z = crown_z + 0.35 + (1.0 - 4.0 * t * t) * 1.1
            px = cx + (t * crown_w * 0.72) * ca
            py = cy + (t * crown_w * 0.72) * sa
            add_box_to_bm(bm, px, py, arc_z, crown_w * 0.20, crown_d * 0.88, 0.30, ang, mats["trim"])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"admin_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"admin_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
