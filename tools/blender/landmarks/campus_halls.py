"""Dedicated Blender 4.2 hero builders for 14 major campus teaching halls, canteens & sports/lab landmarks."""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh

from ..lib.coords import Pt2, compute_obb_frame, ensure_ccw
from ..lib.facade import add_box_to_bm, add_wall_bay_detail, extrude_polygon_to_bm, offset_poly_simple
from ..lib.materials import apply_box_uv_meters
from ..lib.roof import (
    _point_in_poly,
    build_flat_roof_into_bm,
    build_hip_roof_from_poly_into_bm,
)


def _pick_front_edge(
    pts: Sequence[Pt2],
    hint_xy: Pt2 | None = None,
) -> tuple[Pt2, Pt2, float, float, float, float, float, float, float, float]:
    """Return (p0, p1, mx, my, ux, uy, nx, ny, ang, edge_len) for the best exterior entrance edge."""
    n = len(pts)
    best_score = -1e9
    best_tuple = None
    for i in range(n):
        p0, p1 = pts[i], pts[(i + 1) % n]
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        elen = math.hypot(dx, dy)
        if elen < 6.0:
            continue
        ux, uy = dx / elen, dy / elen
        nx, ny = uy, -ux
        mx, my = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
        if hint_xy is not None:
            hx, hy = hint_xy
            hl = math.hypot(hx, hy) or 1.0
            score = (nx * (hx / hl) + ny * (hy / hl)) * 100.0 + min(elen, 30.0) * 0.4
        else:
            score = elen
        if score > best_score:
            best_score = score
            ang = math.atan2(dy, dx)
            best_tuple = (p0, p1, mx, my, ux, uy, nx, ny, ang, elen)
    assert best_tuple is not None
    return best_tuple


def _add_sign_quad_on_edge(
    bm: bmesh.types.BMesh,
    mx: float,
    my: float,
    nx: float,
    ny: float,
    ux: float,
    uy: float,
    z_center: float,
    w: float,
    h: float,
    offset_out: float,
    mat_idx: int,
) -> None:
    """Outward-facing signboard quad on an exterior edge with exact [0, 1] UVs."""
    uv_lay = bm.loops.layers.uv.verify()
    cx = mx + nx * offset_out
    cy = my + ny * offset_out
    hw, hh = w * 0.5, h * 0.5
    v0 = bm.verts.new((cx - ux * hw, cy - uy * hw, z_center - hh))
    v1 = bm.verts.new((cx + ux * hw, cy + uy * hw, z_center - hh))
    v2 = bm.verts.new((cx + ux * hw, cy + uy * hw, z_center + hh))
    v3 = bm.verts.new((cx - ux * hw, cy - uy * hw, z_center + hh))
    f = bm.faces.new([v0, v1, v2, v3])
    f.material_index = mat_idx
    for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_lay].uv = uv


def _add_colonnade_portico(
    bm: bmesh.types.BMesh,
    edge_info: tuple[Pt2, Pt2, float, float, float, float, float, float, float, float],
    depth: float,
    width: float,
    canopy_z: float,
    canopy_h: float,
    n_cols: int,
    plinth_m: int,
    col_m: int,
    canopy_m: int,
    glass_m: int,
    mullion_m: int,
    sign_m: int | None,
    detail_level: str,
) -> None:
    """Build granite steps, glazed double-door lobby, columns, canopy cornice & signboard."""
    _p0, _p1, mx, my, ux, uy, nx, ny, ang, elen = edge_info
    pw = min(width, elen - 1.2)
    if pw < 4.5:
        return
    # Stepped granite landing
    if detail_level != "lod2":
        for step in range(3):
            sh = 0.75 * (1.0 - step / 3.0)
            sd = depth * 0.32
            off = sd * (step + 0.5)
            add_box_to_bm(bm, mx + nx * off, my + ny * off, sh * 0.5, pw + step * 0.4, sd, sh, ang, plinth_m)
    # Glazed double-door lobby bay
    door_h = min(3.1, canopy_z - 0.85)
    add_box_to_bm(bm, mx + nx * 0.22, my + ny * 0.22, 0.75 + door_h * 0.5, pw * 0.72, 0.36, door_h, ang, mullion_m)
    add_box_to_bm(bm, mx + nx * 0.34, my + ny * 0.34, 0.75 + door_h * 0.5, pw * 0.64, 0.16, door_h - 0.25, ang, glass_m)
    # Projecting columns
    if detail_level != "lod2" and n_cols >= 2:
        col_h = canopy_z - 0.75
        for k in range(n_cols):
            u = (k / (n_cols - 1) - 0.5) * (pw - 1.1)
            cx = mx + ux * u + nx * (depth - 0.42)
            cy = my + uy * u + ny * (depth - 0.42)
            add_box_to_bm(bm, cx, cy, 0.75 + col_h * 0.5, 0.52, 0.52, col_h, ang, col_m)
            add_box_to_bm(bm, cx, cy, 0.75 + 0.22, 0.64, 0.64, 0.44, ang, plinth_m)
    # Canopy fascia & roof lip
    add_box_to_bm(bm, mx + nx * (depth * 0.5), my + ny * (depth * 0.5), canopy_z + canopy_h * 0.5, pw, depth, canopy_h, ang, canopy_m)
    add_box_to_bm(bm, mx + nx * (depth * 0.52), my + ny * (depth * 0.52), canopy_z + canopy_h + 0.10, pw + 0.36, depth + 0.28, 0.20, ang, plinth_m)
    if sign_m is not None and detail_level != "lod2":
        sw = min(pw * 0.78, 7.6)
        sh = min(canopy_h * 0.72, 1.15)
        _add_sign_quad_on_edge(bm, mx, my, nx, ny, ux, uy, canopy_z + canopy_h * 0.5, sw, sh, depth + 0.04, sign_m)


