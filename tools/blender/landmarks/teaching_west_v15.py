"""Dedicated Wenyuan-grade L1 hero builders for 六教/商学院 (liujiao) and 二教/数理学院 (erjiao).

Calibrated against:
- liujiao: official-data/panorama-reference/64283/front.jpg & photo 63493
  (2-story 3-bay red-brick open structural portal frame, cream inset plaque panel,
   wide granite steps + center ramp, recessed 3-bay glass lobby, slatted AC cages)
- erjiao: official-data/panorama-reference/64278/front.jpg & photo 63508
  (thick red-brick cantilevered fascia, 4 reddish-brown granite square piers,
   3 granite steps + right ramp, recessed glass doors, dark-steel slatted AC balconies)
Both reuse exact shared entrance specs from assets-src/landmarks/porticos.json.
"""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh

from ..lib.coords import Pt2, ensure_ccw
from ..lib.facade import Facade, extrude_polygon_to_bm, offset_poly_simple
from ..lib.materials import apply_box_uv_meters
from ..lib.roof import build_hip_roof_from_poly_into_bm
from .porticos import PORTICOS, build_portico


def _add_slatted_ac_cage(
    wall: Facade,
    u: float,
    z: float,
    width: float,
    height: float,
    depth: float,
    detail: str,
) -> None:
    """Dark-steel horizontal slatted AC condenser cage / balcony louver (64283 & 64278)."""
    if detail == "lod2":
        return
    # Top/bottom perimeter & side bars
    wall.box("mullion", u, depth * 0.5, z - height * 0.5 + 0.04, width, depth, 0.06)
    wall.box("mullion", u, depth * 0.5, z + height * 0.5 - 0.04, width, depth, 0.06)
    for side in (-1, 1):
        wall.box("mullion", u + side * (width * 0.5 - 0.03), depth * 0.5, z, 0.06, depth, height)
    # Horizontal louvers on front face
    n_slats = 5 if detail == "lod0" else 3
    for k in range(n_slats):
        zz = z - height * 0.40 + (height * 0.80) * (k / max(1, n_slats - 1))
        wall.box("mullion", u, depth, zz, width - 0.06, 0.05, 0.055)


def _edge_normal(pts: Sequence[Pt2], i: int) -> tuple[float, float]:
    a, b = pts[i], pts[(i + 1) % len(pts)]
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dy) or 1.0
    return dy / L, -dx / L


def _finalize(name: str, bm: bmesh.types.BMesh, mat_list: list[bpy.types.Material]) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    apply_box_uv_meters(obj, meters_per_tile=2.4)
    obj.data.validate(verbose=False)
    obj.data.calc_loop_triangles()
    return obj


def build_liujiao(
    poly_xy: Sequence[Pt2],
    mat_map: dict[str, bpy.types.Material],
    detail_level: str = "lod0",
) -> bpy.types.Object:
    """4F red-brick 6th Teaching Bldg (商学院) with south-facing 2F open terracotta portal frame."""
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    plinth_h = 0.75
    levels = 4
    floor_h = 3.6
    wall_top = plinth_h + levels * floor_h  # 15.15 m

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
        "brick": idx("red_brick"),
        "terra": idx("wenyuan_terracotta"),
        "trim": idx("cream_plaster"),
        "cream": idx("cream_plaster"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "frost": idx("frosted_glass"),
        "slate": idx("slate_tile"),
        "roof_flat": idx("dark_concrete"),
        "sign": idx("sign_liujiao"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.22), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["brick"])

    walls = [Facade(bm, pts[i], pts[(i + 1) % n], mats, detail_level) for i in range(n)]
    south_candidates = [i for i in range(n) if _edge_normal(pts, i)[1] < -0.7 and walls[i].length >= 25.0]
    south_idx = max(south_candidates, key=lambda i: walls[i].length)
    south_wall = walls[south_idx]

    # Cornice bands & windows on all walls (skip central portal zone on south_wall)
    for i, wall in enumerate(walls):
        w = wall.length
        if detail_level != "lod2":
            wall.box("trim", 0.0, 0.08, wall_top - 0.14, w + 0.24, 0.26, 0.24)
            wall.box("plinth", 0.0, 0.04, plinth_h + floor_h, w + 0.10, 0.12, 0.16)
        n_bays = max(2, int(round((w - 2.6) / 3.85)))
        span = w - 2.8
        bw = span / n_bays
        for lv in range(levels):
            z = plinth_h + lv * floor_h + 1.92
            for k in range(n_bays):
                u = -span * 0.5 + (k + 0.5) * bw
                if i == south_idx and lv <= 1 and abs(u) < 7.2:
                    continue
                wall.window(u, z, min(2.45, bw - 0.95), 2.15 if lv else 2.28, lights=3, frame="mullion")
                if detail_level == "lod0" and lv >= 1 and (k % 2 == 0):
                    _add_slatted_ac_cage(wall, u + 0.35, z - 1.38, 1.15, 0.68, 0.52, detail_level)

    # Shared 4-pier portico frame on south_wall (e3, mid=[28.955,-53.485])
    ps = PORTICOS["liujiao"]
    depth = ps["depth"]        # 3.4
    canopy_w = ps["canopyW"]   # 13.0
    canopy_y = ps["canopyY"]   # 4.8
    canopy_t = ps["canopyThick"]  # 0.72
    build_portico(south_wall, "liujiao")

    # Iconic 2-story 3-bay open red-brick/terracotta structural portal frame (pano 64283)
    frame_h = 8.95
    frame_d = 0.68
    frame_v = depth - 0.7
    # Extend the 4 portico piers up to frame_h=8.95m (exact u=[-5.7,-1.9,1.9,5.7])
    for u_p in (-5.7, -1.9, 1.9, 5.7):
        south_wall.box("terra", u_p, frame_v, canopy_y + (frame_h - canopy_y) * 0.5, 0.62, frame_d, frame_h - canopy_y)
    # Upper portal top beam + mid crossbar wrapping canopy
    south_wall.box("terra", 0.0, frame_v, frame_h, canopy_w + 0.25, frame_d + 0.08, 0.72)
    south_wall.box("terra", 0.0, depth - 0.14, canopy_y + canopy_t * 0.5, canopy_w + 0.22, 0.16, canopy_t)
    # Side return beams tying frame back to facade
    if detail_level != "lod2":
        for side in (-1, 1):
            south_wall.box("terra", side * 5.7, frame_v * 0.5, frame_h, 0.56, frame_v, 0.62)
        # Warm cream center plaque panel holding sign_liujiao (pano 64283)
        south_wall.box("cream", 0.0, frame_v + 0.06, 6.95, 3.85, 0.34, 3.15)
        south_wall.sign(0.0, frame_v + 0.26, 6.95, 3.45, 0.92)
        # Ground-floor flanking lobby glass walls on both sides of the central doors
        for side in (-1, 1):
            south_wall.ribbon(side * 4.2, 2.2, 2.8, 2.95, pitch=1.1, frame="mullion", v=0.14)
        # Central wheelchair ramp flush with steps
        south_wall.box("plinth", 0.0, 1.45, 0.34, 1.85, 2.75, 0.16)

    # Dark-slate hipped roof
    build_hip_roof_from_poly_into_bm(
        bm, pts, wall_top, math.radians(24.0), 0.62,
        mats["slate"], mats["trim"], mats["mullion"], detail_level=detail_level,
    )
    return _finalize(f"liujiao_{detail_level}", bm, mat_list)


