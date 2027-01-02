"""Dedicated Wenyuan-grade L1 hero builder for 香樟苑 (xiangzhang).

Calibrated against:
- official-data/images/buildings/61744_2013042312290618.JPG (white small-tile cladding,
  pill/stadium rounded-end horizontal windows, chamfered open corner stairwell, curved awning)
- official-data/panorama-reference/64290/front.jpg & right.jpg (rounded cylindrical corner
  drum with vertical dark-framed glass stairwell bay, crimson ground-floor shopfront,
  2F recessed open gallery, 3F continuous clerestory ribbon)
- Shared portico geometry from assets-src/landmarks/porticos.json ("xiangzhang").
"""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh

from ..lib.coords import Pt2, compute_obb_frame, ensure_ccw
from ..lib.facade import Facade, add_box_to_bm, extrude_polygon_to_bm, offset_poly_simple
from ..lib.materials import apply_box_uv_meters
from ..lib.roof import _point_in_poly, build_flat_roof_into_bm
from .porticos import PORTICOS, build_portico


def _add_drum(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    radius: float,
    z0: float,
    z1: float,
    segs: int,
    mat_idx: int,
    cap_top: bool = True,
) -> None:
    """Smooth vertical cylinder drum (used for rounded white-tile building corners)."""
    bot = []
    top = []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        x = cx + math.cos(a) * radius
        y = cy + math.sin(a) * radius
        bot.append(bm.verts.new((x, y, z0)))
        top.append(bm.verts.new((x, y, z1)))
    for i in range(segs):
        j = (i + 1) % segs
        f = bm.faces.new([bot[i], bot[j], top[j], top[i]])
        f.material_index = mat_idx
        f.smooth = True
    if cap_top:
        ft = bm.faces.new(top)
        ft.material_index = mat_idx


def _add_pill_window(
    wall: Facade,
    u: float,
    z: float,
    width: float,
    height: float,
    detail: str,
    glass_key: str = "glass",
    frame_key: str = "mullion",
    v: float = 0.04,
) -> None:
    """Stadium/pill-shaped horizontal window with semicircular end arcs (photo 61744)."""
    if detail == "lod2":
        wall.panel(glass_key, u, v + 0.03, z, width, height)
        return
    r = height * 0.5
    half_straight = max(0.05, width * 0.5 - r)
    arc_n = 10 if detail == "lod0" else 6

    def outline(rr: float, hs: float) -> list[tuple[float, float]]:
        pts_2d: list[tuple[float, float]] = []
        for i in range(arc_n + 1):
            a = -math.pi * 0.5 + math.pi * i / arc_n
            pts_2d.append((u + hs + math.cos(a) * rr, z + math.sin(a) * rr))
        for i in range(arc_n + 1):
            a = math.pi * 0.5 + math.pi * i / arc_n
            pts_2d.append((u - hs + math.cos(a) * rr, z + math.sin(a) * rr))
        return pts_2d

    bm = wall.bm
    mats = wall.materials
    frame_t = 0.14
    outer = outline(r, half_straight)
    inner = outline(r - frame_t, half_straight)

    vo = [bm.verts.new((*wall.xy(uu, v + 0.16), zz)) for uu, zz in outer]
    vb = [bm.verts.new((*wall.xy(uu, v - 0.02), zz)) for uu, zz in outer]
    vi = [bm.verts.new((*wall.xy(uu, v + 0.16), zz)) for uu, zz in inner]
    vg = [bm.verts.new((*wall.xy(uu, v + 0.06), zz)) for uu, zz in inner]

    n = len(outer)
    for i in range(n):
        j = (i + 1) % n
        # Outer rim return
        f1 = bm.faces.new([vb[i], vb[j], vo[j], vo[i]])
        f1.material_index = mats[frame_key]
        # Front bezel face
        f2 = bm.faces.new([vo[i], vo[j], vi[j], vi[i]])
        f2.material_index = mats[frame_key]
        # Inner reveal down to recessed glass
        f3 = bm.faces.new([vi[i], vi[j], vg[j], vg[i]])
        f3.material_index = mats[frame_key]

    fg = bm.faces.new(vg)
    fg.material_index = mats[glass_key]

    if detail == "lod0":
        # Center vertical mullion & transom bar
        wall.panel(frame_key, u, v + 0.11, z, 0.06, height - 2 * frame_t)
        wall.panel(frame_key, u - half_straight * 0.5, v + 0.11, z, 0.05, height - 2 * frame_t)
        wall.panel(frame_key, u + half_straight * 0.5, v + 0.11, z, 0.05, height - 2 * frame_t)
        wall.panel(frame_key, u, v + 0.12, z + r * 0.24, width - 0.35, 0.06)


