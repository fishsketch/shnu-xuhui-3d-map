"""Dedicated L1 procedural builder for 音乐厅 (concert-hall) from concert-hall.spec.json."""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Sequence
import bpy
import bmesh
from mathutils import Matrix

from ..lib.coords import Pt2, compute_obb_frame, ensure_ccw
from ..lib.facade import Facade, add_box_to_bm, add_wall_bay_detail, extrude_polygon_to_bm, offset_poly_simple
from ..lib.materials import apply_box_uv_meters
from ..lib.roof import add_pitched_bar_roof_into_bm
from .porticos import PORTICOS

ROOT = Path(__file__).resolve().parents[3]
SPEC_PATH = ROOT / "assets-src" / "landmarks" / "concert-hall.spec.json"


def _add_cylinder(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    z0: float,
    z1: float,
    r_bot: float,
    r_top: float,
    segs: int,
    mat_idx: int,
    smooth: bool = True,
) -> None:
    bot = []
    top = []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        bot.append(bm.verts.new((cx + ca * r_bot, cy + sa * r_bot, z0)))
        top.append(bm.verts.new((cx + ca * r_top, cy + sa * r_top, z1)))
    for i in range(segs):
        j = (i + 1) % segs
        f = bm.faces.new([bot[i], bot[j], top[j], top[i]])
        f.material_index = mat_idx
        f.smooth = smooth
    bm.faces.new(list(reversed(bot))).material_index = mat_idx
    bm.faces.new(top).material_index = mat_idx


def _add_palace_lantern(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    z_top: float,
    radius: float,
    height: float,
    red_idx: int,
    gold_idx: int,
    dark_idx: int,
    detail: str,
) -> None:
    """Traditional crimson lantern hanging beneath the canopy (photo 61847)."""
    if detail == "lod2":
        _add_cylinder(bm, cx, cy, z_top - 0.55 - height, z_top - 0.55, radius * 0.78, radius * 0.78, 8, red_idx)
        return
    segs = 14 if detail == "lod0" else 8
    rod_len = 0.52
    # Hanging rod
    _add_cylinder(bm, cx, cy, z_top - rod_len, z_top, 0.025, 0.025, 6, dark_idx)
    zc = z_top - rod_len - height * 0.5
    # Gold top & bottom collars
    _add_cylinder(bm, cx, cy, z_top - rod_len - 0.09, z_top - rod_len + 0.02, radius * 0.44, radius * 0.36, segs, gold_idx)
    _add_cylinder(bm, cx, cy, zc - height * 0.5 - 0.04, zc - height * 0.5 + 0.08, radius * 0.36, radius * 0.44, segs, gold_idx)
    # Ribbed ellipsoid body (3 stacked tapered bands)
    rings = [(-0.5, 0.46), (-0.28, 0.88), (0.0, 1.0), (0.28, 0.88), (0.5, 0.46)]
    ring_verts = []
    for t, rf in rings:
        zz = zc + t * height
        rr = radius * rf
        ring_verts.append([bm.verts.new((cx + math.cos(2 * math.pi * i / segs) * rr,
                                         cy + math.sin(2 * math.pi * i / segs) * rr, zz)) for i in range(segs)])
    for r_i in range(len(ring_verts) - 1):
        a, b = ring_verts[r_i], ring_verts[r_i + 1]
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new([a[i], a[j], b[j], b[i]])
            f.material_index = red_idx
            f.smooth = True
    # Golden tassel
    _add_cylinder(bm, cx, cy, zc - height * 0.5 - 0.48, zc - height * 0.5 - 0.04, 0.055, 0.032, 6, gold_idx)