def _add_ac_louvers_on_edge(
    bm: bmesh.types.BMesh,
    p0: Pt2,
    p1: Pt2,
    plinth_h: float,
    levels: int,
    floor_h: float,
    bay_w: float,
    mullion_m: int,
) -> None:
    """Subtle dark horizontal AC louver grilles under upper windows on lod0."""
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    elen = math.hypot(dx, dy)
    if elen < 5.0:
        return
    ang = math.atan2(dy, dx)
    ux, uy = dx / elen, dy / elen
    nx, ny = uy, -ux
    n_bays = max(1, int(round((elen - 0.8) / bay_w)))
    actual_bay = (elen - 0.6) / n_bays
    for lv in range(1, levels):
        z = plinth_h + lv * floor_h + 0.52
        for i in range(n_bays):
            u = 0.3 + (i + 0.5) * actual_bay + actual_bay * 0.22
            bx = p0[0] + ux * u + nx * 0.09
            by = p0[1] + uy * u + ny * 0.09
            add_box_to_bm(bm, bx, by, z, 0.62, 0.14, 0.44, ang, mullion_m)


def _finalize_hero_obj(
    name: str,
    bm: bmesh.types.BMesh,
    mat_list: list[bpy.types.Material],
) -> bpy.types.Object:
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


def build_campus_hall(
    bid: str,
    poly_b: Sequence[Pt2],
    mat_map: dict[str, bpy.types.Material],
    detail_level: str = "lod0",
) -> bpy.types.Object:
    """Dedicated hero builder dispatching bespoke architectural features for 14 major campus landmarks."""
    pts = ensure_ccw(poly_b)
    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    plinth_m = idx("plinth_stone")
    mullion_m = idx("dark_wood")
    glass_m = idx("window_glass")
    cream_m = idx("cream_plaster")
    slate_m = idx("slate_tile")
    red_roof_m = idx("red_gable")
    concrete_m = idx("dark_concrete")
    brick_m = idx("red_brick")
    terra_m = idx("wenyuan_terracotta")
    trav_m = idx("travertine_stone")
    shop_red_m = idx("shop_red")
    blue_m = idx("blue_awning")

    bm = bmesh.new()
    bm.loops.layers.uv.verify()
    plinth_h = 0.75

    # Per-building architectural specification
    if bid == "erjiao":
        levels, floor_h, bay_w = 5, 3.6, 3.5
        wall_m, sp_m, roof_kind = brick_m, brick_m, "hip"
        hint, sign_key = (0.0, -1.0), "sign_erjiao"
    elif bid == "wujiao":
        levels, floor_h, bay_w = 6, 3.7, 3.8
        wall_m, sp_m, roof_kind = trav_m, cream_m, "flat"
        hint, sign_key = (0.0, -1.0), "sign_wujiao"
    elif bid == "liujiao":
        levels, floor_h, bay_w = 4, 3.6, 3.6
        wall_m, sp_m, roof_kind = brick_m, brick_m, "hip"
        hint, sign_key = (0.9, -0.4), "sign_liujiao"
    elif bid == "math-east":
        levels, floor_h, bay_w = 3, 3.6, 3.5
        wall_m, sp_m, roof_kind = brick_m, brick_m, "hip"
        hint, sign_key = (0.0, -1.0), "sign_math_east"
    elif bid == "math-building":
        levels, floor_h, bay_w = 5, 3.6, 3.6
        wall_m, sp_m, roof_kind = brick_m, brick_m, "hip"
        hint, sign_key = (0.0, -1.0), "sign_math_bldg"
    elif bid == "tihua-hall":
        levels, floor_h, bay_w = 6, 3.7, 3.8
        wall_m, sp_m, roof_kind = trav_m, cream_m, "flat"
        hint, sign_key = (0.0, -1.0), "sign_tihua"
    elif bid == "xiangzhang":
        levels, floor_h, bay_w = 3, 4.2, 4.4
        wall_m, sp_m, roof_kind = cream_m, cream_m, "flat"
        hint, sign_key = (0.85, -0.52), "sign_xiangzhang"
    elif bid == "badminton-hall":
        levels, floor_h, bay_w = 2, 6.0, 5.2
        wall_m, sp_m, roof_kind = trav_m, cream_m, "hip"
        hint, sign_key = (0.6, -0.8), "sign_badminton"
    elif bid == "sanjiao":
        levels, floor_h, bay_w = 5, 3.7, 3.8
        wall_m, sp_m, roof_kind = cream_m, terra_m, "hip_red"
        hint, sign_key = (0.0, 1.0), "sign_sanjiao"
    elif bid == "sijiao":
        levels, floor_h, bay_w = 5, 3.7, 3.8
        wall_m, sp_m, roof_kind = trav_m, cream_m, "flat"
        hint, sign_key = (-0.5, 0.8), "sign_sijiao"
    elif bid == "ziweiyuan":
        levels, floor_h, bay_w = 2, 4.2, 4.6
        wall_m, sp_m, roof_kind = terra_m, cream_m, "flat"
        hint, sign_key = (-1.0, 0.0), "sign_ziweiyuan"
    elif bid == "foreign-lang-north":
        levels, floor_h, bay_w = 3, 3.6, 3.5
        wall_m, sp_m, roof_kind = brick_m, brick_m, "hip"
        hint, sign_key = (0.0, -1.0), "sign_foreign_n"
    elif bid == "foreign-south":
        levels, floor_h, bay_w = 3, 3.6, 3.5
        wall_m, sp_m, roof_kind = brick_m, brick_m, "hip"
        hint, sign_key = (0.0, 1.0), "sign_foreign_s"
    else:  # liberal-arts-lab
        levels, floor_h, bay_w = 8, 4.2, 3.8
        wall_m, sp_m, roof_kind = terra_m, cream_m, "flat"
        hint, sign_key = (-1.0, 0.0), "sign_lib_arts"

    wall_top = plinth_h + levels * floor_h
    sign_m = idx(sign_key)
    mats = {
        "plinth": plinth_m,
        "wall": wall_m,
        "spandrel": sp_m,
        "trim": cream_m,
        "mullion": mullion_m,
        "glass": glass_m,
    }

    # 1. Granite plinth + main massing
    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.22), 0.0, plinth_h, plinth_m)
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, wall_m)

    # 2. Facade bays + bespoke wall accents
    n = len(pts)
    for i in range(n):
        p0, p1 = pts[i], pts[(i + 1) % n]
        add_wall_bay_detail(
            bm, p0, p1, plinth_h, levels, floor_h, bay_w,
            mats, spandrel_mat="spandrel", ground_brick=(wall_m == brick_m), detail_level=detail_level,
        )
        if detail_level == "lod0" and bid in ("erjiao", "liujiao", "math-building"):
            _add_ac_louvers_on_edge(bm, p0, p1, plinth_h, levels, floor_h, bay_w, mullion_m)

    # 3. Special mid-belt stringcourses & corner pilasters for iconic halls
    if detail_level != "lod2" and bid in ("ziweiyuan", "liberal-arts-lab", "foreign-lang-north", "foreign-south", "math-east"):
        belt_z = plinth_h + (2 * floor_h if bid == "liberal-arts-lab" else floor_h)
        for i in range(n):
            p0, p1 = pts[i], pts[(i + 1) % n]
            dx, dy = p1[0] - p0[0], p1[1] - p0[1]
            elen = math.hypot(dx, dy)
            if elen < 3.0:
                continue
            ang_e = math.atan2(dy, dx)
            nx, ny = dy / elen, -dx / elen
            add_box_to_bm(bm, 0.5 * (p0[0] + p1[0]) + nx * 0.14, 0.5 * (p0[1] + p1[1]) + ny * 0.14, belt_z, elen + 0.24, 0.28, 0.34, ang_e, cream_m)
        if bid in ("ziweiyuan", "liberal-arts-lab"):
            for p in pts:
                add_box_to_bm(bm, p[0], p[1], plinth_h + (wall_top - plinth_h) * 0.5, 0.72, 0.72, wall_top - plinth_h, 0.0, cream_m)

    # 4. Grand Entrance Portico + Signature Portal Features
    if bid == "xiangzhang":
        # Pick the easternmost east-facing edge (edge 0, world_mid ~ (-275.7, 93.1)) facing 香樟苑东广场
        east_edges = [
            (p0, p1, 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1]),
             (p1[0] - p0[0]) / math.hypot(p1[0] - p0[0], p1[1] - p0[1]),
             (p1[1] - p0[1]) / math.hypot(p1[0] - p0[0], p1[1] - p0[1]),
             (p1[1] - p0[1]) / math.hypot(p1[0] - p0[0], p1[1] - p0[1]),
             -(p1[0] - p0[0]) / math.hypot(p1[0] - p0[0], p1[1] - p0[1]),
             math.atan2(p1[1] - p0[1], p1[0] - p0[0]),
             math.hypot(p1[0] - p0[0], p1[1] - p0[1]))
            for p0, p1 in ((pts[i], pts[(i + 1) % n]) for i in range(n))
            if math.hypot(p1[0] - p0[0], p1[1] - p0[1]) >= 8.0
            and ((p1[1] - p0[1]) / math.hypot(p1[0] - p0[0], p1[1] - p0[1])) > 0.7
        ]
        front = max(east_edges, key=lambda e: e[2]) if east_edges else _pick_front_edge(pts, (0.99, 0.15))
        _p0, _p1, mx, my, ux, uy, nx, ny, ang, elen = front
        pw = min(14.0, elen - 1.2)
        # Bright red ground-floor canteen shopfront & 2F open gallery accent (photo 64290/front.jpg)
        add_box_to_bm(bm, mx + nx * 0.28, my + ny * 0.28, plinth_h + 1.85, pw, 0.45, 3.7, ang, shop_red_m)
        add_box_to_bm(bm, mx + nx * 0.46, my + ny * 0.46, plinth_h + 1.60, pw * 0.52, 0.20, 3.1, ang, glass_m)
        _add_colonnade_portico(bm, front, 3.2, 13.0, 4.9, 0.92, 4, plinth_m, cream_m, shop_red_m, glass_m, mullion_m, sign_m, detail_level)
        # Secondary south canopy facing canteen-road
        south_edge = _pick_front_edge(pts, (0.0, -1.0))
        if south_edge[0] != front[0]:
            _add_colonnade_portico(bm, south_edge, 2.2, 9.0, 4.6, 0.65, 2, plinth_m, cream_m, cream_m, glass_m, mullion_m, None, detail_level)
    elif bid == "liujiao":
        front = _pick_front_edge(pts, hint)
        # Iconic 2-story projecting terracotta-framed square grand portal facing Guilin Rd (photo 63493)
        _p0, _p1, mx, my, ux, uy, nx, ny, ang, elen = front
        pw = min(11.0, elen * 0.45)
        port_h = 8.4
        add_box_to_bm(bm, mx + nx * 1.1, my + ny * 1.1, plinth_h + port_h * 0.5, pw, 2.2, port_h, ang, terra_m)
        add_box_to_bm(bm, mx + nx * 2.15, my + ny * 2.15, plinth_h + port_h - 0.55, pw + 0.4, 0.5, 1.1, ang, cream_m)
        add_box_to_bm(bm, mx + nx * 2.08, my + ny * 2.08, plinth_h + 3.4, pw * 0.68, 0.3, 6.2, ang, glass_m)
        if detail_level != "lod2":
            _add_sign_quad_on_edge(bm, mx, my, nx, ny, ux, uy, plinth_h + port_h - 0.55, min(pw * 0.78, 7.2), 0.92, 2.42, sign_m)
    elif bid == "sanjiao":
        front = _pick_front_edge(pts, hint)
        # Ground colonnaded arcade on North side facing east-third-n (photo 61893, clear of XueSi Lake)
        _add_colonnade_portico(bm, front, 2.8, 13.0, 5.2, 0.85, 4, plinth_m, mullion_m, cream_m, glass_m, mullion_m, sign_m, detail_level)
    elif bid in ("erjiao", "wujiao", "tihua-hall", "sijiao", "liberal-arts-lab"):
        front = _pick_front_edge(pts, hint)
        # Vertical glazed stair bay above entrance portico
        _p0, _p1, mx, my, _ux, _uy, nx, ny, ang, elen = front
        if detail_level != "lod2" and bid in ("wujiao", "tihua-hall", "sijiao"):
            add_box_to_bm(bm, mx + nx * 0.28, my + ny * 0.28, plinth_h + (wall_top - plinth_h) * 0.56, min(6.2, elen * 0.28), 0.55, (wall_top - plinth_h) * 0.76, ang, glass_m)
        _add_colonnade_portico(bm, front, 3.6, 12.5, 5.1, 0.92, 2, plinth_m, cream_m, cream_m, glass_m, mullion_m, sign_m, detail_level)
    else:
        front = _pick_front_edge(pts, hint)
        _add_colonnade_portico(bm, front, 3.4, 11.0, 4.7, 0.88, 2, plinth_m, cream_m, cream_m, glass_m, mullion_m, sign_m, detail_level)

    # 5. Roof + Landmark Rooftop Crowns (red roof + skylights on sanjiao, blue atrium on ziweiyuan, monitor on badminton)
    if roof_kind in ("hip", "hip_red"):
        r_mat = red_roof_m if roof_kind == "hip_red" else slate_m
        build_hip_roof_from_poly_into_bm(
            bm, pts, wall_top, math.radians(24.0), 0.62,
            r_mat, cream_m, mullion_m, detail_level=detail_level,
        )
        if bid == "badminton-hall" and detail_level != "lod2":
            ang_o, cx_o, cy_o, len_o, wid_o = compute_obb_frame(pts)
            add_box_to_bm(bm, cx_o, cy_o, wall_top + 4.8, len_o * 0.62, 3.8, 1.4, ang_o, glass_m)
            add_box_to_bm(bm, cx_o, cy_o, wall_top + 5.65, len_o * 0.65, 4.2, 0.35, ang_o, slate_m)
        elif bid == "sanjiao" and detail_level != "lod2":
            ang_o, cx_o, cy_o, len_o, _wid_o = compute_obb_frame(pts)
            ca_o, sa_o = math.cos(ang_o), math.sin(ang_o)
            for k in (0.16, 0.30):
                sx = cx_o + ca_o * (len_o * k)
                sy = cy_o + sa_o * (len_o * k)
                if _point_in_poly(sx, sy, pts):
                    add_box_to_bm(bm, sx, sy, wall_top + 2.6, 4.2, 3.4, 0.9, ang_o, cream_m)
                    add_box_to_bm(bm, sx, sy, wall_top + 3.15, 3.8, 3.0, 0.3, ang_o, glass_m)
    else:
        build_flat_roof_into_bm(
            bm, pts, wall_top, cream_m, concrete_m, cream_m, detail_level=detail_level,
        )
        if bid == "ziweiyuan" and detail_level != "lod2":
            # 3 glazed atrium skylights + satellite-verified blue skylight atrium strip (photo 61895)
            ang_o, cx_o, cy_o, len_o, _wid_o = compute_obb_frame(pts)
            ca_o, sa_o = math.cos(ang_o), math.sin(ang_o)
            for k in (-1, 0, 1):
                sx = cx_o + ca_o * (k * len_o * 0.24)
                sy = cy_o + sa_o * (k * len_o * 0.24)
                if _point_in_poly(sx, sy, pts):
                    add_box_to_bm(bm, sx, sy, wall_top + 0.55, 5.2, 4.4, 0.9, ang_o, cream_m)
                    add_box_to_bm(bm, sx, sy, wall_top + 1.20, 4.4, 3.6, 0.55, ang_o, blue_m)
            bx = cx_o + ca_o * (len_o * 0.14)
            by = cy_o + sa_o * (len_o * 0.14)
            if _point_in_poly(bx, by, pts):
                add_box_to_bm(bm, bx, by, wall_top + 0.45, len_o * 0.28, 3.4, 0.7, ang_o, blue_m)
        elif bid == "xiangzhang" and detail_level == "lod0":
            ang_o, cx_o, cy_o, len_o, _wid_o = compute_obb_frame(pts)
            ca_o, sa_o = math.cos(ang_o), math.sin(ang_o)
            for k in (-0.18, 0.14):
                sx = cx_o + ca_o * (len_o * k)
                sy = cy_o + sa_o * (len_o * k)
                if _point_in_poly(sx, sy, pts):
                    add_box_to_bm(bm, sx, sy, wall_top + 0.75, 4.2, 2.8, 1.3, ang_o, concrete_m)

    return _finalize_hero_obj(f"{bid}_{detail_level}", bm, mat_list)
