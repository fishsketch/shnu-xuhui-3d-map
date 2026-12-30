"""Dedicated L1 procedural builders for 教苑楼 complex (jiaoyuan + osm-863132645 + osm-863132647)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Sequence
import bpy
import bmesh

from ..lib.coords import Pt2, compute_obb_frame, ensure_ccw
from ..lib.facade import add_box_to_bm, add_wall_bay_detail, extrude_polygon_to_bm, offset_poly_simple
from ..lib.roof import build_flat_roof_into_bm

ROOT = Path(__file__).resolve().parents[3]
SPEC_PATH = ROOT / "assets-src" / "landmarks" / "jiaoyuan.spec.json"


def _add_pergola_trellis(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    length: float,
    width: float,
    angle: float,
    base_z: float,
    top_z: float,
    mat_idx: int,
    detail_level: str,
) -> None:
    """Signature white concrete cantilevered rooftop pergola trellis seen on 教苑楼 in 2.5D map."""
    import math
    ca, sa = math.cos(angle), math.sin(angle)

    def pt(u: float, v: float) -> tuple[float, float]:
        return (cx + u * ca - v * sa, cy + u * sa + v * ca)

    h_col = top_z - base_z - 0.35
    # Perimeter columns
    for u_frac in (-0.42, -0.14, 0.14, 0.42):
        for v_frac in (-0.42, 0.42):
            px, py = pt(u_frac * length, v_frac * width)
            add_box_to_bm(bm, px, py, base_z + h_col * 0.5, 0.45, 0.45, h_col, angle, mat_idx)

    # Outer cantilevered perimeter beams
    beam_l = length * 1.06
    beam_w = width * 1.08
    for v_side in (-beam_w * 0.46, beam_w * 0.46):
        bx, by = pt(0.0, v_side)
        add_box_to_bm(bm, bx, by, top_z - 0.18, beam_l, 0.48, 0.42, angle, mat_idx)
    for u_side in (-beam_l * 0.48, beam_l * 0.48):
        bx, by = pt(u_side, 0.0)
        add_box_to_bm(bm, bx, by, top_z - 0.18, 0.48, beam_w, 0.42, angle, mat_idx)

    # Open lattice cross-beams (key aerial signature!)
    n_ribs = 10 if detail_level == "lod0" else 6
    for i in range(n_ribs):
        u = ((i + 0.5) / n_ribs - 0.5) * (beam_l * 0.90)
        bx, by = pt(u, 0.0)
        add_box_to_bm(bm, bx, by, top_z - 0.16, 0.30, beam_w * 0.98, 0.36, angle, mat_idx)
    if detail_level != "lod2":
        for v in (-beam_w * 0.16, beam_w * 0.16):
            bx, by = pt(0.0, v)
            add_box_to_bm(bm, bx, by, top_z - 0.16, beam_l * 0.94, 0.28, 0.34, angle, mat_idx)


def _setup_mats(mat_map: dict[str, bpy.types.Material]):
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
        "sandstone": idx("sandstone_tower"),
        "trim": idx("cream_plaster"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "roof_flat": idx("dark_concrete"),
    }
    return mat_list, mats


def build_jiaoyuan_main(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    pts = ensure_ccw(poly_xy)
    plinth_h = 0.75
    pod_h = spec["podium"]["height"]    # 22.2
    tw_h = spec["tower"]["height"]      # 39.0
    tw_crown = spec["tower"]["crownHeight"] # 43.2

    mat_list, mats = _setup_mats(mat_map)
    bm = bmesh.new()

    # 1. Granite plinth & 6F creamy-ivory wing
    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.20), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, pod_h, mats["wall"])

    for i in range(len(pts)):
        add_wall_bay_detail(
            bm,
            pts[i],
            pts[(i + 1) % len(pts)],
            plinth_h,
            spec["podium"]["levels"],
            (pod_h - plinth_h) / spec["podium"]["levels"],
            3.9,
            mats,
            spandrel_mat="sandstone",
            ground_brick=False,
            detail_level=detail_level,
        )
    build_flat_roof_into_bm(bm, pts, pod_h, mats["trim"], mats["roof_flat"], mats["trim"], detail_level)

    # 2. North-West 12F High-Rise Tower (A座) rising on the exact rotated north wing of jiaoyuan
    import math
    tw_poly = ensure_ccw([(-33.50, 19.44), (9.12, 19.19), (9.18, 29.63), (-33.48, 29.88)])
    tw_ang = math.atan2(19.19 - 19.44, 9.12 - (-33.50))  # ~ -0.0059 rad
    extrude_polygon_to_bm(bm, tw_poly, pod_h, tw_h, mats["sandstone"])
    tw_levels = 5  # upper 5 floors above podium
    tw_fh = (tw_h - pod_h) / tw_levels
    for i in range(4):
        add_wall_bay_detail(
            bm,
            tw_poly[i],
            tw_poly[(i + 1) % 4],
            pod_h,
            tw_levels,
            tw_fh,
            3.8,
            mats,
            spandrel_mat="trim",
            ground_brick=False,
            detail_level=detail_level,
        )
    # Tower cornice & stepped elevator crown aligned to tw_ang
    tw_cx, tw_cy = -12.17, 24.54
    add_box_to_bm(bm, tw_cx, tw_cy, tw_h + 0.35, 43.2, 11.1, 0.70, tw_ang, mats["trim"])
    add_box_to_bm(bm, tw_cx, tw_cy, tw_h + 0.05, 41.8, 9.8, 0.10, tw_ang, mats["roof_flat"])
    add_box_to_bm(bm, tw_cx, tw_cy, tw_h + (tw_crown - tw_h) * 0.5, 16.5, 6.2, tw_crown - tw_h, tw_ang, mats["sandstone"])
    add_box_to_bm(bm, tw_cx, tw_cy, tw_crown + 0.22, 17.4, 7.0, 0.44, tw_ang, mats["trim"])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"jiaoyuan_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"jiaoyuan_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def build_jiaoyuan_annex(
    bid: str,
    poly_xy: Sequence[Pt2],
    levels: int,
    height: float,
    pergola_top: float,
    mat_map: dict[str, bpy.types.Material],
    detail_level: str = "lod0",
) -> bpy.types.Object:
    """Build 教苑楼 western annex with horizontal sandstone bands & signature cantilevered white roof pergola."""
    pts = ensure_ccw(poly_xy)
    plinth_h = 0.75
    mat_list, mats = _setup_mats(mat_map)
    bm = bmesh.new()

    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.18), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, height, mats["wall"])

    fh = (height - plinth_h) / max(1, levels)
    for i in range(len(pts)):
        add_wall_bay_detail(
            bm,
            pts[i],
            pts[(i + 1) % len(pts)],
            plinth_h,
            levels,
            fh,
            3.8,
            mats,
            spandrel_mat="sandstone",
            ground_brick=False,
            detail_level=detail_level,
        )
    build_flat_roof_into_bm(bm, pts, height, mats["trim"], mats["roof_flat"], mats["trim"], detail_level)

    # Cantilevered white pergola trellis covering the roof
    ang, cx, cy, w, d = compute_obb_frame(pts)
    _add_pergola_trellis(bm, cx, cy, w * 0.92, d * 0.92, ang, height + 0.05, pergola_top, mats["trim"], detail_level)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{bid}_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"{bid}_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
