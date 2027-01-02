"""Dedicated L1 procedural builders for 西部会议中心 (west-conference) & 球类馆 (ball-gym)."""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh
from mathutils import Matrix

from ..lib.coords import Pt2, compute_obb_frame, ensure_ccw
from ..lib.facade import add_box_to_bm, add_wall_bay_detail, extrude_polygon_to_bm, offset_poly_simple
from ..lib.roof import add_pitched_bar_roof_into_bm, build_flat_roof_into_bm


def _add_pyramid_skylight(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    base_z: float,
    size_xy: float,
    drum_h: float,
    pyr_h: float,
    angle: float,
    glass_mat: int,
    mullion_mat: int,
) -> None:
    """Steel-framed glass pyramid skylight matching photo 63572."""
    hs = size_xy * 0.5
    ca, sa = math.cos(angle), math.sin(angle)

    def wp(lx: float, ly: float, lz: float):
        return (cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, lz)

    # Glazed vertical drum
    add_box_to_bm(bm, cx, cy, base_z + drum_h * 0.5, size_xy, size_xy, drum_h, angle, glass_mat)
    for sx in (-hs, hs):
        for sy in (-hs, hs):
            px, py, _ = wp(sx, sy, base_z)
            add_box_to_bm(bm, px, py, base_z + drum_h * 0.5, 0.16, 0.16, drum_h, angle, mullion_mat)
    add_box_to_bm(bm, cx, cy, base_z + drum_h, size_xy + 0.18, size_xy + 0.18, 0.14, angle, mullion_mat)

    # 4-sided pyramid roof in glass
    z_eave = base_z + drum_h + 0.06
    z_apex = z_eave + pyr_h
    c0 = bm.verts.new(wp(-hs, -hs, z_eave))
    c1 = bm.verts.new(wp(hs, -hs, z_eave))
    c2 = bm.verts.new(wp(hs, hs, z_eave))
    c3 = bm.verts.new(wp(-hs, hs, z_eave))
    apex = bm.verts.new(wp(0.0, 0.0, z_apex))
    for a, b in [(c0, c1), (c1, c2), (c2, c3), (c3, c0)]:
        f = bm.faces.new([a, b, apex])
        f.material_index = glass_mat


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


