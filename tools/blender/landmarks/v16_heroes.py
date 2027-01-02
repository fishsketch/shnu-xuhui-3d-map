"""Dedicated Wenyuan-grade L1 hero builders for v1.6 campus landmarks:
- wujiao (五教 / 旅游学院, pano 64279/front.jpg & photo 63519)
- tihua-hall (体化楼, photo 63510)
- sanjiao (第三教学楼, photo 61893)
- sijiao (第四教学楼 / 文馨楼, photo 61851)
- ziweiyuan (紫薇苑食堂, photo 61895)

All entrance walls are chosen geometrically by outward normal + edge midpoint in Blender XY
(where Three.js +x East -> +X, Three.js +z South -> -Y). Never uses ambiguous OBB angles.
All porticos reuse shared dimensions from assets-src/landmarks/porticos.json.
"""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh

from ..lib.coords import Pt2, ensure_ccw
from ..lib.facade import Facade, add_box_to_bm, extrude_polygon_to_bm, offset_poly_simple
from ..lib.materials import apply_box_uv_meters
from ..lib.roof import build_flat_roof_into_bm, build_hip_roof_from_poly_into_bm
from .porticos import PORTICOS


def _edge_normal(pts: Sequence[Pt2], i: int) -> tuple[float, float]:
    a, b = pts[i], pts[(i + 1) % len(pts)]
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dy) or 1.0
    return dy / L, -dx / L


def _edge_mid(pts: Sequence[Pt2], i: int) -> tuple[float, float]:
    a, b = pts[i], pts[(i + 1) % len(pts)]
    return 0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])


def _pick_edge(pts: Sequence[Pt2], out_dir: tuple[float, float], min_len: float = 8.0, target_local: tuple[float, float] | None = None) -> int:
    best_i = 0
    best_score = -1e9
    ox, oy = out_dir
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L < min_len:
            continue
        nx, ny = _edge_normal(pts, i)
        dot = nx * ox + ny * oy
        if target_local is not None:
            mx, my = _edge_mid(pts, i)
            d = math.hypot(mx - target_local[0], my - target_local[1])
            score = dot * 60.0 - d * 1.5
        else:
            score = dot * 100.0 + min(L, 50.0) * 0.4
        if score > best_score:
            best_score = score
            best_i = i
    return best_i


def _add_sign_quad(wall: Facade, u: float, v: float, z: float, w: float, h: float, mat_key: str) -> None:
    """Outward-facing signboard quad on a Facade with exact [0, 1] UVs."""
    bm = wall.bm
    uv_lay = bm.loops.layers.uv.verify()
    hw, hh = w * 0.5, h * 0.5
    v0 = bm.verts.new((*wall.xy(u - hw, v), z - hh))
    v1 = bm.verts.new((*wall.xy(u + hw, v), z - hh))
    v2 = bm.verts.new((*wall.xy(u + hw, v), z + hh))
    v3 = bm.verts.new((*wall.xy(u - hw, v), z + hh))
    f = bm.faces.new([v0, v1, v2, v3])
    f.material_index = wall.materials[mat_key]
    for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_lay].uv = uv


def _add_ac_unit(wall: Facade, u: float, z: float, detail: str) -> None:
    """Realistic exterior split-AC condenser unit on steel brackets (lod0/lod1)."""
    if detail == "lod2":
        return
    wall.box("trim", u, 0.24, z, 0.72, 0.34, 0.52)
    wall.panel("mullion", u - 0.12, 0.415, z, 0.36, 0.36)
    if detail == "lod0":
        for su in (-0.28, 0.28):
            wall.box("mullion", u + su, 0.18, z - 0.29, 0.05, 0.36, 0.06)


