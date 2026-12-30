"""
P3-C Zone-Batched Blender 4.2 Builders for all 116 Campus L2 + 128 City L3 buildings.
Uses canonical untextured Blender materials (bound to shared WebP PBR maps at runtime)
so each zone GLB stays ultra-compact while preserving full 3D facade/roof/balcony detail.
"""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh

from .lib.coords import Pt2, compute_obb_frame, ensure_ccw, three_to_blender_poly
from .lib.facade import add_box_to_bm, add_wall_bay_detail, extrude_polygon_to_bm, offset_poly_simple
from .lib.materials import apply_box_uv_meters
from .lib.roof import _point_in_poly, build_flat_roof_into_bm, build_hip_roof_from_poly_into_bm


L2_DORM_STYLES = {"dorm", "canteen", "tower-ivory", "tower-brick"}


def classify_l2_zone(bid: str, style: str, center: Sequence[float]) -> str:
    """Deterministic zone ID matching src/scene/buildings.ts exactly."""
    cx, cz = float(center[0]), float(center[1])
    if cx < 95.0:
        if style in L2_DORM_STYLES:
            return "l2-west-dorms"
        return "l2-west-academic" if cz <= 15.0 else "l2-west-south"
    else:
        if style in ("dorm", "canteen"):
            return "l2-east-dorms"
        return "l2-east-academic"


def _style_materials(style: str) -> tuple[str, str, str, str, float]:
    """Return (wall_mat, spandrel_mat, trim_mat, roof_mat, bay_w) for a building style."""
    if style in ("yijiao", "library-old"):
        return ("red_brick", "ochre_stucco", "cream_plaster", "slate_tile", 3.6)
    if style == "classic-brick":
        return ("red_brick", "red_brick", "cream_plaster", "slate_tile", 3.6)
    if style == "music-hall":
        return ("cream_plaster", "red_brick", "cream_plaster", "slate_tile", 3.6)
    if style == "wenyuan":
        return ("wenyuan_terracotta", "cream_plaster", "cream_plaster", "dark_concrete", 3.6)
    if style == "xiafei":
        return ("xiafei_rust_clad", "cream_plaster", "cream_plaster", "dark_concrete", 4.2)
    if style == "tower-brick":
        return ("red_brick", "red_brick", "cream_plaster", "dark_concrete", 3.6)
    if style in ("dorm", "tower-ivory"):
        return ("dorm_plaster", "ochre_stucco", "cream_plaster", "dark_concrete", 3.5)
    if style == "canteen":
        return ("cream_plaster", "ochre_stucco", "cream_plaster", "dark_concrete", 4.2)
    if style == "garden":
        return ("cream_plaster", "ochre_stucco", "dark_wood", "slate_tile", 3.7)
    if style == "utility":
        return ("travertine_stone", "dark_concrete", "cream_plaster", "dark_concrete", 4.5)
    # modern-academic, jiaoyuan, ball-gym, library-main
    return ("travertine_stone", "cream_plaster", "cream_plaster", "dark_concrete", 3.9)


def _add_dorm_balconies(
    bm: bmesh.types.BMesh,
    p0: Pt2,
    p1: Pt2,
    plinth_h: float,
    levels: int,
    floor_h: float,
    bay_w: float,
    slab_mat: int,
    rail_mat: int,
    spandrel_mat: int,
) -> None:
    """Add true 3D projecting balcony slabs, parapet rails & divider fins on dorm long walls."""
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    elen = math.hypot(dx, dy)
    if elen < 24.0:
        return
    ang = math.atan2(dy, dx)
    ux, uy = dx / elen, dy / elen
    nx, ny = uy, -ux
    n = max(3, int(round(elen / bay_w)))
    width = elen / n
    span = (n - 2) * width
    if span < 8.0:
        return
    mx = 0.5 * (p0[0] + p1[0])
    my = 0.5 * (p0[1] + p1[1])
    total_h = levels * floor_h

    # Vertical divider fins
    for i in range(1, n):
        u = (i / n - 0.5) * elen
        fx = mx + ux * u + nx * 0.48
        fy = my + uy * u + ny * 0.48
        add_box_to_bm(bm, fx, fy, plinth_h + (total_h + 2.8) * 0.5 - 0.9, 0.20, 0.90, max(1.5, total_h - 1.2), ang, slab_mat)

    # Horizontal balcony floor slabs + front parapet + top handrail
    for lv in range(1, levels):
        z = plinth_h + lv * floor_h
        add_box_to_bm(bm, mx + nx * 0.50, my + ny * 0.50, z, span + 0.36, 1.02, 0.18, ang, slab_mat)
        add_box_to_bm(bm, mx + nx * 0.92, my + ny * 0.92, z + 0.33, span + 0.20, 0.11, 0.52, ang, spandrel_mat)
        add_box_to_bm(bm, mx + nx * 0.93, my + ny * 0.93, z + 1.02, span + 0.18, 0.09, 0.08, ang, rail_mat)