def build_west_conference(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """3F dark-brown granite & frosted-glass Conference Center with twin glass pyramid skylights (photo 63572)."""
    pts = ensure_ccw(poly_xy)
    plinth_h = 0.65
    glass_top = 4.8
    wall_top = 12.6

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("dark_concrete"),
        "granite": idx("dark_brown_granite"),
        "frosted": idx("frosted_glass"),
        "glass": idx("window_glass"),
        "mullion": idx("dark_wood"),
        "roof_flat": idx("dark_concrete"),
        "sign": idx("sign_west_conf"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.18), 0.0, plinth_h, mats["plinth"])
    # Ground floor continuous frosted-glass curtain wall
    extrude_polygon_to_bm(bm, pts, plinth_h, glass_top, mats["frosted"])
    # Upper 2F-3F dark-brown granite volume
    extrude_polygon_to_bm(bm, pts, glass_top, wall_top, mats["granite"])

    n = len(pts)
    for i in range(n):
        p0, p1 = pts[i], pts[(i + 1) % n]
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        elen = math.hypot(dx, dy)
        if elen < 3.0:
            continue
        ang_e = math.atan2(dy, dx)
        ux, uy = dx / elen, dy / elen
        nx, ny = uy, -ux
        mx, my = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
        # Horizontal mullion transom between ground frosted glass & upper stone
        add_box_to_bm(bm, mx + nx * 0.08, my + ny * 0.08, glass_top, elen + 0.12, 0.22, 0.22, ang_e, mats["mullion"])
        # Clerestory ribbon windows in upper dark-brown granite band
        n_win = max(1, int(round((elen - 2.0) / 5.2)))
        step = (elen - 1.6) / n_win
        for k in range(n_win):
            u = 0.8 + (k + 0.5) * step
            wx = p0[0] + ux * u + nx * 0.06
            wy = p0[1] + uy * u + ny * 0.06
            add_box_to_bm(bm, wx, wy, 9.6, step * 0.72, 0.12, 2.0, ang_e, mats["glass"])
        if detail_level != "lod2" and i == 0:
            _add_oriented_sign(bm, mx + nx * 0.18, my + ny * 0.18, 5.8, 6.2, 1.0, ux, uy, mats["sign"])

    build_flat_roof_into_bm(bm, pts, wall_top, mats["granite"], mats["roof_flat"], mats["mullion"], detail_level)

    # Twin steel-framed glass pyramid skylights safely centered along OBB axis
    ang, cx, cy, length, width = compute_obb_frame(pts)
    ca, sa = math.cos(ang), math.sin(ang)
    pyr_size = min(7.2, width * 0.56)
    for offset_u in (-pyr_size * 0.65, pyr_size * 0.65):
        _add_pyramid_skylight(
            bm, cx + ca * offset_u, cy + sa * offset_u,
            wall_top + 0.08, pyr_size, 1.8, 2.5, ang, mats["glass"], mats["mullion"],
        )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"west-conference_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"west-conference_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def build_ball_gym(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """2F vintage red-brick Ball Gym with 5-bay white frame pilasters, black granite piers, wood-framed
    arched-lattice glass doors, 3x2 upper clerestory windows & terracotta steps (photo 63564).
    Front wall is chosen geometrically as the South-facing long edge (e1 facing admin).
    """
    pts = ensure_ccw(poly_xy)
    # Pick South long wall geometrically: outward normal has ny < -0.7
    def _enorm(i: int) -> tuple[float, float]:
        a, b = pts[i], pts[(i + 1) % len(pts)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy) or 1.0
        return dy / L, -dx / L

    front_i = max(range(len(pts)), key=lambda i: (-_enorm(i)[1]) * 100.0 + math.hypot(pts[(i + 1) % len(pts)][0] - pts[i][0], pts[(i + 1) % len(pts)][1] - pts[i][1]))
    p0, p1 = pts[front_i], pts[(front_i + 1) % len(pts)]
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    length = math.hypot(dx, dy)
    # Opposite edge gives width
    p2 = pts[(front_i + 2) % len(pts)]
    width = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
    ang = math.atan2(dy, dx)
    ux, uy = dx / length, dy / length
    nx, ny = uy, -ux  # outward normal of front_i (South)
    cx = 0.5 * (p0[0] + p1[0]) - nx * (width * 0.5)
    cy = 0.5 * (p0[1] + p1[1]) - ny * (width * 0.5)

    plinth_h = 0.75
    wall_top = 12.2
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
        "brick": idx("red_brick"),
        "trim": idx("cream_plaster"),
        "dark": idx("dark_concrete"),
        "granite": idx("dark_brown_granite"),
        "mullion": idx("dark_wood"),
        "wood": idx("timber_louver"),
        "glass": idx("window_glass"),
        "slate": idx("slate_tile"),
        "red": idx("red_gable"),
        "sign": idx("sign_ball_gym"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    add_box_to_bm(bm, 0.0, 0.0, plinth_h * 0.5, length + 0.36, width + 0.36, plinth_h, 0.0, mats["plinth"])
    add_box_to_bm(bm, 0.0, 0.0, plinth_h + (wall_top - plinth_h) * 0.5, length, width, wall_top - plinth_h, 0.0, mats["brick"])

    # 5 bays on South (-Y) main facade & matching bays on North (+Y)
    n_bays = 5
    bay_w = (length - 2.6) / n_bays
    for side in (-1.0, 1.0):
        vy = side * hw
        # Continuous shallow white canopy beam & roof cornice (63564)
        add_box_to_bm(bm, 0.0, vy + side * 0.92, 4.95, length + 0.4, 2.05, 0.44, 0.0, mats["trim"])
        add_box_to_bm(bm, 0.0, vy + side * 0.25, wall_top - 0.25, length + 0.4, 0.55, 0.50, 0.0, mats["trim"])
        for i in range(n_bays + 1):
            px = -hl + 1.3 + i * bay_w
            # Proud white upper structural frame pilaster
            add_box_to_bm(bm, px, vy + side * 0.24, plinth_h + (wall_top - plinth_h) * 0.5, 0.64, 0.48, wall_top - plinth_h, 0.0, mats["trim"])
            if side < 0:
                # Polished dark black-granite ground-floor piers (63564)
                add_box_to_bm(bm, px, vy + side * 0.30, 2.75, 0.72, 0.60, 4.15, 0.0, mats["granite"])
        for i in range(n_bays):
            bx = -hl + 1.3 + (i + 0.5) * bay_w
            win_w = bay_w - 0.74
            # Upper 3x2 dark-framed clerestory window (clear depth separation, zero z-fighting)
            add_box_to_bm(bm, bx, vy + side * 0.06, 8.4, win_w, 0.10, 4.2, 0.0, mats["mullion"])
            add_box_to_bm(bm, bx, vy + side * 0.15, 8.4, win_w - 0.20, 0.06, 3.9, 0.0, mats["glass"])
            if detail_level != "lod2":
                for mc in (-1, 1):
                    add_box_to_bm(bm, bx + mc * (win_w * 0.167), vy + side * 0.21, 8.4, 0.08, 0.06, 3.95, 0.0, mats["mullion"])
                add_box_to_bm(bm, bx, vy + side * 0.21, 8.4, win_w - 0.18, 0.06, 0.09, 0.0, mats["mullion"])
            # Ground-floor warm wood-framed glass double doors with vertical muntins (63564)
            add_box_to_bm(bm, bx, vy + side * 0.06, 2.75, win_w, 0.10, 3.95, 0.0, mats["wood"])
            add_box_to_bm(bm, bx, vy + side * 0.15, 2.75, win_w - 0.22, 0.06, 3.65, 0.0, mats["glass"])
            if detail_level != "lod2":
                for dm in range(-2, 3):
                    add_box_to_bm(bm, bx + dm * (win_w * 0.18), vy + side * 0.21, 2.75, 0.09, 0.06, 3.70, 0.0, mats["wood"])
                add_box_to_bm(bm, bx, vy + side * 0.21, 3.92, win_w - 0.20, 0.06, 0.10, 0.0, mats["wood"])

    # 3-step terracotta brick entrance plinth along South (-Y) main facade
    for s in range(3):
        sh = 0.16 * (3 - s)
        add_box_to_bm(bm, 0.0, -hw - 0.55 - s * 0.34, sh * 0.5, length * 0.90 + s * 0.3, 1.05 + s * 0.34, sh, 0.0, mats["red"])
    if detail_level != "lod2":
        # Properly outward-facing sign on canopy edge (local -Y => face normal (0,-1))
        uv_lay = bm.loops.layers.uv.verify()
        sw, sh_ = 6.2, 0.95
        sy = -hw - 1.98
        sz = 5.42
        v0 = bm.verts.new((-sw * 0.5, sy, sz - sh_ * 0.5))
        v1 = bm.verts.new((sw * 0.5, sy, sz - sh_ * 0.5))
        v2 = bm.verts.new((sw * 0.5, sy, sz + sh_ * 0.5))
        v3 = bm.verts.new((-sw * 0.5, sy, sz + sh_ * 0.5))
        f = bm.faces.new([v0, v1, v2, v3])
        f.material_index = mats["sign"]
        for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
            loop[uv_lay].uv = uv

    add_pitched_bar_roof_into_bm(
        bm, cx=0.0, cy=0.0, length=length, width=width, angle=0.0,
        eave_z=wall_top, ridge_h=3.2, overhang=0.72,
        roof_mat_idx=mats["slate"], soffit_mat_idx=mats["trim"],
        fascia_mat_idx=mats["trim"], ridge_mat_idx=mats["dark"],
        hip_ends=(True, True), detail_level=detail_level,
    )

    xf = Matrix.Translation((cx, cy, 0.0)) @ Matrix.Rotation(ang, 4, "Z")
    bmesh.ops.transform(bm, matrix=xf, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"ball-gym_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"ball-gym_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
