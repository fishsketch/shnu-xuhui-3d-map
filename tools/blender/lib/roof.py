"""3D Roof builders (flat parapet+props, pitched hip/gable bars, and clean multi-wing roofs)."""
from __future__ import annotations

import math
from typing import Sequence
import bmesh
from mathutils import Matrix, Vector

from .coords import Pt2, compute_obb_frame, ensure_ccw, frame_point
from .facade import add_box_to_bm, extrude_polygon_to_bm, offset_poly_simple


def _point_in_poly(px: float, py: float, pts: Sequence[Pt2]) -> bool:
    """Ray-casting point-in-polygon check in 2D."""
    inside = False
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        if ((y1 > py) != (y2 > py)) and (px < (x2 - x1) * (py - y1) / ((y2 - y1) or 1e-9) + x1):
            inside = not inside
    return inside


def _poly_area(pts: Sequence[Pt2]) -> float:
    area = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        area += x1 * y2 - x2 * y1
    return abs(area) * 0.5


def _seg_intersect(a: Pt2, b: Pt2, c: Pt2, d: Pt2) -> bool:
    def ccw(p1: Pt2, p2: Pt2, p3: Pt2) -> float:
        return (p2[0] - p1[0]) * (p3[1] - p1[1]) - (p2[1] - p1[1]) * (p3[0] - p1[0])
    d1 = ccw(a, b, c)
    d2 = ccw(a, b, d)
    d3 = ccw(c, d, a)
    d4 = ccw(c, d, b)
    return ((d1 > 1e-6 and d2 < -1e-6) or (d1 < -1e-6 and d2 > 1e-6)) and (
        (d3 > 1e-6 and d4 < -1e-6) or (d3 < -1e-6 and d4 > 1e-6)
    )


def _poly_self_intersects(pts: Sequence[Pt2]) -> bool:
    n = len(pts)
    if n < 4:
        return False
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            c, d = pts[j], pts[(j + 1) % n]
            if _seg_intersect(a, b, c, d):
                return True
    return False


def _edge_flipped(orig: Sequence[Pt2], offset: Sequence[Pt2]) -> bool:
    n = len(orig)
    if len(offset) != n:
        return True
    for i in range(n):
        j = (i + 1) % n
        ox, oy = orig[j][0] - orig[i][0], orig[j][1] - orig[i][1]
        fx, fy = offset[j][0] - offset[i][0], offset[j][1] - offset[i][1]
        if ox * fx + oy * fy <= 1e-6:
            return True
    return False


def _safe_inset_limit(pts: Sequence[Pt2], max_inset: float) -> float:
    base_area = _poly_area(pts)
    d = max_inset
    while d >= 0.5:
        inner = offset_poly_simple(pts, -d)
        if not _poly_self_intersects(inner) and not _edge_flipped(pts, inner) and _poly_area(inner) > base_area * 0.04:
            return d
        d -= 0.35
    return 0.0


