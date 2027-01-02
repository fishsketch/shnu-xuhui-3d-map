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


def _pt_seg_dist(px: float, pz: float, a: Pt2, b: Pt2) -> float:
    dx, dz = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dz * dz
    if l2 < 1e-8:
        return math.hypot(px - a[0], pz - a[1])
    t = max(0.0, min(1.0, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2))
    return math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t))


def _pick_road_facing_edge_idx(
    poly_world: Sequence[Pt2],
    poly_b: Sequence[Pt2],
    road_segments: Sequence[tuple[Pt2, Pt2]] | None,
) -> int | None:
    """Select the exterior edge (>= 7.5 m) closest to a real campus road for ground-floor L2 entrances."""
    if not road_segments or len(poly_world) != len(poly_b):
        return None
    pts_w = poly_world
    n = len(poly_b)
    best_idx = None
    best_d = 1e9
    for i in range(n):
        p0, p1 = poly_b[i], poly_b[(i + 1) % n]
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        elen = math.hypot(dx, dy)
        if elen < 7.5:
            continue
        nx, ny = dy / elen, -dx / elen
        # Convert outward midpoint (3.5 m out in Blender XY) back to Three.js XZ via center shift
        # Three.js (x, z) -> Blender (x - cx, -(z - cz)) => delta_world = (nx, -ny)
        w0, w1 = pts_w[i], pts_w[(i + 1) % n]
        # Note: ensure_ccw may reverse poly_b relative to poly_world; compute directly from poly_b center offset
        mx_b, my_b = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
        # Use average offset between poly_world and poly_b
        cx_w = sum(p[0] for p in pts_w) / len(pts_w)
        cz_w = sum(p[1] for p in pts_w) / len(pts_w)
        cx_b = sum(p[0] for p in poly_b) / len(poly_b)
        cz_b = sum(p[1] for p in poly_b) / len(poly_b)
        sx = (mx_b - cx_b) + cx_w + nx * 3.5
        sz = -(my_b - cz_b) + cz_w - ny * 3.5
        d_min = min(_pt_seg_dist(sx, sz, ra, rb) for ra, rb in road_segments)
        if d_min < 2.0:
            # Too close to asphalt road edge; check slightly closer point
            sx2 = (mx_b - cx_b) + cx_w + nx * 2.2
            sz2 = -(my_b - cz_b) + cz_w - ny * 2.2
            if min(_pt_seg_dist(sx2, sz2, ra, rb) for ra, rb in road_segments) < 1.5:
                continue
        if d_min < best_d and d_min < 35.0:
            best_d = d_min
            best_idx = i
    return best_idx


def _add_l2_entrance(
    bm: bmesh.types.BMesh,
    p0: Pt2,
    p1: Pt2,
    style: str,
    mats: dict[str, int],
    canopy_mat: int,
    detail_level: str,
) -> None:
    """Add compact road-facing L2 ground entrance steps, glazed door bay, and projecting canopy."""
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    elen = math.hypot(dx, dy)
    if elen < 7.5:
        return
    ang = math.atan2(dy, dx)
    nx, ny = dy / elen, -dx / elen
    mx, my = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
    cw = min(7.2, max(4.2, elen * 0.30))
    depth = 1.55
    plinth_h = 0.75
    door_h = 2.85
    # Stepped granite entry
    if detail_level == "lod0":
        add_box_to_bm(bm, mx + nx * 0.55, my + ny * 0.55, 0.28, cw + 0.5, 1.1, 0.56, ang, mats["plinth"])
    # Recessed glazed lobby doorway
    add_box_to_bm(bm, mx + nx * 0.14, my + ny * 0.14, plinth_h + door_h * 0.5, cw * 0.76, 0.26, door_h, ang, mats["mullion"])
    add_box_to_bm(bm, mx + nx * 0.22, my + ny * 0.22, plinth_h + door_h * 0.5, cw * 0.66, 0.14, door_h - 0.22, ang, mats["glass"])
    # Projecting canopy + corner support posts
    canopy_z = plinth_h + door_h + 0.22
    add_box_to_bm(bm, mx + nx * (depth * 0.5), my + ny * (depth * 0.5), canopy_z, cw, depth, 0.36, ang, canopy_mat)
    if detail_level == "lod0" and style in ("dorm", "tower-ivory", "tower-brick"):
        ux, uy = dx / elen, dy / elen
        for sx in (-cw * 0.44, cw * 0.44):
            add_box_to_bm(bm, mx + ux * sx + nx * (depth - 0.20), my + uy * sx + ny * (depth - 0.20), plinth_h + door_h * 0.5, 0.20, 0.20, door_h, ang, mats["mullion"])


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
    road_segments: Sequence[tuple[Pt2, Pt2]] | None = None,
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
    terra_m = idx("wenyuan_terracotta")
    red_roof_m = idx("red_gable")
    solar_m = idx("solar_panel")

    for b in buildings:
        bid = b.get("id", "")
        poly_b = ensure_ccw(three_to_blender_poly(b["polygon"], zone_center))
        style = b.get("style", "classic-brick")
        levels = max(1, int(b.get("levels", 3)))
        wall_h = float(b.get("height", levels * 3.6))
        floor_h = wall_h / levels
        plinth_h = 0.75
        wall_top = plinth_h + wall_h
        is_east_dorm = bid.startswith("east-dorm-") or bid == "osm-863132660"
        roof_type = "hip-red" if is_east_dorm else (b.get("roofType") or ("hip-slate" if style in ("classic-brick", "garden", "music-hall", "yijiao") else "flat"))

        wall_k, spandrel_k, trim_k, roof_k, bay_w = _style_materials(style)
        if roof_type == "hip-red":
            roof_k = "red_gable"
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
            if levels >= 2 and style != "utility":
                ent_idx = _pick_road_facing_edge_idx(b["polygon"], poly_b, road_segments)
                if ent_idx is not None:
                    canopy_m = terra_m if style in ("dorm", "tower-ivory", "tower-brick") else mats["trim"]
                    _add_l2_entrance(bm, poly_b[ent_idx], poly_b[(ent_idx + 1) % n], style, mats, canopy_m, detail_level)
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
                red_roof_m if roof_type == "hip-red" else mats["roof"], mats["trim"], mats["mullion"], detail_level=detail_level,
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
            # Satellite-verified rooftop solar water-heater collector arrays on West dorms & canteens
            if detail_level == "lod0" and float(b.get("center", [0, 0])[0]) < 95.0 and style in ("dorm", "tower-ivory", "tower-brick", "canteen"):
                ang_s, cx_s, cy_s, w_s, d_s = compute_obb_frame(poly_b)
                if w_s > 12.0 and d_s > 6.5 and _point_in_poly(cx_s, cy_s, poly_b):
                    ca_s, sa_s = math.cos(ang_s), math.sin(ang_s)
                    for k in (-0.28, -0.10, 0.10, 0.28):
                        lx = k * w_s
                        sx = cx_s + lx * ca_s
                        sy = cy_s + lx * sa_s
                        if _point_in_poly(sx, sy, poly_b):
                            add_box_to_bm(bm, sx, sy, wall_top + 0.38, 2.2, 1.4, 0.36, ang_s, solar_m)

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