def build_concert_hall(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """Dedicated photo-61847 hero builder for 音乐厅 with West-facing entrance & shared column coords."""
    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    pspec = PORTICOS["concert-hall"]
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    plinth_h = 0.75
    eave_h = spec["eaveHeight"]      # 9.6
    ridge_h = spec["ridgeHeight"]    # 2.8

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "trim": idx("plinth_stone"),
        "cream": idx("cream_plaster"),
        "wall": idx("cream_plaster"),
        "brick": idx("red_brick"),
        "red": idx("shop_red"),
        "gable_red": idx("red_gable"),
        "dark": idx("dark_concrete"),
        "slate": idx("slate_tile"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "gold": idx("gold_trim"),
        "sign": idx("sign_concert"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    walls = [Facade(bm, pts[i], pts[(i + 1) % n], mats, detail_level) for i in range(n)]

    # Locate the exact WEST entrance wall geometrically (prevents OBB angle+pi inversion!)
    def edge_normal(i: int) -> tuple[float, float]:
        a, b = pts[i], pts[(i + 1) % n]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy) or 1.0
        return dy / L, -dx / L

    west_idx = min(range(n), key=lambda i: 0.5 * (pts[i][0] + pts[(i + 1) % n][0]))
    west_wall = walls[west_idx]
    east_idx = max(range(n), key=lambda i: 0.5 * (pts[i][0] + pts[(i + 1) % n][0]))

    # 1. Granite plinth + crisp white stucco main auditorium shell + light-gray dado band (photo 61847)
    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.22), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, eave_h, mats["cream"])
    if detail_level != "lod2":
        for wall in walls:
            wall.box("plinth", 0.0, 0.04, plinth_h + 0.28, wall.length + 0.14, 0.12, 0.56)
            wall.box("gable_red", 0.0, 0.08, eave_h - 0.12, wall.length + 0.24, 0.22, 0.24)

    # 2. Long side walls: recessed red-brick window piers + tall divided-light auditorium windows (photo 61847)
    for i, wall in enumerate(walls):
        if i in (west_idx, east_idx):
            continue
        w = wall.length
        n_bays = 7
        span = w - 3.6
        bw = span / n_bays
        for k in range(n_bays + 1):
            u_p = -span * 0.5 + k * bw
            wall.box("cream", u_p, 0.14, plinth_h + (eave_h - plinth_h) * 0.5, 0.72, 0.30, eave_h - plinth_h)
        for k in range(n_bays):
            u_b = -span * 0.5 + (k + 0.5) * bw
            wall.box("brick", u_b, 0.03, plinth_h + (eave_h - plinth_h) * 0.5, bw - 0.76, 0.08, eave_h - plinth_h - 0.35)
            wall.window(u_b, 6.25, bw - 1.25, 3.35, lights=3, frame="mullion", v=0.07)
            if detail_level == "lod0" and k < 3:
                wall.window(u_b, 2.75, bw - 1.55, 2.25, lights=2, frame="mullion", v=0.07)

    # East rear service wall
    east_wall = walls[east_idx]
    for k in (-1, 0, 1):
        east_wall.window(k * 4.4, 5.8, 2.6, 2.4, lights=2, frame="mullion", v=0.05)

    # 3. Signature West Entrance (photo 61847 + shared porticos.json)
    c_w = pspec["canopyW"]        # 14.5
    c_d = pspec["depth"]          # 4.8
    c_z = pspec["canopyY"]        # 5.4
    c_h = pspec["canopyThick"]    # 1.1
    col_span = pspec["columnSpan"]  # 11.2 -> u = +-5.6
    col_v = c_d - pspec["columnInset"]  # 3.9
    col_r = pspec["pillarW"] * 0.5      # 0.38

    # Upper clerestory twin windows framed by red-brick piers above canopy (photo 61847 left)
    for u_top in (-4.4, -1.6, 1.6, 4.4):
        west_wall.box("brick", u_top, 0.08, 7.85, 0.56, 0.22, 2.95)
    for u_win in (-3.0, 3.0):
        west_wall.window(u_win, 7.85, 2.15, 2.35, lights=2, frame="mullion", v=0.06)

    # 3 wide reddish-brown granite entrance steps
    for s in range(3):
        sh = 0.16 * (3 - s)
        step_d = 1.65 + s * 0.52
        west_wall.box("gable_red", 0.0, step_d * 0.5 + 0.05, sh * 0.5, c_w * 0.90 + s * 0.38, step_d, sh)

    # Recessed wooden-framed double glass doors + red-brick portal piers (photo 61847)
    for dy in (-3.0, 0.0, 3.0):
        west_wall.window(dy, 2.65, 2.45, 3.85, lights=2, frame="mullion", v=0.05, sill=False)
    for py in (-4.8, -1.6, 1.6, 4.8):
        west_wall.box("brick", py, 0.18, 2.85, 0.58, 0.42, 4.9)

    # Dark concrete cantilevered canopy with crisp beveled top cornice trim (photo 61847)
    west_wall.box("dark", 0.0, c_d * 0.5 - 0.05, c_z + c_h * 0.5, c_w, c_d, c_h)
    if detail_level != "lod2":
        west_wall.box("plinth", 0.0, c_d * 0.5 - 0.03, c_z + c_h + 0.09, c_w + 0.28, c_d + 0.24, 0.18)
        west_wall.box("cream", 0.0, c_d * 0.5 - 0.08, c_z - 0.02, c_w - 0.45, c_d - 0.38, 0.06)
        west_wall.sign(0.0, c_d - 0.01, c_z + c_h * 0.5, 5.2, 0.92)

    # 2 Thick crimson cylindrical columns at EXACT shared porticos.json coordinates (u=+-5.6, v=3.9)
    col_segs = 18 if detail_level == "lod0" else 12 if detail_level == "lod1" else 8
    for u_col in (-col_span * 0.5, col_span * 0.5):
        cx_c, cy_c = west_wall.xy(u_col, col_v)
        _add_cylinder(bm, cx_c, cy_c, 0.0, c_z, col_r, col_r * 0.94, col_segs, mats["red"])
        if detail_level != "lod2":
            _add_cylinder(bm, cx_c, cy_c, 0.0, 0.46, col_r + 0.08, col_r + 0.04, col_segs, mats["gable_red"])

    # 4 Hanging crimson palace lanterns with gold tassels beneath canopy (photo 61847)
    for u_lan, v_lan, lr, lh in (
        (-6.65, col_v + 0.12, 0.36, 0.54),
        (-2.2, col_v - 0.15, 0.42, 0.62),
        (2.2, col_v - 0.15, 0.42, 0.62),
        (6.65, col_v + 0.12, 0.36, 0.54),
    ):
        lx, ly = west_wall.xy(u_lan, v_lan)
        _add_palace_lantern(bm, lx, ly, c_z - 0.04, lr, lh, mats["red"], mats["gold"], mats["dark"], detail_level)

    # 4. Dark-slate hipped roof aligned cleanly to the OBB footprint
    ang, cx, cy, length, width = compute_obb_frame(pts)
    add_pitched_bar_roof_into_bm(
        bm,
        cx=cx,
        cy=cy,
        length=length,
        width=width,
        angle=ang,
        eave_z=eave_h,
        ridge_h=ridge_h,
        overhang=0.65,
        roof_mat_idx=mats["slate"],
        soffit_mat_idx=mats["cream"],
        fascia_mat_idx=mats["dark"],
        ridge_mat_idx=mats["dark"],
        hip_ends=(True, True),
        detail_level=detail_level,
    )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"concert-hall_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"concert-hall_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    apply_box_uv_meters(obj, meters_per_tile=2.4)
    obj.data.validate(verbose=False)
    obj.data.calc_loop_triangles()
    return obj