def build_swept_hip_roof_into_bm(
    bm: bmesh.types.BMesh,
    poly_xy: Sequence[Pt2],
    eave_z: float,
    slope_rad: float,
    overhang: float,
    roof_mat_idx: int,
    soffit_mat_idx: int,
    fascia_mat_idx: int,
    detail_level: str = "lod0",
) -> None:
    """Polygon-conforming swept hipped roof for concave L/U/T heritage buildings (zero OBB overhang)."""
    pts = ensure_ccw(poly_xy)
    _ang, _cx, _cy, _length, width = compute_obb_frame(pts)
    max_inset = min(width * 0.44, 6.8)
    limit = _safe_inset_limit(pts, max_inset)
    if limit < 0.7:
        build_flat_roof_into_bm(bm, pts, eave_z, soffit_mat_idx, roof_mat_idx, fascia_mat_idx, detail_level)
        return

    eave_ring = offset_poly_simple(pts, overhang)
    if _poly_self_intersects(eave_ring) or _edge_flipped(pts, eave_ring):
        eave_ring = offset_poly_simple(pts, 0.15)
        if _poly_self_intersects(eave_ring) or _edge_flipped(pts, eave_ring):
            eave_ring = list(pts)

    top_ring = offset_poly_simple(pts, -limit)
    eave_thick = 0.22
    rise = max(1.4, min(limit * math.tan(slope_rad), 5.0))
    z_bot = eave_z
    z_eave = eave_z + eave_thick
    z_top = z_eave + rise

    # Bottom soffit & fascia rim
    b_verts = [bm.verts.new((x, y, z_bot)) for x, y in eave_ring]
    e_verts = [bm.verts.new((x, y, z_eave)) for x, y in eave_ring]
    try:
        f_sof = bm.faces.new(list(reversed(b_verts)))
        f_sof.material_index = soffit_mat_idx
    except ValueError:
        pass
    n = len(eave_ring)
    for i in range(n):
        j = (i + 1) % n
        try:
            f_fas = bm.faces.new([b_verts[i], b_verts[j], e_verts[j], e_verts[i]])
            f_fas.material_index = fascia_mat_idx
        except ValueError:
            pass

    rings: list[tuple[list[bmesh.types.BMVert], list[Pt2]]] = [(e_verts, eave_ring)]
    if detail_level == "lod0" and limit > 2.2:
        mid_ring = offset_poly_simple(pts, -limit * 0.5)
        if not _poly_self_intersects(mid_ring) and not _edge_flipped(pts, mid_ring):
            m_verts = [bm.verts.new((x, y, z_eave + rise * 0.54)) for x, y in mid_ring]
            rings.append((m_verts, mid_ring))
    t_verts = [bm.verts.new((x, y, z_top)) for x, y in top_ring]
    rings.append((t_verts, top_ring))

    for r_idx in range(len(rings) - 1):
        lo_v = rings[r_idx][0]
        hi_v = rings[r_idx + 1][0]
        for i in range(n):
            j = (i + 1) % n
            try:
                f_sl = bm.faces.new([lo_v[i], lo_v[j], hi_v[j], hi_v[i]])
                f_sl.material_index = roof_mat_idx
            except ValueError:
                pass

    try:
        f_cap = bm.faces.new(t_verts)
        f_cap.material_index = roof_mat_idx
    except ValueError:
        pass

    if detail_level != "lod2":
        for i in range(n):
            p0, p1 = top_ring[i], top_ring[(i + 1) % n]
            elen = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
            if elen < 0.6:
                continue
            ang_e = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
            add_box_to_bm(bm, 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1]), z_top + 0.08, elen + 0.16, 0.26, 0.20, ang_e, fascia_mat_idx)


def build_flat_roof_into_bm(
    bm: bmesh.types.BMesh,
    poly_xy: Sequence[Pt2],
    wall_top: float,
    parapet_mat_idx: int,
    deck_mat_idx: int,
    prop_mat_idx: int,
    detail_level: str = "lod0",
) -> None:
    """Flat roof with clean perimeter parapet walls, recessed deck, and safe rooftop penthouses."""
    pts = ensure_ccw(poly_xy)
    parapet_h = 0.80
    # Clean recessed roof deck
    extrude_polygon_to_bm(bm, pts, wall_top, wall_top + 0.08, deck_mat_idx)

    # Thin perimeter parapet walls along each edge (never buries roof deck)
    n = len(pts)
    for i in range(n):
        p0 = pts[i]
        p1 = pts[(i + 1) % n]
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        elen = math.hypot(dx, dy)
        if elen < 0.4:
            continue
        ang_e = math.atan2(dy, dx)
        ux, uy = dx / elen, dy / elen
        nx, ny = uy, -ux
        mx = 0.5 * (p0[0] + p1[0]) - nx * 0.04
        my = 0.5 * (p0[1] + p1[1]) - ny * 0.04
        add_box_to_bm(bm, mx, my, wall_top + parapet_h * 0.5, elen + 0.22, 0.26, parapet_h, ang_e, parapet_mat_idx)

    # Rooftop mechanical bulkhead / water tank strictly inside polygon
    if detail_level != "lod2":
        ang, cx, cy, w, d = compute_obb_frame(pts)
        ca, sa = math.cos(ang), math.sin(ang)

        def inside_safe(bx: float, by: float, hw: float, hd: float) -> bool:
            if not _point_in_poly(bx, by, pts):
                return False
            for sx in (-hw - 1.2, hw + 1.2):
                for sy in (-hd - 1.2, hd + 1.2):
                    px = bx + sx * ca - sy * sa
                    py = by + sx * sa + sy * ca
                    if not _point_in_poly(px, py, pts):
                        return False
            return True

        if w > 12.0 and d > 6.0:
            bw = min(6.0, w * 0.18)
            bd = min(4.0, d * 0.35)
            mx = cx + ca * (w * 0.18)
            my = cy + sa * (w * 0.18)
            if inside_safe(mx, my, bw * 0.5, bd * 0.5):
                add_box_to_bm(bm, mx, my, wall_top + 0.08 + 1.05, bw, bd, 2.1, ang, prop_mat_idx)
            if detail_level == "lod0":
                mx2 = cx - ca * (w * 0.22)
                my2 = cy - sa * (w * 0.22)
                if inside_safe(mx2, my2, 1.3, 0.9):
                    add_box_to_bm(bm, mx2, my2, wall_top + 0.08 + 0.55, 2.6, 1.8, 1.1, ang, prop_mat_idx)


