"""Dedicated L1 procedural builder for 综合办公楼 (admin) matching pano 64282/front.jpg & photo 63568.

Features:
- 11F warm sandstone-tile tower with terracotta horizontal accent stringcourses
- 2F dark-brown granite podium
- Signature curved white cantilevered roof crown (63568)
- Signature 2-story faceted octagonal dark-glass entrance atrium pavilion on the WEST wall (e6,
  selected geometrically facing pano 64282 [-3.59, 110.47]) with sloped skylight roof,
  7-step wrap-around dark granite stairs, tension-rod cantilevered glass canopy & interior desk
"""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh

from ..lib.coords import Pt2, compute_obb_frame, ensure_ccw
from ..lib.facade import Facade, add_box_to_bm, add_wall_bay_detail, extrude_polygon_to_bm, offset_poly_simple
from ..lib.materials import apply_box_uv_meters
from ..lib.roof import build_flat_roof_into_bm
from .porticos import PORTICOS


def _edge_normal(pts: Sequence[Pt2], i: int) -> tuple[float, float]:
    a, b = pts[i], pts[(i + 1) % len(pts)]
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dy) or 1.0
    return dy / L, -dx / L


def _edge_mid(pts: Sequence[Pt2], i: int) -> tuple[float, float]:
    a, b = pts[i], pts[(i + 1) % len(pts)]
    return 0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])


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


def _build_octagonal_glass_atrium(
    wall: Facade,
    depth: float,
    width: float,
    h_drum: float,
    h_skylight: float,
    detail: str,
) -> None:
    """Signature 2-story faceted octagonal dark-glass atrium + 7 wrap-around granite steps + glass canopy (64282)."""
    bm = wall.bm
    mats = wall.materials
    hw = width * 0.5
    cham = min(2.4, width * 0.24)
    # 7-step wrap-around dark granite stairs along base (y = 0..1.45m)
    step_h = 1.15 / 7.0
    n_steps = 7 if detail == "lod0" else 3
    for s in range(n_steps):
        sh = 1.15 * (1.0 - s / n_steps)
        sd = 2.6 * ((s + 1) / n_steps)
        wall.box("podium", 0, depth * 0.52 + sd * 0.5, sh * 0.5, width + sd * 1.4, depth + sd, sh)
    # Flanking polished granite retaining walls
    for side in (-1, 1):
        wall.box("podium", side * (hw + 1.4), depth * 0.55, 0.95, 0.45, depth + 1.6, 1.9)

    z0 = 1.15
    z1 = z0 + h_drum
    z2 = z1 + h_skylight

    # Faceted outer wall vertices (local u, v from wall outward)
    profile = [
        (-hw, 0.0),
        (-hw, depth - cham),
        (-hw + cham, depth),
        (hw - cham, depth),
        (hw, depth - cham),
        (hw, 0.0),
    ]
    bot_v = [bm.verts.new((*wall.xy(u, v), z0)) for u, v in profile]
    top_v = [bm.verts.new((*wall.xy(u, v), z1)) for u, v in profile]
    for i in range(len(profile) - 1):
        f = bm.faces.new([bot_v[i], bot_v[i + 1], top_v[i + 1], top_v[i]])
        f.material_index = mats["glass"]
        if detail != "lod2":
            # Vertical steel mullions at corners & mid-span
            u0, v0 = profile[i]
            u1, v1 = profile[i + 1]
            sub = 2 if i == 2 else 1
            for k in range(sub + 1):
                t = k / sub
                mu, mv = u0 + (u1 - u0) * t, v0 + (v1 - v0) * t
                wall.box("mullion", mu, mv, (z0 + z1) * 0.5, 0.16, 0.16, h_drum)
    # Horizontal transoms aligned strictly along each facet endpoint pair (zero protruding shelves)
    if detail != "lod2":
        for zt in (z0 + 0.10, z0 + 2.85, z1 - 0.10):
            for i in range(len(profile) - 1):
                u0, v0 = profile[i]
                u1, v1 = profile[i + 1]
                pa = wall.xy(u0, v0)
                pb = wall.xy(u1, v1)
                mx, my = (pa[0] + pb[0]) * 0.5, (pa[1] + pb[1]) * 0.5
                dx_s, dy_s = pb[0] - pa[0], pb[1] - pa[1]
                seg_l = math.hypot(dx_s, dy_s)
                add_box_to_bm(bm, mx, my, zt, seg_l, 0.16, 0.16, math.atan2(dy_s, dx_s), mats["mullion"])

    # Sloped faceted glass skylight roof cap
    sky_inset = 1.6
    inner_p = [
        (-hw + sky_inset, 0.4),
        (-hw + sky_inset, max(0.8, depth - cham - sky_inset * 0.6)),
        (-hw + cham + sky_inset * 0.6, max(1.0, depth - sky_inset)),
        (hw - cham - sky_inset * 0.6, max(1.0, depth - sky_inset)),
        (hw - sky_inset, max(0.8, depth - cham - sky_inset * 0.6)),
        (hw - sky_inset, 0.4),
    ]
    in_v = [bm.verts.new((*wall.xy(u, v), z2)) for u, v in inner_p]
    for i in range(len(profile) - 1):
        fs = bm.faces.new([top_v[i], top_v[i + 1], in_v[i + 1], in_v[i]])
        fs.material_index = mats["frosted"]
    ft = bm.faces.new(in_v)
    ft.material_index = mats["mullion"]

    # Tension-rod cantilevered glass canopy over main entrance
    canopy_w = min(width * 0.72, 7.6)
    canopy_y = z0 + 3.15
    wall.box("frosted", 0, depth + 1.05, canopy_y, canopy_w, 2.35, 0.12)
    wall.box("mullion", 0, depth + 1.05, canopy_y + 0.08, canopy_w + 0.18, 2.45, 0.06)
    # 2 stainless columns under canopy matching porticos.json ("admin")
    for side in (-1, 1):
        wall.box("mullion", side * (canopy_w * 0.44), depth + 0.5, z0 + 1.55, 0.24, 0.24, 3.1)
    # Interior white reception counter visible through glass
    if detail != "lod2":
        wall.box("trim", 0, depth * 0.35, z0 + 0.58, 3.8, 1.0, 1.16)