def build_music_school(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """Dedicated builder for L-shaped 音乐学院楼 (music-school) with two cleanly fitted hipped wing roofs."""
    pts = ensure_ccw(poly_xy)
    plinth_h = 0.75
    levels = 3
    wall_top = plinth_h + levels * 3.75  # 12.0m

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
        "spandrel": idx("red_brick"),
        "trim": idx("red_brick"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "slate": idx("slate_tile"),
        "cream": idx("cream_plaster"),
    }

    bm = bmesh.new()
    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.18), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["wall"])

    fh = (wall_top - plinth_h) / levels
    for i in range(len(pts)):
        add_wall_bay_detail(
            bm, pts[i], pts[(i + 1) % len(pts)], plinth_h, levels, fh, 3.6,
            mats, spandrel_mat="spandrel", ground_brick=False, detail_level=detail_level,
        )

    # Two cleanly fitted L-wing hipped roofs (never clips into adjacent 教苑楼 tower)
    wing_ang = math.radians(1.81)
    add_pitched_bar_roof_into_bm(
        bm, cx=-11.6, cy=17.1, length=62.2, width=10.6, angle=wing_ang,
        eave_z=wall_top, ridge_h=2.6, overhang=0.55,
        roof_mat_idx=mats["slate"], soffit_mat_idx=mats["cream"],
        fascia_mat_idx=mats["mullion"], ridge_mat_idx=mats["mullion"],
        hip_ends=(True, True), detail_level=detail_level,
    )
    add_pitched_bar_roof_into_bm(
        bm, cx=4.6, cy=-2.2, length=29.8, width=12.8, angle=wing_ang + math.pi * 0.5,
        eave_z=wall_top, ridge_h=2.8, overhang=0.55,
        roof_mat_idx=mats["slate"], soffit_mat_idx=mats["cream"],
        fascia_mat_idx=mats["mullion"], ridge_mat_idx=mats["mullion"],
        hip_ends=(True, True), detail_level=detail_level,
    )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"music-school_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"music-school_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