def _add_exhaust_dome(bm: bmesh.types.BMesh, cx: float, cy: float, z0: float, radius: float, mat_idx: int, base_mat: int) -> None:
    """Stainless-steel spinning turbine roof ventilator (无动力风帽, ziweiyuan 61895)."""
    segs = 12
    # Square curb base
    add_box_to_bm(bm, cx, cy, z0 + 0.22, radius * 1.6, radius * 1.6, 0.44, 0.0, base_mat)
    # Dome turbine
    rings = [
        (z0 + 0.44, radius * 0.62),
        (z0 + 0.68, radius * 1.02),
        (z0 + 1.02, radius * 0.94),
        (z0 + 1.24, radius * 0.42),
    ]
    prev = None
    for zz, rr in rings:
        ring = [bm.verts.new((cx + math.cos(2 * math.pi * k / segs) * rr, cy + math.sin(2 * math.pi * k / segs) * rr, zz)) for k in range(segs)]
        if prev is not None:
            for k in range(segs):
                nk = (k + 1) % segs
                f = bm.faces.new([prev[k], prev[nk], ring[nk], ring[k]])
                f.material_index = mat_idx
                f.smooth = True
        prev = ring
    if prev is not None:
        ft = bm.faces.new(prev)
        ft.material_index = mat_idx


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