def build_erjiao(
    poly_xy: Sequence[Pt2],
    mat_map: dict[str, bpy.types.Material],
    detail_level: str = "lod0",
) -> bpy.types.Object:
    """5F red-brick 2nd Teaching Bldg (数理学院) with thick red-brick canopy & 4 granite piers (pano 64278)."""
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    plinth_h = 0.75
    levels = 5
    floor_h = 3.6
    wall_top = plinth_h + levels * floor_h  # 18.75 m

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
        "brick": idx("red_brick"),
        "granite": idx("dark_brown_granite"),
        "trim": idx("cream_plaster"),
        "cream": idx("cream_plaster"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "frost": idx("frosted_glass"),
        "slate": idx("slate_tile"),
        "roof_flat": idx("dark_concrete"),
        "sign": idx("sign_erjiao"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.22), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["brick"])

    walls = [Facade(bm, pts[i], pts[(i + 1) % n], mats, detail_level) for i in range(n)]
    south_idx = max((i for i in range(n) if _edge_normal(pts, i)[1] < -0.7), key=lambda i: walls[i].length)
    south_wall = walls[south_idx]

    for i, wall in enumerate(walls):
        w = wall.length
        if detail_level != "lod2":
            wall.box("trim", 0.0, 0.08, wall_top - 0.14, w + 0.24, 0.26, 0.24)
        n_bays = max(2, int(round((w - 2.4) / 3.65)))
        span = w - 2.6
        bw = span / n_bays
        for lv in range(levels):
            z = plinth_h + lv * floor_h + 1.92
            for k in range(n_bays):
                u = -span * 0.5 + (k + 0.5) * bw
                if i == south_idx and lv == 0 and abs(u) < 6.4:
                    continue
                wall.window(u, z, min(2.42, bw - 0.88), 2.22, lights=3, frame="mullion")
                # Flanking slatted AC balcony cages matching pano 64278
                if detail_level != "lod2" and i == south_idx and lv >= 1 and 6.8 <= abs(u) <= 13.5:
                    _add_slatted_ac_cage(wall, u, z - 0.92, 2.25, 0.72, 0.56, detail_level)

    # Shared 4-pier portico on south_wall (e6, mid=[-166.685,-163.955])
    ps = PORTICOS["erjiao"]
    depth = ps["depth"]        # 3.6
    canopy_w = ps["canopyW"]   # 13.0
    canopy_y = ps["canopyY"]   # 4.7
    canopy_t = ps["canopyThick"]  # 1.05
    build_portico(south_wall, "erjiao")

    # Thick red-brick cantilevered fascia + 4 reddish-brown granite pier sleeves (pano 64278)
    south_wall.box("brick", 0.0, depth - 0.12, canopy_y + canopy_t * 0.5, canopy_w + 0.26, 0.14, canopy_t - 0.04)
    for side in (-1, 1):
        south_wall.box("brick", side * (canopy_w * 0.5 + 0.13), depth * 0.5 - 0.15, canopy_y + canopy_t * 0.5, 0.12, depth + 0.24, canopy_t - 0.04)
    for u_p in (-5.7, -1.9, 1.9, 5.7):
        south_wall.box("granite", u_p, depth - 0.7, canopy_y * 0.5, 0.58, 0.58, canopy_y - 0.08)
    if detail_level != "lod2":
        south_wall.sign(0.0, depth - 0.02, canopy_y + canopy_t * 0.5, 6.4, 0.78)
        # Right-side accessible ramp matching pano 64278
        south_wall.box("plinth", 7.8, 1.45, 0.34, 2.6, 2.4, 0.16)

    # Dark-slate hipped roof
    build_hip_roof_from_poly_into_bm(
        bm, pts, wall_top, math.radians(24.0), 0.62,
        mats["slate"], mats["trim"], mats["mullion"], detail_level=detail_level,
    )
    return _finalize(f"erjiao_{detail_level}", bm, mat_list)