def add_pitched_bar_roof_into_bm(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    length: float,
    width: float,
    angle: float,
    eave_z: float,
    ridge_h: float,
    overhang: float,
    roof_mat_idx: int,
    soffit_mat_idx: int,
    fascia_mat_idx: int,
    ridge_mat_idx: int,
    gable_mat_idx: int | None = None,
    hip_ends: tuple[bool, bool] = (True, True),
    detail_level: str = "lod0",
) -> None:
    """
    Build a crisp 3D pitched roof for a rectangular bar centered at (cx, cy),
    oriented along `angle` (length along local X, width along local Y).
    Supports hipped ends, gabled ends (with optional Chinese red gable wall),
    white overhanging soffits, dark fascia trim, and raised tile ridge caps.
    """
    hl = length * 0.5 + overhang
    hw = width * 0.5 + overhang
    eave_thick = 0.22

    # Hip setback at ends (if hipped, ridge ends inset by hw; if gabled, ridge runs full length)
    hip_l = hw * 0.92 if hip_ends[0] else 0.0
    hip_r = hw * 0.92 if hip_ends[1] else 0.0
    ridge_x0 = -hl + hip_l
    ridge_x1 = hl - hip_r
    if ridge_x1 < ridge_x0:
        mid = 0.5 * (ridge_x0 + ridge_x1)
        ridge_x0 = ridge_x1 = mid

    ca, sa = math.cos(angle), math.sin(angle)

    def to_world(lx: float, ly: float, lz: float) -> Vector:
        return Vector((cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, lz))

    # Build solid roof volume (bottom soffit plane at eave_z, top slopes meeting at ridge_z)
    z_bot = eave_z
    z_eave_top = eave_z + eave_thick
    z_ridge = eave_z + eave_thick + ridge_h

    # Bottom eave perimeter vertices
    b_sw = bm.verts.new(to_world(-hl, -hw, z_bot))
    b_se = bm.verts.new(to_world(hl, -hw, z_bot))
    b_ne = bm.verts.new(to_world(hl, hw, z_bot))
    b_nw = bm.verts.new(to_world(-hl, hw, z_bot))

    # Top eave perimeter vertices
    t_sw = bm.verts.new(to_world(-hl, -hw, z_eave_top))
    t_se = bm.verts.new(to_world(hl, -hw, z_eave_top))
    t_ne = bm.verts.new(to_world(hl, hw, z_eave_top))
    t_nw = bm.verts.new(to_world(-hl, hw, z_eave_top))

    # Ridge vertices
    r_w = bm.verts.new(to_world(ridge_x0, 0.0, z_ridge))
    r_e = bm.verts.new(to_world(ridge_x1, 0.0, z_ridge))

    def mkface(vs, m_idx):
        try:
            f = bm.faces.new(vs)
            f.material_index = m_idx
        except ValueError:
            pass

    # Soffit (bottom)
    mkface([b_sw, b_nw, b_ne, b_se], soffit_mat_idx)
    # Fascia perimeter
    mkface([b_sw, b_se, t_se, t_sw], fascia_mat_idx)
    mkface([b_se, b_ne, t_ne, t_se], fascia_mat_idx)
    mkface([b_ne, b_nw, t_nw, t_ne], fascia_mat_idx)
    mkface([b_nw, b_sw, t_sw, t_nw], fascia_mat_idx)

    # Roof slopes
    mkface([t_sw, t_se, r_e, r_w], roof_mat_idx)  # South slope
    mkface([t_ne, t_nw, r_w, r_e], roof_mat_idx)  # North slope

    # West end (hip or gable)
    if hip_ends[0]:
        mkface([t_nw, t_sw, r_w], roof_mat_idx)
    else:
        g_idx = gable_mat_idx if gable_mat_idx is not None else roof_mat_idx
        mkface([t_nw, t_sw, r_w], g_idx)

    # East end (hip or gable)
    if hip_ends[1]:
        mkface([t_se, t_ne, r_e], roof_mat_idx)
    else:
        g_idx = gable_mat_idx if gable_mat_idx is not None else roof_mat_idx
        mkface([t_se, t_ne, r_e], g_idx)

    # Raised main ridge cap (屋脊)
    if detail_level != "lod2":
        rcx, rcy = frame_point(cx, cy, angle, 0.5 * (ridge_x0 + ridge_x1), 0.0)
        add_box_to_bm(bm, rcx, rcy, z_ridge + 0.08, max(0.5, ridge_x1 - ridge_x0 + 0.3), 0.34, 0.24, angle, ridge_mat_idx)

        # Hip ridge caps (垂脊) for hipped ends
        if detail_level == "lod0":
            for end_idx, (is_hip, rx, ex) in enumerate([(hip_ends[0], ridge_x0, -hl), (hip_ends[1], ridge_x1, hl)]):
                if is_hip:
                    for ey in (-hw, hw):
                        p_r = to_world(rx, 0.0, z_ridge)
                        p_e = to_world(ex, ey, z_eave_top)
                        mid = 0.5 * (p_r + p_e)
                        vec = p_e - p_r
                        seg_l = vec.length
                        # Add simple sloped ridge prism via 2D yaw + pitch
                        yaw = math.atan2(vec.y, vec.x)
                        pitch = math.atan2(vec.z, math.hypot(vec.x, vec.y))
                        res = bmesh.ops.create_cube(bm, size=1.0)
                        verts = res["verts"]
                        xf = (
                            Matrix.Translation(mid)
                            @ Matrix.Rotation(yaw, 4, "Z")
                            @ Matrix.Rotation(-pitch, 4, "Y")
                            @ Matrix.Diagonal((seg_l, 0.22, 0.16, 1.0))
                        )
                        bmesh.ops.transform(bm, matrix=xf, verts=verts)
                        vset = set(verts)
                        for f in bm.faces:
                            if all(v in vset for v in f.verts):
                                f.material_index = ridge_mat_idx