def _add_rounded_bottom_stair_window(
    wall: Facade,
    u: float,
    z_bot: float,
    z_top: float,
    width: float,
    detail: str,
    v: float = 0.04,
) -> None:
    """Tall vertical stairwell window with semicircular rounded bottom (photo 61744 right)."""
    if detail == "lod2":
        wall.panel("glass", u, v + 0.04, 0.5 * (z_bot + z_top), width, z_top - z_bot)
        return
    r = width * 0.5
    zc = z_bot + r
    arc_n = 10 if detail == "lod0" else 6

    def outline(rr: float, top: float) -> list[tuple[float, float]]:
        pts_2d: list[tuple[float, float]] = [(u + rr, top), (u - rr, top)]
        for i in range(arc_n + 1):
            a = math.pi + math.pi * i / arc_n
            pts_2d.append((u + math.cos(a) * rr, zc + math.sin(a) * rr))
        return pts_2d

    bm = wall.bm
    mats = wall.materials
    frame_t = 0.13
    outer = outline(r, z_top)
    inner = outline(r - frame_t, z_top - frame_t)
    vo = [bm.verts.new((*wall.xy(uu, v + 0.15), zz)) for uu, zz in outer]
    vb = [bm.verts.new((*wall.xy(uu, v - 0.02), zz)) for uu, zz in outer]
    vi = [bm.verts.new((*wall.xy(uu, v + 0.15), zz)) for uu, zz in inner]
    vg = [bm.verts.new((*wall.xy(uu, v + 0.06), zz)) for uu, zz in inner]

    n = len(outer)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([vb[i], vb[j], vo[j], vo[i]]).material_index = mats["mullion"]
        bm.faces.new([vo[i], vo[j], vi[j], vi[i]]).material_index = mats["mullion"]
        bm.faces.new([vi[i], vi[j], vg[j], vg[i]]).material_index = mats["mullion"]
    bm.faces.new(vg).material_index = mats["glass"]

    if detail == "lod0":
        z_curr = zc + 0.6
        while z_curr < z_top - 0.5:
            wall.panel("mullion", u, v + 0.11, z_curr, width - 2 * frame_t, 0.07)
            z_curr += 1.9
        wall.panel("mullion", u, v + 0.11, 0.5 * (z_bot + z_top), 0.06, z_top - z_bot - 0.25)