def build_l2_zone_chunk(
    zone_id: str,
    buildings: Sequence[dict],
    zone_center: Pt2,
    mat_map: dict[str, bpy.types.Material],
    detail_level: str = "lod0",
) -> tuple[bpy.types.Object, int, bool]:
    """Build all L2 buildings in a campus zone into one merged Blender mesh."""
    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    bm = bmesh.new()
    plinth_m = idx("plinth_stone")
    mullion_m = idx("dark_wood")
    glass_m = idx("window_glass")
    flat_deck_m = idx("dark_concrete")

    for b in buildings:
        poly_b = ensure_ccw(three_to_blender_poly(b["polygon"], zone_center))
        style = b.get("style", "classic-brick")
        levels = max(1, int(b.get("levels", 3)))
        wall_h = float(b.get("height", levels * 3.6))
        floor_h = wall_h / levels
        plinth_h = 0.75
        wall_top = plinth_h + wall_h
        roof_type = b.get("roofType") or ("hip-slate" if style in ("classic-brick", "garden", "music-hall", "yijiao") else "flat")

        wall_k, spandrel_k, trim_k, roof_k, bay_w = _style_materials(style)
        mats = {
            "plinth": plinth_m,
            "wall": idx(wall_k),
            "spandrel": idx(spandrel_k),
            "trim": idx(trim_k),
            "mullion": mullion_m,
            "glass": glass_m,
            "roof": idx(roof_k),
            "roof_flat": flat_deck_m,
        }

        # Plinth & main volume
        extrude_polygon_to_bm(bm, offset_poly_simple(poly_b, 0.18), 0.0, plinth_h, plinth_m)
        extrude_polygon_to_bm(bm, poly_b, plinth_h, wall_top, mats["wall"])

        n = len(poly_b)
        if detail_level != "lod2":
            for i in range(n):
                p0, p1 = poly_b[i], poly_b[(i + 1) % n]
                add_wall_bay_detail(
                    bm, p0, p1, plinth_h, levels, floor_h, bay_w,
                    mats, spandrel_mat="spandrel", ground_brick=(wall_k == "red_brick"),
                    detail_level=detail_level,
                )
                if style in ("dorm", "tower-ivory", "tower-brick") and levels >= 3:
                    _add_dorm_balconies(
                        bm, p0, p1, plinth_h, levels, floor_h, bay_w,
                        mats["trim"], mats["mullion"], mats["spandrel"],
                    )
        else:
            # lod2: ultra-lightweight silhouette + continuous window ribbon bands
            for i in range(n):
                p0, p1 = poly_b[i], poly_b[(i + 1) % n]
                dx, dy = p1[0] - p0[0], p1[1] - p0[1]
                elen = math.hypot(dx, dy)
                if elen < 3.5:
                    continue
                ang = math.atan2(dy, dx)
                ux, uy = dx / elen, dy / elen
                nx, ny = uy, -ux
                mx = 0.5 * (p0[0] + p1[0]) + nx * 0.04
                my = 0.5 * (p0[1] + p1[1]) + ny * 0.04
                for lv in range(levels):
                    z = plinth_h + (lv + 0.55) * floor_h
                    add_box_to_bm(bm, mx, my, z, elen * 0.86, 0.06, floor_h * 0.48, ang, glass_m)

        # Roof
        if roof_type in ("hip-slate", "hip-red"):
            build_hip_roof_from_poly_into_bm(
                bm, poly_b, wall_top, math.radians(24.0), 0.55,
                mats["roof"], mats["trim"], mats["mullion"], detail_level=detail_level,
            )
        else:
            build_flat_roof_into_bm(
                bm, poly_b, wall_top, mats["trim"], mats["roof_flat"], mats["trim"], detail_level=detail_level,
            )
            if style in ("tower-ivory", "tower-brick") and levels >= 10 and detail_level != "lod2":
                ang_t, cx_t, cy_t, w_t, d_t = compute_obb_frame(poly_b)
                if w_t > 14.0 and d_t > 8.0 and _point_in_poly(cx_t, cy_t, poly_b):
                    ca_t, sa_t = math.cos(ang_t), math.sin(ang_t)
                    for k in range(-2, 3):
                        lx = k * (w_t * 0.14)
                        bx = cx_t + lx * ca_t
                        by = cy_t + lx * sa_t
                        if _point_in_poly(bx, by, poly_b):
                            add_box_to_bm(bm, bx, by, wall_top + 1.1, 0.24, d_t * 0.55, 0.28, ang_t, mats["trim"])
                    for sy in (-d_t * 0.25, d_t * 0.25):
                        bx = cx_t - sy * sa_t
                        by = cy_t + sy * ca_t
                        if _point_in_poly(bx, by, poly_b):
                            add_box_to_bm(bm, bx, by, wall_top + 1.1, w_t * 0.60, 0.24, 0.28, ang_t, mats["trim"])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{zone_id}_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)

    obj = bpy.data.objects.new(f"{zone_id}_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    apply_box_uv_meters(obj, meters_per_tile=2.4)
    had_errors = obj.data.validate(verbose=False)
    obj.data.calc_loop_triangles()
    return obj, len(obj.data.loop_triangles), bool(had_errors)


def build_l3_city_chunk(
    zone_id: str,
    buildings: Sequence[dict],
    zone_center: Pt2,
    mat_map: dict[str, bpy.types.Material],
    detail_level: str = "lod0",
) -> tuple[bpy.types.Object, int, bool]:
    """Build surrounding L3 OSM city context buildings in Blender with varied tints & night-lit windows."""
    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    wall_choices = ["city_wall_cool", "city_wall_warm", "city_wall_brick", "cream_plaster", "sandstone_tower"]
    roof_choices = ["city_roof_dark", "city_roof_red"]
    podium_m = idx("dark_concrete")
    glass_m = idx("window_glass")

    bm = bmesh.new()
    for k, b in enumerate(buildings):
        poly_b = ensure_ccw(three_to_blender_poly(b["polygon"], zone_center))
        levels = max(2, int(b.get("levels", 4)))
        wall_h = float(b.get("height", levels * 3.0))
        floor_h = wall_h / levels
        plinth_h = 0.55
        wall_top = plinth_h + wall_h

        # Deterministic tint selection
        h_seed = abs(hash(b["id"])) if isinstance(b.get("id"), str) else k
        w_mat = idx(wall_choices[h_seed % len(wall_choices)])
        r_mat = idx(roof_choices[(h_seed >> 3) % len(roof_choices)])

        extrude_polygon_to_bm(bm, poly_b, 0.0, plinth_h, podium_m)
        extrude_polygon_to_bm(bm, poly_b, plinth_h, wall_top, w_mat)
        extrude_polygon_to_bm(bm, offset_poly_simple(poly_b, 0.08), wall_top, wall_top + 0.45, r_mat)

        n = len(poly_b)
        if detail_level == "lod0":
            # Crisp window ribbon bands so city blocks catch daylight & glow at night
            for i in range(n):
                p0, p1 = poly_b[i], poly_b[(i + 1) % n]
                dx, dy = p1[0] - p0[0], p1[1] - p0[1]
                elen = math.hypot(dx, dy)
                if elen < 3.2:
                    continue
                ang = math.atan2(dy, dx)
                ux, uy = dx / elen, dy / elen
                nx, ny = uy, -ux
                mx = 0.5 * (p0[0] + p1[0]) + nx * 0.05
                my = 0.5 * (p0[1] + p1[1]) + ny * 0.05
                for lv in range(levels):
                    z = plinth_h + (lv + 0.52) * floor_h
                    add_box_to_bm(bm, mx, my, z, elen * 0.84, 0.06, floor_h * 0.44, ang, glass_m)

            # Safe rooftop mechanical penthouse
            ang_o, cx_o, cy_o, w_o, d_o = compute_obb_frame(poly_b)
            if w_o > 9.0 and d_o > 7.0 and _point_in_poly(cx_o, cy_o, poly_b):
                add_box_to_bm(bm, cx_o, cy_o, wall_top + 0.45 + 0.85, min(3.8, w_o * 0.3), min(3.0, d_o * 0.3), 1.7, ang_o, r_mat)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{zone_id}_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)

    obj = bpy.data.objects.new(f"{zone_id}_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    apply_box_uv_meters(obj, meters_per_tile=2.8)
    had_errors = obj.data.validate(verbose=False)
    obj.data.calc_loop_triangles()
    return obj, len(obj.data.loop_triangles), bool(had_errors)