def build_hip_roof_from_poly_into_bm(
    bm: bmesh.types.BMesh,
    poly_xy: Sequence[Pt2],
    eave_z: float,
    slope_rad: float,
    overhang: float,
    roof_mat_idx: int,
    trim_mat_idx: int,
    fascia_mat_idx: int,
    detail_level: str = "lod0",
) -> None:
    """Build a hipped pitched roof fitted to rectangular polygons, or stepped roof for concave polygons."""
    pts = ensure_ccw(poly_xy)
    ang, cx, cy, length, width = compute_obb_frame(pts)
    poly_area = _poly_area(pts)
    obb_area = max(1e-4, length * width)
    if poly_area / obb_area < 0.86:
        # Concave/L-shaped footprint: use polygon-conforming swept hipped roof (zero OBB overhang)
        build_swept_hip_roof_into_bm(
            bm, pts, eave_z, slope_rad, overhang, roof_mat_idx, trim_mat_idx, fascia_mat_idx, detail_level
        )
        return
    ridge_h = max(1.6, min(width * 0.5 * math.tan(slope_rad), 6.5))
    add_pitched_bar_roof_into_bm(
        bm,
        cx,
        cy,
        length,
        width,
        ang,
        eave_z,
        ridge_h,
        overhang,
        roof_mat_idx=roof_mat_idx,
        soffit_mat_idx=trim_mat_idx,
        fascia_mat_idx=fascia_mat_idx,
        ridge_mat_idx=fascia_mat_idx,
        hip_ends=(True, True),
        detail_level=detail_level,
    )