def build_admin(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """11F warm sandstone-tile tower + 2F dark-brown granite podium + octagonal glass atrium + curved crown."""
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
        "terra": idx("wenyuan_terracotta"),
        "trim": idx("cream_plaster"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "frosted": idx("frosted_glass"),
        "roof_flat": idx("dark_concrete"),
        "sign": idx("sign_admin"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.20), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, pod_h, mats["podium"])
    extrude_polygon_to_bm(bm, pts, pod_h, wall_top, mats["wall"])

    n = len(pts)
    walls = [Facade(bm, pts[i], pts[(i + 1) % n], mats, detail_level) for i in range(n)]
    # Pick West atrium edge e6 geometrically (Three.js mid (6.0, 113.5), out (-1, 0) => Blender (-1, 0), south half)
    atrium_idx = max(
        (i for i in range(n) if _edge_normal(pts, i)[0] < -0.75 and walls[i].length >= 10.0),
        key=lambda i: -_edge_mid(pts, i)[1],  # southernmost west-facing edge in Blender (-Y = South)
    )
    atrium_wall = walls[atrium_idx]

    podium_mats = {**mats, "wall": mats["podium"]}
    for i in range(n):
        if i != atrium_idx:
            add_wall_bay_detail(
                bm, pts[i], pts[(i + 1) % n], plinth_h, pod_levels, pod_fh, 4.0,
                podium_mats, spandrel_mat="plinth", ground_brick=False, detail_level=detail_level,
            )
        add_wall_bay_detail(
            bm, pts[i], pts[(i + 1) % n], pod_h, tw_levels, tw_fh, 3.8,
            mats, spandrel_mat="ochre", ground_brick=False, detail_level=detail_level,
        )
        # Thin terracotta horizontal accent stringcourses between tower floors (63568)
        if detail_level != "lod2" and walls[i].length >= 6.0:
            for lv in range(1, tw_levels, 2):
                walls[i].box("terra", 0, 0.08, pod_h + lv * tw_fh, walls[i].length + 0.14, 0.16, 0.24)
        # Signature full-height vertical glazed stairwell on long West facade
        p0, p1 = pts[i], pts[(i + 1) % n]
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        elen = math.hypot(dx, dy)
        if elen > 22.0 and _edge_normal(pts, i)[0] < -0.75:
            ang_e = math.atan2(dy, dx)
            ux, uy = dx / elen, dy / elen
            nx, ny = uy, -ux
            sx = 0.5 * (p0[0] + p1[0]) + ux * (elen * 0.18) + nx * 0.24
            sy = 0.5 * (p0[1] + p1[1]) + uy * (elen * 0.18) + ny * 0.24
            add_box_to_bm(bm, sx, sy, plinth_h + (wall_top - plinth_h) * 0.5, 4.4, 0.42, wall_top - plinth_h, ang_e, mats["glass"])
            if detail_level != "lod2":
                _add_oriented_sign(bm, 0.5 * (p0[0] + p1[0]) + ux * (elen * 0.18) + nx * 0.48, 0.5 * (p0[1] + p1[1]) + uy * (elen * 0.18) + ny * 0.48, 9.2, 5.2, 0.92, ux, uy, mats["sign"])

    # Octagonal dark-glass entrance atrium pavilion on e6 (pano 64282/front.jpg)
    spec = PORTICOS["admin"]
    _build_octagonal_glass_atrium(
        atrium_wall,
        depth=spec["depth"],
        width=min(spec["canopyW"], atrium_wall.length - 0.8),
        h_drum=5.6,
        h_skylight=1.65,
        detail=detail_level,
    )

    build_flat_roof_into_bm(bm, pts, wall_top, mats["trim"], mats["roof_flat"], mats["trim"], detail_level)

    # Curved white cantilevered roof canopy crown (photo 63568 top)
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
    apply_box_uv_meters(obj, meters_per_tile=2.4)
    return obj