def _add_curved_quarter_canopy(
    wall: Facade,
    u: float,
    z_bot: float,
    width: float,
    depth: float,
    detail: str,
) -> None:
    """Column-free curved quarter-round white-tile + terracotta lip canopy (photo 61744 right)."""
    segs = 10 if detail == "lod0" else 6
    bm = wall.bm
    mats = wall.materials
    hw = width * 0.5
    thick = 0.24
    # Quarter-round arc profile in (v, z)
    for i in range(segs):
        a0 = (math.pi * 0.5) * i / segs
        a1 = (math.pi * 0.5) * (i + 1) / segs
        v0, z0 = math.sin(a0) * depth, z_bot + math.cos(a0) * (depth * 0.42)
        v1, z1 = math.sin(a1) * depth, z_bot + math.cos(a1) * (depth * 0.42)
        t0 = [bm.verts.new((*wall.xy(u - hw, v0), z0)), bm.verts.new((*wall.xy(u + hw, v0), z0)),
              bm.verts.new((*wall.xy(u + hw, v1), z1)), bm.verts.new((*wall.xy(u - hw, v1), z1))]
        b0 = [bm.verts.new((*wall.xy(u - hw, v0), z0 - thick)), bm.verts.new((*wall.xy(u + hw, v0), z0 - thick)),
              bm.verts.new((*wall.xy(u + hw, v1), z1 - thick)), bm.verts.new((*wall.xy(u - hw, v1), z1 - thick))]
        bm.faces.new(t0).material_index = mats["shop_red"] if i >= segs - 2 else mats["tile"]
        bm.faces.new(list(reversed(b0))).material_index = mats["trim"]
        bm.faces.new([b0[0], b0[3], t0[3], t0[0]]).material_index = mats["trim"]
        bm.faces.new([b0[1], t0[1], t0[2], b0[2]]).material_index = mats["trim"]
    # Front drip lip
    wall.box("shop_red", u, depth + 0.04, z_bot - thick * 0.5, width + 0.16, 0.14, thick + 0.12)