# ---------------------------------------------------------------------------
# 1. 五教 / 旅游学院 (wujiao, pano 64279/front.jpg & photo 63519)
# ---------------------------------------------------------------------------
def build_wujiao(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    plinth_h = 0.75
    levels = 6
    floor_h = 3.65
    wall_top = plinth_h + levels * floor_h  # 22.65 m

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "wall": idx("pebbledash_gray"),
        "trim": idx("cream_plaster"),
        "crimson": idx("crimson_fascia"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "frost": idx("frosted_glass"),
        "roof_flat": idx("dark_concrete"),
        "sign": idx("sign_wujiao_tourism"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.20), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["wall"])

    walls = [Facade(bm, pts[i], pts[(i + 1) % n], mats, detail_level) for i in range(n)]
    # South-facing tourism wing e4 (Three.js mid (-180.72, -249.0), center (-167.65, -253.78) => Blender local (-13.07, -4.78))
    front_idx = _pick_edge(pts, (0.17, -0.99), min_len=10.0, target_local=(-13.07, -4.78))
    front_wall = walls[front_idx]

    spec = PORTICOS["wujiao"]
    canopy_w = min(spec["canopyW"], front_wall.length - 0.8)
    door_w = min(spec["doorW"], canopy_w - 1.4)
    depth = spec["depth"]
    canopy_y = spec["canopyY"]
    canopy_t = spec["canopyThick"]

    for i, w in enumerate(walls):
        if w.length < 3.5:
            continue
        bay_w = 3.55 if i == front_idx else 3.85
        n_bays = max(2, round((w.length - 0.9) / bay_w))
        step = (w.length - 0.6) / n_bays
        if detail_level != "lod2":
            for k in range(n_bays + 1):
                u = (k - n_bays * 0.5) * step
                pw = 0.42 if k in (0, n_bays) else 0.30
                w.box("trim", u, 0.11, plinth_h + (wall_top - plinth_h) * 0.5, pw, 0.22, wall_top - plinth_h)
            w.box("trim", 0, 0.16, wall_top - 0.22, w.length + 0.3, 0.32, 0.44)
        for lv in range(levels):
            bottom = plinth_h + lv * floor_h
            wh = floor_h * (0.58 if lv else 0.54)
            z_mid = bottom + (1.92 if lv else 1.82)
            for k in range(n_bays):
                u = (k + 0.5 - n_bays * 0.5) * step
                if i == front_idx and lv == 0 and abs(u) < canopy_w * 0.48:
                    continue
                if i == front_idx and lv == 1 and abs(u) < canopy_w * 0.42:
                    # Short sill above crimson fascia
                    w.window(u, bottom + 2.48, step * 0.72, 1.45, lights=3, transom=False)
                    continue
                w.window(u, z_mid, step * 0.74, wh, lights=3, transom=True)
                if detail_level == "lod0" and lv >= 2 and (k + lv) % 3 == 0:
                    _add_ac_unit(w, u + step * 0.22, bottom + 0.78, detail_level)

    # Signature deep crimson-brown cantilevered fascia + recessed 2-column portal (64279/front.jpg)
    # Center 2 granite/concrete piers & central wooden ramp
    for k in range(3):
        sh = 0.75 * (1.0 - k / 3.0)
        front_wall.box("plinth", 0, (k + 0.5) * 0.68, sh * 0.5, door_w + 1.4 + k * 0.2, 0.68, sh)
    front_wall.box("trim", 0, 1.02, 0.38, 1.65, 2.05, 0.10)  # wooden accessibility ramp
    front_wall.box("crimson", 0, depth * 0.5, canopy_y + canopy_t * 0.5, canopy_w, depth, canopy_t)
    front_wall.box("trim", 0, depth * 0.5 + 0.04, canopy_y + canopy_t + 0.06, canopy_w + 0.22, depth + 0.16, 0.12)
    for k in range(2):
        u = (-0.5 if k == 0 else 0.5) * (canopy_w - 1.6)
        front_wall.box("plinth", u, depth - 0.7, canopy_y * 0.5, spec["pillarW"], spec["pillarW"], canopy_y)
    front_wall.ribbon(0, 2.18, door_w, 2.86, pitch=1.15, frame="mullion", v=0.18)
    front_wall.ribbon(0, 3.92, door_w, 1.05, pitch=1.8, frame="mullion", glass="frost", v=0.20)
    if detail_level != "lod2":
        _add_sign_quad(front_wall, 0, depth + 0.04, canopy_y + canopy_t * 0.52, min(canopy_w * 0.72, 7.6), canopy_t * 0.80, "sign")

    build_flat_roof_into_bm(bm, pts, wall_top, mats["trim"], mats["roof_flat"], mats["trim"], detail_level)
    # Raised rooftop stairwell penthouse (63519 top)
    fx, fy = _edge_mid(pts, front_idx)
    nx, ny = _edge_normal(pts, front_idx)
    add_box_to_bm(bm, fx - nx * 4.8, fy - ny * 4.8, wall_top + 1.5, 9.5, 6.2, 3.0, math.atan2(ny, nx) + math.pi * 0.5, mats["trim"])
    add_box_to_bm(bm, fx - nx * 4.8, fy - ny * 4.8, wall_top + 3.08, 10.1, 6.8, 0.22, math.atan2(ny, nx) + math.pi * 0.5, mats["roof_flat"])

    return _finalize(f"wujiao_{detail_level}", bm, mat_list)


# ---------------------------------------------------------------------------
# 2. 体化楼 (tihua-hall, photo 63510)
# ---------------------------------------------------------------------------
def build_tihua_hall(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    plinth_h = 0.75
    levels = 3
    floor_h = 3.75
    wall_top = plinth_h + levels * floor_h  # 12.0 m

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("dark_concrete"),
        "wall": idx("red_brick"),
        "ochre": idx("ochre_spandrel"),
        "trim": idx("cream_plaster"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "slate": idx("slate_tile"),
        "sign": idx("sign_tihua"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.22), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["wall"])

    walls = [Facade(bm, pts[i], pts[(i + 1) % n], mats, detail_level) for i in range(n)]
    # South long facade e1 (74.8m facing plane-tree avenue, out=(0.16, -0.99) in Blender)
    front_idx = _pick_edge(pts, (0.16, -0.99), min_len=35.0)
    front_wall = walls[front_idx]

    spec = PORTICOS["tihua-hall"]
    canopy_w = min(spec["canopyW"], front_wall.length - 2.0)
    door_w = min(spec["doorW"], canopy_w - 1.4)
    depth = spec["depth"]
    canopy_y = spec["canopyY"]
    canopy_t = spec["canopyThick"]

    for i, w in enumerate(walls):
        if w.length < 4.0:
            continue
        n_bays = max(2, round((w.length - 1.0) / 3.8))
        step = (w.length - 0.8) / n_bays
        if detail_level != "lod2":
            for k in range(n_bays + 1):
                u = (k - n_bays * 0.5) * step
                w.box("wall", u, 0.14, plinth_h + (wall_top - plinth_h) * 0.5, 0.55 if k in (0, n_bays) else 0.42, 0.28, wall_top - plinth_h)
            # Crisp overhanging white eave cornice
            w.box("trim", 0, 0.20, wall_top - 0.14, w.length + 0.5, 0.42, 0.28)
        for lv in range(levels):
            bottom = plinth_h + lv * floor_h
            for k in range(n_bays):
                u = (k + 0.5 - n_bays * 0.5) * step
                if i == front_idx and lv == 0 and abs(u) < canopy_w * 0.52:
                    continue
                # Signature bright ochre-yellow horizontal window-spandrel band (63510)
                if lv >= 1:
                    w.panel("ochre", u, 0.06, bottom + 0.62, step - 0.44, 1.08)
                else:
                    w.panel("ochre", u, 0.06, bottom + 0.54, step - 0.44, 0.90)
                w.window(u, bottom + 2.18, step * 0.72, 2.02, lights=3, transom=True)
                if detail_level == "lod0" and lv >= 1 and (k + lv) % 4 == 0:
                    _add_ac_unit(w, u + step * 0.18, bottom + 0.68, detail_level)

    # Dark charcoal-granite projecting 1F foyer + flat concrete canopy (63510)
    # Split left/right granite piers leaving the central glass double-door bay completely open!
    for k in range(3):
        sh = 0.75 * (1.0 - k / 3.0)
        front_wall.box("plinth", 0, (k + 0.5) * 0.72, sh * 0.5, canopy_w + k * 0.24, 0.72, sh)
    pier_span = max(1.1, (canopy_w - door_w) * 0.5)
    for side in (-1, 1):
        front_wall.box("plinth", side * (door_w * 0.5 + pier_span * 0.5), depth * 0.38, canopy_y * 0.5, pier_span, depth * 0.76, canopy_y)
    front_wall.box("plinth", 0, depth * 0.5, canopy_y + canopy_t * 0.5, canopy_w + 0.8, depth + 0.4, canopy_t)
    front_wall.box("trim", 0, depth * 0.5 + 0.04, canopy_y + canopy_t + 0.07, canopy_w + 0.9, depth + 0.5, 0.14)
    for k in range(2):
        u = (-0.5 if k == 0 else 0.5) * (canopy_w - 1.6)
        front_wall.box("plinth", u, depth - 0.7, canopy_y * 0.5, spec["pillarW"], spec["pillarW"], canopy_y)
    front_wall.ribbon(0, 2.22, door_w, 2.95, pitch=1.18, frame="mullion", v=0.32)
    if detail_level != "lod2":
        _add_sign_quad(front_wall, 0, depth + 0.25, canopy_y + canopy_t * 0.5, min(canopy_w * 0.68, 6.2), 0.72, "sign")

    # Dark slate pitched hip roof with overhanging white soffit
    build_hip_roof_from_poly_into_bm(
        bm, pts, wall_top,
        slope_rad=math.radians(24.0),
        overhang=0.72,
        roof_mat_idx=mats["slate"],
        trim_mat_idx=mats["trim"],
        fascia_mat_idx=mats["mullion"],
        detail_level=detail_level,
    )
    return _finalize(f"tihua-hall_{detail_level}", bm, mat_list)


# ---------------------------------------------------------------------------
# 3. 第三教学楼 (sanjiao, photo 61893)
# ---------------------------------------------------------------------------
def build_sanjiao(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    plinth_h = 0.75
    levels = 5
    floor_h = 3.68
    wall_top = plinth_h + levels * floor_h  # 19.15 m

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "wall": idx("cream_plaster"),
        "trim": idx("cream_plaster"),
        "sand": idx("sandstone_tower"),
        "terra": idx("wenyuan_terracotta"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "roof_flat": idx("dark_concrete"),
        "sign": idx("sign_sanjiao"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.22), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["wall"])

    walls = [Facade(bm, pts[i], pts[(i + 1) % n], mats, detail_level) for i in range(n)]
    # South long facade e7 (Three.js mid (383.15, -3.24), 63.8m)
    front_idx = _pick_edge(pts, (0.01, -1.0), min_len=35.0)
    front_wall = walls[front_idx]

    spec = PORTICOS["sanjiao"]
    canopy_w = min(spec["canopyW"], front_wall.length - 4.0)
    door_w = min(spec["doorW"], canopy_w - 1.6)
    depth = spec["depth"]
    canopy_y = spec["canopyY"]
    canopy_t = spec["canopyThick"]

    for i, w in enumerate(walls):
        if w.length < 4.0:
            continue
        n_bays = max(2, round((w.length - 1.0) / 3.9))
        step = (w.length - 0.8) / n_bays
        if detail_level != "lod2":
            for k in range(n_bays + 1):
                u = (k - n_bays * 0.5) * step
                w.box("wall", u, 0.09, plinth_h + (wall_top - plinth_h) * 0.5, 0.34, 0.18, wall_top - plinth_h)
            w.box("trim", 0, 0.16, wall_top - 0.20, w.length + 0.3, 0.32, 0.40)
        for lv in range(levels):
            bottom = plinth_h + lv * floor_h
            for k in range(n_bays):
                u = (k + 0.5 - n_bays * 0.5) * step
                if i == front_idx and lv == 0 and abs(u) < canopy_w * 0.50:
                    continue
                # Subtle recessed cream sill & warm reddish-brown gridded windows (61893)
                w.window(u, bottom + 2.04, step * 0.72, 2.08, lights=3, transom=True)
                if detail_level == "lod0" and lv >= 1 and (k + lv) % 4 == 1:
                    _add_ac_unit(w, u + step * 0.24, bottom + 0.74, detail_level)

    # Warm sandstone 4-pier entrance portico with red-framed glass double doors (61893)
    for k in range(3):
        sh = 0.75 * (1.0 - k / 3.0)
        front_wall.box("plinth", 0, (k + 0.5) * 0.72, sh * 0.5, canopy_w + 0.8 + k * 0.22, 0.72, sh)
    front_wall.box("sand", 0, depth * 0.5, canopy_y + canopy_t * 0.5, canopy_w, depth, canopy_t)
    front_wall.box("trim", 0, depth * 0.5 + 0.05, canopy_y + canopy_t + 0.08, canopy_w + 0.28, depth + 0.20, 0.16)
    for k in range(spec["columns"]):
        u = (k / (spec["columns"] - 1) - 0.5) * (canopy_w - 1.6)
        front_wall.box("sand", u, depth - 0.7, canopy_y * 0.5, spec["pillarW"], spec["pillarW"], canopy_y)
        front_wall.box("plinth", u, depth - 0.7, 0.22, spec["pillarW"] + 0.08, spec["pillarW"] + 0.08, 0.44)
    # Warm reddish-brown framed glass double doors (frame recessed behind glass to prevent occlusion)
    front_wall.box("terra", 0, 0.10, 2.4, door_w + 0.8, 0.18, 3.3)
    front_wall.ribbon(0, 2.22, door_w, 2.86, pitch=1.12, frame="terra", v=0.22)
    if detail_level != "lod2":
        _add_sign_quad(front_wall, 0, depth + 0.04, canopy_y + canopy_t * 0.5, min(canopy_w * 0.62, 6.8), 0.58, "sign")

    # Flat parapet roof (replacing wrong red hip roof!) + raised central stairwell penthouse
    build_flat_roof_into_bm(bm, pts, wall_top, mats["trim"], mats["roof_flat"], mats["trim"], detail_level)
    fx, fy = _edge_mid(pts, front_idx)
    nx, ny = _edge_normal(pts, front_idx)
    ang = math.atan2(ny, nx) + math.pi * 0.5
    add_box_to_bm(bm, fx - nx * 6.5, fy - ny * 6.5, wall_top + 1.9, 11.2, 6.4, 3.8, ang, mats["wall"])
    add_box_to_bm(bm, fx - nx * 6.5, fy - ny * 6.5, wall_top + 3.9, 11.7, 6.9, 0.24, ang, mats["trim"])

    return _finalize(f"sanjiao_{detail_level}", bm, mat_list)


# ---------------------------------------------------------------------------
# 4. 第四教学楼 / 文馨楼 (sijiao, photo 61851)
# ---------------------------------------------------------------------------
def build_sijiao(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    plinth_h = 0.75
    levels = 5
    floor_h = 3.70
    wall_top = plinth_h + levels * floor_h  # 19.25 m

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("dark_concrete"),
        "wall": idx("wenyuan_terracotta"),
        "brick": idx("red_brick"),
        "louver": idx("timber_louver"),
        "trim": idx("cream_plaster"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "roof_flat": idx("dark_concrete"),
        "sign": idx("sign_sijiao"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.20), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["wall"])

    walls = [Facade(bm, pts[i], pts[(i + 1) % n], mats, detail_level) for i in range(n)]
    # North facade e0 facing 文馨路 (Three.js mid (213.19, 146.25), out=(0.01, +1.0) in Blender)
    front_idx = _pick_edge(pts, (0.01, 1.0), min_len=30.0)
    front_wall = walls[front_idx]

    spec = PORTICOS["sijiao"]
    canopy_w = min(spec["canopyW"], front_wall.length - 4.0)
    door_w = min(spec["doorW"], canopy_w - 1.6)
    depth = spec["depth"]
    canopy_y = spec["canopyY"]
    canopy_t = spec["canopyThick"]

    for i, w in enumerate(walls):
        if w.length < 4.0:
            continue
        n_bays = max(2, round((w.length - 1.0) / 4.2))
        step = (w.length - 0.8) / n_bays
        # Vertical terracotta brick fins dividing bays
        if detail_level != "lod2":
            for k in range(n_bays + 1):
                u = (k - n_bays * 0.5) * step
                w.box("brick", u, 0.14, plinth_h + (wall_top - plinth_h) * 0.5, 0.42, 0.28, wall_top - plinth_h)
            w.box("mullion", 0, 0.22, wall_top - 0.16, w.length + 0.3, 0.42, 0.32)
        for lv in range(levels):
            bottom = plinth_h + lv * floor_h
            for k in range(n_bays):
                u = (k + 0.5 - n_bays * 0.5) * step
                if i == front_idx and lv == 0 and abs(u) < canopy_w * 0.52:
                    continue
                if lv in (0, 1):
                    # Warm horizontal wooden-louver sun-shading screens wrapping 1F–2F (61851)
                    w.ribbon(u, bottom + 2.05, step - 0.46, 2.38, pitch=1.4, frame="mullion", v=0.04)
                    w.panel("louver", u, 0.22, bottom + 1.12, step - 0.42, 0.86)
                else:
                    w.ribbon(u, bottom + 2.06, step - 0.46, 2.18, pitch=1.45, frame="mullion", v=0.04)
                    w.panel("brick", u, 0.06, bottom + 0.54, step - 0.42, 0.90)

    # Full-height projecting glazed corner stairwell tower (61851 top right!)
    tower_u = front_wall.length * 0.5 - 3.6
    tower_top = wall_top + 2.8
    front_wall.box("brick", tower_u, 1.4, tower_top * 0.5, 6.2, 2.8, tower_top)
    front_wall.ribbon(tower_u, plinth_h + (tower_top - plinth_h) * 0.5, 5.2, tower_top - plinth_h - 0.8, pitch=1.7, frame="mullion", v=2.82)
    front_wall.box("mullion", tower_u, 1.45, tower_top + 0.14, 6.6, 3.2, 0.28)

    # Shared North entrance portico on e0
    for k in range(3):
        sh = 0.75 * (1.0 - k / 3.0)
        front_wall.box("plinth", 0, (k + 0.5) * 0.72, sh * 0.5, canopy_w + 0.6 + k * 0.2, 0.72, sh)
    front_wall.box("brick", 0, depth * 0.5, canopy_y + canopy_t * 0.5, canopy_w, depth, canopy_t)
    front_wall.box("mullion", 0, depth * 0.5 + 0.05, canopy_y + canopy_t + 0.06, canopy_w + 0.24, depth + 0.18, 0.12)
    for k in range(2):
        u = (-0.5 if k == 0 else 0.5) * (canopy_w - 1.6)
        front_wall.box("plinth", u, depth - 0.7, canopy_y * 0.5, spec["pillarW"], spec["pillarW"], canopy_y)
    front_wall.ribbon(0, 2.22, door_w, 2.88, pitch=1.18, frame="mullion", v=0.22)
    if detail_level != "lod2":
        _add_sign_quad(front_wall, 0, depth + 0.04, canopy_y + canopy_t * 0.5, min(canopy_w * 0.66, 6.8), 0.58, "sign")

    build_flat_roof_into_bm(bm, pts, wall_top, mats["mullion"], mats["roof_flat"], mats["louver"], detail_level)
    return _finalize(f"sijiao_{detail_level}", bm, mat_list)


# ---------------------------------------------------------------------------
# 5. 紫薇苑食堂 (ziweiyuan, photo 61895)
# ---------------------------------------------------------------------------
def build_ziweiyuan(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    plinth_h = 0.70
    levels = 2
    floor_h = 4.35
    wall_top = plinth_h + levels * floor_h  # 9.40 m

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "wall": idx("wenyuan_terracotta"),
        "trim": idx("cream_tile"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "metal": idx("city_wall_cool"),
        "roof_flat": idx("dark_concrete"),
        "sign": idx("sign_ziweiyuan"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.20), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["wall"])

    walls = [Facade(bm, pts[i], pts[(i + 1) % n], mats, detail_level) for i in range(n)]
    # West main canteen frontage e5 facing East Stadium (Three.js out=(-1.0, 0.01) => Blender (-1, 0))
    front_idx = _pick_edge(pts, (-1.0, 0.0), min_len=40.0)
    front_wall = walls[front_idx]

    spec = PORTICOS["ziweiyuan"]
    canopy_w = min(spec["canopyW"], front_wall.length - 6.0)
    door_w = min(spec["doorW"], canopy_w - 1.6)
    depth = spec["depth"]
    canopy_y = spec["canopyY"]
    canopy_t = spec["canopyThick"]

    for i, w in enumerate(walls):
        if w.length < 6.0:
            continue
        n_bays = max(2, round((w.length - 1.4) / 14.0))
        step = (w.length - 1.2) / n_bays
        # Wide cream ceramic-tile parapet frieze & tall vertical corner/bay pilasters (61895)
        w.box("trim", 0, 0.14, wall_top - 0.56, w.length + 0.32, 0.28, 1.12)
        if detail_level != "lod2":
            for k in range(n_bays + 1):
                u = (k - n_bays * 0.5) * step
                pw = 1.15 if k in (0, n_bays) else 0.78
                w.box("trim", u, 0.14, plinth_h + (wall_top - plinth_h) * 0.5, pw, 0.28, wall_top - plinth_h)
        for lv in range(levels):
            bottom = plinth_h + lv * floor_h
            for k in range(n_bays):
                u = (k + 0.5 - n_bays * 0.5) * step
                if i == front_idx and lv == 0 and abs(u) < canopy_w * 0.52:
                    continue
                # Continuous wide dark-mullioned horizontal ribbon windows
                w.ribbon(u, bottom + 2.38, step - 1.4, 2.25, pitch=1.55, frame="mullion", v=0.04)
                if detail_level == "lod0" and lv == 1 and k == n_bays - 1:
                    _add_ac_unit(w, u + step * 0.26, bottom + 0.85, detail_level)
                    _add_ac_unit(w, u + step * 0.34, bottom + 0.85, detail_level)

    # Cream ceramic-tile main entrance portico on West frontage e5
    for k in range(3):
        sh = 0.70 * (1.0 - k / 3.0)
        front_wall.box("plinth", 0, (k + 0.5) * 0.70, sh * 0.5, canopy_w + 0.6 + k * 0.2, 0.70, sh)
    front_wall.box("trim", 0, depth * 0.5, canopy_y + canopy_t * 0.5, canopy_w, depth, canopy_t)
    front_wall.box("mullion", 0, depth * 0.5 + 0.04, canopy_y + canopy_t + 0.05, canopy_w + 0.18, depth + 0.16, 0.10)
    for k in range(2):
        u = (-0.5 if k == 0 else 0.5) * (canopy_w - 1.6)
        front_wall.box("trim", u, depth - 0.7, canopy_y * 0.5, spec["pillarW"], spec["pillarW"], canopy_y)
    front_wall.ribbon(0, 2.15, door_w, 2.86, pitch=1.2, frame="mullion", v=0.22)
    if detail_level != "lod2":
        _add_sign_quad(front_wall, 0, depth + 0.04, canopy_y + canopy_t * 0.5, min(canopy_w * 0.62, 6.2), 0.56, "sign")

    build_flat_roof_into_bm(bm, pts, wall_top, mats["trim"], mats["roof_flat"], mats["metal"], detail_level)
    # 4 rooftop stainless-steel turbine exhaust ventilators (无动力风帽, 61895)
    if detail_level != "lod2":
        fx, fy = _edge_mid(pts, front_idx)
        nx, ny = _edge_normal(pts, front_idx)
        ux, uy = -ny, nx
        for k in range(4):
            off_u = (k - 1.5) * 8.5
            _add_exhaust_dome(bm, fx - nx * 12.0 + ux * off_u, fy - ny * 12.0 + uy * off_u, wall_top + 0.05, 0.72, mats["metal"], mats["plinth"])

    return _finalize(f"ziweiyuan_{detail_level}", bm, mat_list)
