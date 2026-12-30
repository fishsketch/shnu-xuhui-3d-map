"""Procedural 3D architectural facade grammar for Blender (L2 & L1 shared components)."""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh
from mathutils import Matrix, Vector

from .coords import Pt2, ensure_ccw


def create_mesh_object(name: str, bm: bmesh.types.BMesh, mat: bpy.types.Material | None = None) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def add_box_to_bm(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    cz: float,
    sx: float,
    sy: float,
    sz: float,
    rot_z: float = 0.0,
    mat_index: int = 0,
) -> None:
    """Add an oriented box centered at (cx, cy, cz) with full dimensions (sx, sy, sz)."""
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    ca, sa = math.cos(rot_z), math.sin(rot_z)
    corners = (
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
        (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
    )
    vs = [bm.verts.new((cx + x * ca - y * sa, cy + x * sa + y * ca, cz + z)) for x, y, z in corners]
    for quad in (
        (vs[3], vs[2], vs[1], vs[0]),
        (vs[4], vs[5], vs[6], vs[7]),
        (vs[0], vs[1], vs[5], vs[4]),
        (vs[1], vs[2], vs[6], vs[5]),
        (vs[2], vs[3], vs[7], vs[6]),
        (vs[3], vs[0], vs[4], vs[7]),
    ):
        f = bm.faces.new(quad)
        f.material_index = mat_index


def extrude_polygon_to_bm(
    bm: bmesh.types.BMesh,
    poly_xy: Sequence[Pt2],
    z_bottom: float,
    z_top: float,
    mat_index: int = 0,
) -> None:
    """Extrude a CCW 2D polygon cleanly from z_bottom to z_top."""
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    if n < 3 or z_top <= z_bottom:
        return
    bot_verts = [bm.verts.new((x, y, z_bottom)) for x, y in pts]
    top_verts = [bm.verts.new((x, y, z_top)) for x, y in pts]

    # Bottom face (reverse order for -Z normal)
    try:
        f_bot = bm.faces.new(list(reversed(bot_verts)))
        f_bot.material_index = mat_index
    except ValueError:
        pass

    # Top face (+Z normal)
    try:
        f_top = bm.faces.new(top_verts)
        f_top.material_index = mat_index
    except ValueError:
        pass

    # Side walls
    for i in range(n):
        j = (i + 1) % n
        try:
            f_side = bm.faces.new([bot_verts[i], bot_verts[j], top_verts[j], top_verts[i]])
            f_side.material_index = mat_index
        except ValueError:
            pass


def offset_poly_simple(poly_xy: Sequence[Pt2], dist: float) -> list[Pt2]:
    """Simple mitered outward offset for CCW 2D polygon."""
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    out: list[Pt2] = []
    for i in range(n):
        p_prev = pts[(i - 1) % n]
        p_curr = pts[i]
        p_next = pts[(i + 1) % n]
        e1x, e1y = p_curr[0] - p_prev[0], p_curr[1] - p_prev[1]
        e2x, e2y = p_next[0] - p_curr[0], p_next[1] - p_curr[1]
        l1 = math.hypot(e1x, e1y) or 1.0
        l2 = math.hypot(e2x, e2y) or 1.0
        # Outward normals for CCW polygon: (dy, -dx)
        n1x, n1y = e1y / l1, -e1x / l1
        n2x, n2y = e2y / l2, -e2x / l2
        bx, by = n1x + n2x, n1y + n2y
        bl = math.hypot(bx, by)
        if bl < 1e-4:
            out.append((p_curr[0] + n1x * dist, p_curr[1] + n1y * dist))
        else:
            bx /= bl
            by /= bl
            dot = max(0.35, n1x * bx + n1y * by)
            scale = min(abs(dist) * 2.2, abs(dist) / dot) * (1.0 if dist >= 0 else -1.0)
            out.append((p_curr[0] + bx * scale, p_curr[1] + by * scale))
    return out


def add_wall_bay_detail(
    bm: bmesh.types.BMesh,
    p0: Pt2,
    p1: Pt2,
    z_base: float,
    levels: int,
    floor_h: float,
    bay_w: float,
    mats: dict[str, int],
    spandrel_mat: str = "ochre_stucco",
    ground_brick: bool = True,
    detail_level: str = "lod0",
) -> None:
    """
    Populate a straight wall edge p0->p1 (CCW, outward normal on right) with
    3D protruding pilasters, recessed window bays, sills, spandrels, mullions, and cornice.
    """
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    edge_len = math.hypot(dx, dy)
    if edge_len < 3.2:
        return
    ang = math.atan2(dy, dx)
    ux, uy = dx / edge_len, dy / edge_len
    # Outward normal for CCW edge p0->p1
    nx, ny = uy, -ux

    n_bays = max(1, int(round((edge_len - 0.8) / bay_w)))
    actual_bay = (edge_len - 0.6) / n_bays
    start_u = 0.3

    total_h = levels * floor_h

    # Protruding vertical pilasters between bays
    if detail_level != "lod2":
        for i in range(n_bays + 1):
            u = start_u + i * actual_bay
            px = p0[0] + ux * u + nx * 0.06
            py = p0[1] + uy * u + ny * 0.06
            pil_w = 0.38 if (i == 0 or i == n_bays) else 0.30
            add_box_to_bm(bm, px, py, z_base + total_h * 0.5, pil_w, 0.16, total_h, ang, mats["wall"])

    # Window bays per floor
    win_w = max(0.9, actual_bay * 0.64)
    for lv in range(levels):
        fl_z0 = z_base + lv * floor_h
        is_ground = (lv == 0)
        win_h = floor_h * (0.56 if is_ground else 0.54)
        sill_z = fl_z0 + (0.95 if is_ground else 1.05)
        win_cz = sill_z + win_h * 0.5

        for i in range(n_bays):
            u = start_u + (i + 0.5) * actual_bay
            bx = p0[0] + ux * u
            by = p0[1] + uy * u

            # Spandrel panel below window on upper floors (or brick if ground)
            if not is_ground and spandrel_mat in mats:
                sp_h = 0.92
                add_box_to_bm(
                    bm,
                    bx + nx * 0.03,
                    by + ny * 0.03,
                    fl_z0 + sp_h * 0.5 + 0.06,
                    win_w + 0.06,
                    0.08,
                    sp_h,
                    ang,
                    mats[spandrel_mat],
                )
            elif is_ground and ground_brick and detail_level == "lod0":
                add_box_to_bm(
                    bm,
                    bx + nx * 0.02,
                    by + ny * 0.02,
                    fl_z0 + 0.45,
                    win_w + 0.04,
                    0.06,
                    0.85,
                    ang,
                    mats["wall"],
                )

            if detail_level == "lod2":
                # Simple glass band on lod2
                add_box_to_bm(bm, bx + nx * 0.03, by + ny * 0.03, win_cz, win_w, 0.06, win_h, ang, mats["glass"])
                continue

            # Outer window frame box
            add_box_to_bm(
                bm,
                bx + nx * 0.04,
                by + ny * 0.04,
                win_cz,
                win_w,
                0.08,
                win_h,
                ang,
                mats["mullion"],
            )
            # Glass pane slightly proud of frame back so no z-fighting
            add_box_to_bm(
                bm,
                bx + nx * 0.055,
                by + ny * 0.055,
                win_cz,
                win_w - 0.14,
                0.04,
                win_h - 0.14,
                ang,
                mats["glass"],
            )

            if detail_level == "lod0":
                # Mullions (vertical + horizontal transom)
                add_box_to_bm(
                    bm,
                    bx + nx * 0.08,
                    by + ny * 0.08,
                    win_cz + win_h * 0.16,
                    win_w - 0.08,
                    0.04,
                    0.055,
                    ang,
                    mats["mullion"],
                )
                for mx in (-win_w * 0.18, win_w * 0.18):
                    add_box_to_bm(
                        bm,
                        bx + ux * mx + nx * 0.075,
                        by + uy * mx + ny * 0.075,
                        win_cz,
                        0.05,
                        0.04,
                        win_h - 0.08,
                        ang,
                        mats["mullion"],
                    )
                # Projecting sandstone sill
                add_box_to_bm(
                    bm,
                    bx + nx * 0.10,
                    by + ny * 0.10,
                    sill_z - 0.05,
                    win_w + 0.16,
                    0.18,
                    0.10,
                    ang,
                    mats["trim"],
                )

    # Top cornice band along the wall edge
    mid_x = 0.5 * (p0[0] + p1[0]) + nx * 0.14
    mid_y = 0.5 * (p0[1] + p1[1]) + ny * 0.14
    add_box_to_bm(bm, mid_x, mid_y, z_base + total_h - 0.16, edge_len + 0.25, 0.30, 0.32, ang, mats["trim"])


def build_l2_building(
    name: str,
    poly_xy: Sequence[Pt2],
    levels: int,
    floor_h: float,
    roof_type: str,
    mat_map: dict[str, bpy.types.Material],
    bay_w: float = 3.8,
    detail_level: str = "lod0",
    wall_mat: str = "red_brick",
    spandrel_mat: str = "ochre_stucco",
    trim_mat: str = "cream_plaster",
) -> bpy.types.Object:
    """Build a complete L2 procedural building from footprint polygon with 3D facade & roof."""
    from .roof import build_flat_roof_into_bm, build_hip_roof_from_poly_into_bm

    pts = ensure_ccw(poly_xy)
    plinth_h = 0.75
    wall_top = plinth_h + levels * floor_h

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "wall": idx(wall_mat),
        "spandrel": idx(spandrel_mat),
        "trim": idx(trim_mat),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "roof_slate": idx("slate_tile"),
        "roof_flat": idx("concrete_canopy"),
    }

    bm = bmesh.new()

    # 1. Granite plinth
    plinth_poly = offset_poly_simple(pts, 0.18)
    extrude_polygon_to_bm(bm, plinth_poly, 0.0, plinth_h, mats["plinth"])

    # 2. Main structural shell (slightly inset so 3D bays sit cleanly proud)
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["wall"])

    # 3. 3D Facade bays on each exterior wall
    n = len(pts)
    for i in range(n):
        add_wall_bay_detail(
            bm,
            pts[i],
            pts[(i + 1) % n],
            plinth_h,
            levels,
            floor_h,
            bay_w,
            mats,
            spandrel_mat="spandrel",
            detail_level=detail_level,
        )

    # 4. Roof
    if roof_type in ("hip-slate", "hip-red"):
        build_hip_roof_from_poly_into_bm(
            bm,
            pts,
            wall_top,
            slope_rad=math.radians(26.0),
            overhang=0.65,
            roof_mat_idx=mats["roof_slate"],
            trim_mat_idx=mats["trim"],
            fascia_mat_idx=mats["mullion"],
            detail_level=detail_level,
        )
    else:
        build_flat_roof_into_bm(
            bm,
            pts,
            wall_top,
            parapet_mat_idx=mats["trim"],
            deck_mat_idx=mats["roof_flat"],
            prop_mat_idx=mats["roof_flat"],
            detail_level=detail_level,
        )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    for m in mat_list:
        mesh.materials.append(m)

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj
