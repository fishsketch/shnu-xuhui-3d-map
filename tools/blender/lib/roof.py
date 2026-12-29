"""3D Roof builders (flat parapet+props, pitched hip/gable bars, and clean multi-wing roofs)."""
from __future__ import annotations

import math
from typing import Sequence
import bmesh
from mathutils import Matrix, Vector

from .coords import Pt2, compute_obb_frame, ensure_ccw, frame_point
from .facade import add_box_to_bm, extrude_polygon_to_bm, offset_poly_simple


def build_flat_roof_into_bm(
    bm: bmesh.types.BMesh,
    poly_xy: Sequence[Pt2],
    wall_top: float,
    parapet_mat_idx: int,
    deck_mat_idx: int,
    prop_mat_idx: int,
    detail_level: str = "lod0",
) -> None:
    """Flat roof with parapet coping, recessed deck, and rooftop mechanical penthouses."""
    pts = ensure_ccw(poly_xy)
    parapet_h = 0.85
    # Parapet ring as outer extrusion minus inner deck visual
    outer = offset_poly_simple(pts, 0.12)
    extrude_polygon_to_bm(bm, outer, wall_top, wall_top + parapet_h, parapet_mat_idx)
    # Recessed roof deck sitting above the parapet floor slightly? Better: make parapet walls around perimeter
    # Build parapet wall segments cleanly around perimeter so deck sits at wall_top + 0.05
    extrude_polygon_to_bm(bm, pts, wall_top, wall_top + 0.06, deck_mat_idx)

    # Rooftop mechanical bulkhead / water tank for aerial realism
    if detail_level != "lod2":
        ang, cx, cy, w, d = compute_obb_frame(pts)
        if w > 12.0 and d > 6.0:
            add_box_to_bm(
                bm,
                cx + math.cos(ang) * (w * 0.18),
                cy + math.sin(ang) * (w * 0.18),
                wall_top + 0.06 + 1.1,
                min(6.0, w * 0.18),
                min(4.0, d * 0.35),
                2.2,
                ang,
                prop_mat_idx,
            )
            if detail_level == "lod0":
                add_box_to_bm(
                    bm,
                    cx - math.cos(ang) * (w * 0.22),
                    cy - math.sin(ang) * (w * 0.22),
                    wall_top + 0.06 + 0.55,
                    2.6,
                    1.8,
                    1.1,
                    ang,
                    prop_mat_idx,
                )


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
    """Build a hipped pitched roof fitted to the OBB of an L2 rectangular building polygon."""
    ang, cx, cy, length, width = compute_obb_frame(poly_xy)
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