def build_xiangzhang(
    poly_xy: Sequence[Pt2],
    mat_map: dict[str, bpy.types.Material],
    detail_level: str = "lod0",
) -> bpy.types.Object:
    """Build 香樟苑 hero GLB matching photos 61744 & 64290 and shared porticos.json."""
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    plinth_h = 0.75
    levels = 3
    floor_h = 4.2
    wall_top = plinth_h + levels * floor_h  # 13.35 m

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "tile": idx("xiangzhang_tile"),
        "wall": idx("xiangzhang_tile"),
        "trim": idx("cream_plaster"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "frost": idx("frosted_glass"),
        "roof_flat": idx("dark_concrete"),
        "shop_red": idx("shop_red"),
        "gold": idx("gold_trim"),
        "sign": idx("sign_xiangzhang"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    # 1. Granite plinth + crisp white small-ceramic-tile main massing
    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.22), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["tile"])

    walls = [Facade(bm, pts[i], pts[(i + 1) % n], mats, detail_level) for i in range(n)]

    # Locate key walls geometrically (CCW winding in Blender: outward normal = (dy, -dx)/L)
    def out_normal(i: int) -> tuple[float, float]:
        a, b = pts[i], pts[(i + 1) % n]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy) or 1.0
        return dy / L, -dx / L

    east_candidates = [i for i in range(n) if out_normal(i)[0] > 0.7 and walls[i].length >= 8.0]
    east_idx = max(east_candidates, key=lambda i: 0.5 * (pts[i][0] + pts[(i + 1) % n][0]))
    east_wall = walls[east_idx]
    se_corner = pts[east_idx]
    ne_corner = pts[(east_idx + 1) % n]

    south_idx = max((i for i in range(n) if out_normal(i)[1] < -0.7), key=lambda i: walls[i].length)
    south_wall = walls[south_idx]

    # Courtyard edges adjacent to ne_corner (inner L-notch)
    cn_idx = (east_idx + 1) % n
    ce_idx = (east_idx + 2) % n
    inner_notch = pts[(east_idx + 2) % n]

    # 2. Horizontal stringcourses & white parapet coping across all walls
    for i, wall in enumerate(walls):
        w = wall.length
        if detail_level != "lod2":
            wall.box("trim", 0, 0.08, wall_top + 0.72, w + 0.24, 0.30, 0.22)
            for lv in (1, 2):
                wall.box("tile", 0, 0.06, plinth_h + lv * floor_h, w + 0.14, 0.14, 0.22)

    # 3. East Main Entrance (shared porticos.json + crimson shopfront + 2F open gallery + 3F ribbon)
    spec = PORTICOS["xiangzhang"]
    depth = spec["depth"]
    canopy_y = spec["canopyY"]
    canopy_t = spec["canopyThick"]
    canopy_w = spec["canopyW"]

    # Bold crimson ground-floor shopfront surround (split around 10m door opening so portico doors stay open!)
    door_half = spec["doorW"] * 0.5
    wing_outer = min(7.6, east_wall.length * 0.5 - 2.0)
    wing_w = max(0.8, wing_outer - door_half)
    for side in (-1, 1):
        u_wing = side * (door_half + wing_w * 0.5)
        east_wall.box("shop_red", u_wing, 0.20, plinth_h + 2.02, wing_w, 0.40, 4.04)
    # Transom header above the recessed double glass doors (clear below z=3.75)
    east_wall.box("shop_red", 0.0, 0.20, 4.35, spec["doorW"] + 0.4, 0.40, 1.15)
    if detail_level != "lod2":
        east_wall.box("shop_red", 0.0, 0.28, 4.65, wing_outer * 2.0 + 0.3, 0.48, 0.56)

    # Exact shared portico frame (columns at u=[-5.7,-1.9,1.9,5.7], v=depth-0.7=2.7)
    build_portico(east_wall, "xiangzhang")

    # Crimson wrap on portico fascia (proud of trim by 0.04m so zero z-fighting) + sign
    east_wall.box("shop_red", 0.0, depth - 0.11, canopy_y + canopy_t * 0.5, canopy_w + 0.26, 0.08, canopy_t - 0.06)
    for side in (-1, 1):
        east_wall.box("shop_red", side * (canopy_w * 0.5 + 0.14), depth * 0.5 - 0.15, canopy_y + canopy_t * 0.5, 0.08, depth + 0.24, canopy_t - 0.06)
    if detail_level != "lod2":
        east_wall.sign(0.0, depth - 0.02, canopy_y + canopy_t * 0.5, 6.2, 0.62)

    # 2F Recessed open gallery above portico (64290/front.jpg)
    gal_w = min(13.6, east_wall.length - 7.6)
    gal_z0 = plinth_h + floor_h
    gal_z1 = plinth_h + 2 * floor_h
    if detail_level != "lod2":
        east_wall.box("tile", 0.0, 0.82, gal_z0 + 0.54, gal_w, 0.24, 1.08)
        east_wall.box("mullion", 0.0, 0.82, gal_z0 + 1.12, gal_w + 0.1, 0.14, 0.08)
        east_wall.box("tile", 0.0, 0.44, gal_z0 + 0.08, gal_w, 0.92, 0.16)
        east_wall.box("trim", 0.0, 0.44, gal_z1 - 0.12, gal_w + 0.2, 0.96, 0.24)
        for u_col in (-gal_w * 0.44, -gal_w * 0.15, gal_w * 0.15, gal_w * 0.44):
            east_wall.box("tile", u_col, 0.78, 0.5 * (gal_z0 + gal_z1), 0.26, 0.26, floor_h - 0.18)
    east_wall.ribbon(0.0, gal_z0 + 2.15, gal_w - 0.8, 2.15, pitch=1.35, v=0.04)

    # 3F Continuous clerestory ribbon (64290/front.jpg)
    east_wall.ribbon(0.0, plinth_h + 2 * floor_h + 2.15, gal_w + 1.0, 1.85, pitch=1.22, v=0.04)

    # Wall-mounted streetlamp arm on right side of east wall (64290/front.jpg)
    if detail_level == "lod0":
        east_wall.box("mullion", east_wall.length * 0.34, 0.48, plinth_h + floor_h + 0.95, 0.08, 0.95, 0.08)
        east_wall.box("frost", east_wall.length * 0.34, 0.96, plinth_h + floor_h + 0.88, 0.28, 0.42, 0.14)

    # 4. Signature Rounded Corner Drums + Full-Height Vertical Dark Glass Stairwell Bays (64290/front.jpg)
    drum_segs = 24 if detail_level == "lod0" else 14 if detail_level == "lod1" else 8
    for corner_pt, is_ne in ((se_corner, False), (ne_corner, True)):
        # Slightly inset drum so it rounds the building corner cleanly without clipping portico columns
        _add_drum(bm, corner_pt[0], corner_pt[1], 1.72, plinth_h, wall_top + 0.35, drum_segs, mats["tile"], True)
        _add_drum(bm, corner_pt[0], corner_pt[1], 1.84, 0.0, plinth_h + 0.04, drum_segs, mats["plinth"], False)
        if detail_level != "lod2":
            for bz in (plinth_h + floor_h, plinth_h + 2 * floor_h, wall_top):
                _add_drum(bm, corner_pt[0], corner_pt[1], 1.78, bz - 0.12, bz + 0.12, drum_segs, mats["trim"], False)
            # Subtle golden high-elevation nameplate band facing east on the parapet frieze beside the NE drum
            if is_ne:
                east_wall.box("gold", east_wall.length * 0.5 - 3.9, 0.18, wall_top - 0.35, 1.35, 0.10, 0.48)

    # Flanking full-height vertical dark-framed glass stairwell bays next to both drums (64290/front.jpg)
    for u_bay in (-east_wall.length * 0.5 + 2.35, east_wall.length * 0.5 - 2.35):
        east_wall.box("mullion", u_bay, 0.12, plinth_h + (wall_top - plinth_h) * 0.5, 1.56, 0.24, wall_top - plinth_h - 0.5)
        east_wall.panel("glass", u_bay, 0.25, plinth_h + (wall_top - plinth_h) * 0.5, 1.32, wall_top - plinth_h - 0.78)
        if detail_level != "lod2":
            for hz in range(1, 10):
                z_bar = plinth_h + hz * 1.24
                if z_bar < wall_top - 0.4:
                    east_wall.box("mullion", u_bay, 0.26, z_bar, 1.48, 0.07, 0.07)

    # 5. All Other Facades: Courtyard Open Gallery, Pill Windows (61744), Secondary Curved Canopy & Stairwell
    for i, wall in enumerate(walls):
        if i == east_idx:
            continue
        w = wall.length
        if i == cn_idx:
            # Inner courtyard north wall facing north plaza: ground red accent + 2F gallery + 3F ribbon
            wall.box("shop_red", 0.0, 0.18, plinth_h + 1.95, max(4.0, w - 3.6), 0.36, 3.9)
            wall.ribbon(0.0, plinth_h + 2.1, max(4.0, w - 4.8), 2.15, pitch=1.4, v=0.38)
            wall.ribbon(0.0, plinth_h + floor_h + 2.15, max(4.0, w - 3.8), 2.0, pitch=1.32, v=0.05)
            wall.ribbon(0.0, plinth_h + 2 * floor_h + 2.15, max(4.0, w - 3.8), 1.82, pitch=1.22, v=0.05)
        elif i == south_idx:
            # Long south facade facing canteen-road (photo 61744): pill-shaped rounded windows + curved canopy
            # Secondary entrance on east third of south wall
            ent_u = w * 0.33
            _add_rounded_bottom_stair_window(wall, ent_u + 3.8, plinth_h + 1.2, wall_top - 1.1, 2.25, detail_level)
            _add_curved_quarter_canopy(wall, ent_u, plinth_h + 3.55, 5.4, 2.15, detail_level)
            wall.ribbon(ent_u, plinth_h + 1.65, 3.4, 3.0, pitch=1.15, v=0.08)

            # Iconic horizontal pill windows on 2F & 3F; rectangular bays on 1F (photo 61744)
            n_bays = max(4, int((w - 14.0) / 11.5))
            usable = w - 16.0
            for k in range(n_bays):
                bu = -w * 0.5 + 4.5 + (k + 0.5) * (usable / n_bays)
                if abs(bu - ent_u) < 4.5 or abs(bu - (ent_u + 3.8)) < 2.8:
                    continue
                for lv in (1, 2):
                    _add_pill_window(wall, bu, plinth_h + lv * floor_h + 2.05, 6.2, 1.72, detail_level)
                wall.window(bu - 1.6, plinth_h + 1.85, 2.2, 2.15, lights=2)
                wall.window(bu + 1.6, plinth_h + 1.85, 2.2, 2.15, lights=2)
                if detail_level == "lod0" and k % 2 == 0:
                    wall.box("trim", bu + 3.3, 0.24, plinth_h + floor_h + 1.25, 0.72, 0.42, 0.56)
        elif i == ce_idx:
            # Courtyard east wall with pill windows (photo 61744 left background)
            for lv in (1, 2):
                _add_pill_window(wall, 0.0, plinth_h + lv * floor_h + 2.05, min(7.2, w - 5.0), 1.72, detail_level)
            wall.ribbon(0.0, plinth_h + 1.85, max(4.0, w - 5.5), 2.1, pitch=1.45, v=0.05)
        else:
            # West & North service facades: clean white-tile bands & recessed windows
            for lv in range(levels):
                z = plinth_h + lv * floor_h + 2.05
                n_w = max(3, int((w - 4.0) / 5.2))
                span = w - 5.0
                for k in range(n_w):
                    u_w = -span * 0.5 + (k + 0.5) * (span / n_w)
                    wall.window(u_w, z, 3.2, 2.05 if lv else 2.2, lights=3)

    # 6. Chamfered Open Exterior Staircase Tower at inner L-notch (photo 61744 center)
    if detail_level != "lod2":
        nx_c, ny_c = inner_notch[0] + 1.4, inner_notch[1] + 1.4
        for lv in range(levels):
            lz = plinth_h + lv * floor_h
            # Cantilevered chamfered white-tile landing slab & parapet
            add_box_to_bm(bm, nx_c, ny_c, lz + 0.14, 4.2, 3.8, 0.28, 0.15, mats["tile"])
            add_box_to_bm(bm, nx_c + 1.65, ny_c, lz + 0.65, 0.24, 3.6, 1.05, 0.15, mats["tile"])
            add_box_to_bm(bm, nx_c, ny_c + 1.55, lz + 0.65, 4.0, 0.24, 1.05, 0.15, mats["tile"])
            add_box_to_bm(bm, nx_c + 1.65, ny_c, lz + 1.24, 0.14, 3.6, 0.08, 0.15, mats["mullion"])
        for px, py in ((nx_c + 1.75, ny_c + 1.55), (nx_c - 1.65, ny_c + 1.55), (nx_c + 1.75, ny_c - 1.45)):
            add_box_to_bm(bm, px, py, plinth_h + (wall_top - plinth_h) * 0.5, 0.42, 0.42, wall_top - plinth_h, 0.15, mats["tile"])

    # 7. Flat parapet roof + mechanical HVAC penthouses & ventilation ducts
    build_flat_roof_into_bm(bm, pts, wall_top, mats["tile"], mats["roof_flat"], mats["trim"], detail_level=detail_level)
    if detail_level != "lod2":
        ang_o, cx_o, cy_o, len_o, _wid_o = compute_obb_frame(pts)
        ca_o, sa_o = math.cos(ang_o), math.sin(ang_o)
        for k, (pw, pd, ph) in ((-0.22, (5.8, 4.2, 2.2)), (0.12, (4.8, 3.4, 1.75))):
            sx = cx_o + ca_o * (len_o * k)
            sy = cy_o + sa_o * (len_o * k)
            if _point_in_poly(sx, sy, pts):
                add_box_to_bm(bm, sx, sy, wall_top + ph * 0.5, pw, pd, ph, ang_o, mats["tile"])
                add_box_to_bm(bm, sx, sy, wall_top + ph + 0.12, pw + 0.35, pd + 0.35, 0.24, ang_o, mats["roof_flat"])
                if detail_level == "lod0":
                    add_box_to_bm(bm, sx + ca_o * 1.4, sy + sa_o * 1.4, wall_top + 0.75, 1.2, 1.2, 1.3, ang_o, mats["mullion"])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"xiangzhang_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"xiangzhang_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    apply_box_uv_meters(obj, meters_per_tile=2.4)
    obj.data.validate(verbose=False)
    obj.data.calc_loop_triangles()
    return obj
