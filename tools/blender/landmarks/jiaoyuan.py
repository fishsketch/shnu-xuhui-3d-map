"""Dedicated L1 procedural builders for 教苑楼 complex (jiaoyuan + osm-863132645 + osm-863132647)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Sequence
import bpy
import bmesh

from ..lib.coords import Pt2, compute_obb_frame, ensure_ccw
from .porticos import build_portico
from ..lib.facade import Facade, add_box_to_bm, extrude_polygon_to_bm, offset_poly_simple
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
        "frost": idx("frosted_glass"),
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

    if len(pts) != 12:
        raise ValueError("Recheck A-block, connector and south wing after footprint change")
    mats["sign"] = len(mat_list)
    mat_list.append(mat_map["sign_jiaoyuan"])
    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.18), 0.0, plinth_h, mats["plinth"])
    # Split along the two interior seams. The long glazing on A continues past the
    # gallery roof without a horizontal break or a second parapet at podium height.
    tower = [pts[i] for i in (9, 6, 7, 8)]
    podium = [pts[i] for i in (0, 1, 2, 3, 4, 5, 10, 11)]
    extrude_polygon_to_bm(bm, podium, plinth_h, pod_h, mats["wall"])
    extrude_polygon_to_bm(bm, tower, plinth_h, tw_h, mats["sandstone"])
    for poly, top in ((podium, pod_h), (tower, tw_h)):
        build_flat_roof_into_bm(bm, poly, top, mats["trim"], mats["roof_flat"], mats["trim"], "lod2")

    fine = detail_level == "lod0"
    # Photo 61850: west stair, projecting continuous sill bands and fully glazed end bays.
    floors = spec["tower"]["levels"]
    fh = (tw_h-plinth_h)/floors
    faces = [Facade(bm, a, tower[(i+1)%4], mats, detail_level) for i,a in enumerate(tower)]
    for i, wall in enumerate(faces):
        w = wall.length
        wall.box("trim", 0, 0.25, tw_h+0.48, w+1.26, 0.85, 0.38)
        for level in range(floors):
            base = plinth_h+level*fh
            z = base+fh*0.52
            if i == 3:
                if level < floors-1:
                    for u in (-1.95, 1.95):
                        wall.window(u, z, 0.92, 1.72, frame="trim", lights=1, sill=False)
                if level % 3 == 1:
                    wall.box("trim", 0, 0.08, base, w, 0.22, 0.16)
                continue
            if i == 1:
                wall.ribbon(0, z, w-0.48, 2.1, pitch=1.3, frame="mullion")
                wall.box("trim", 0, 0.37, base+0.28, w+1.52, 0.88, 0.26)
                continue
            sign = 1 if i == 0 else -1
            if level < floors-1:
                wall.window(sign*(3.35-w/2), z, 1.85, 0.95, lights=2, transom=False, sill=False)
            wall.ribbon(sign*3.41, z, w-7.38, 2.1, pitch=1.27, frame="mullion")
            wall.box("trim", sign*3.21, 0.365, base+0.28, w-5.48, 0.88, 0.26)
            if detail_level != "lod2":
                wall.box("wall", sign*3.21, 0.18, base+fh-0.18, w-6.34, 0.44, 0.23)
                for u in (-12.9, -6.44, 0, 6.44, 12.9):
                    wall.box("sandstone", sign*3.41+u, 0.18, z, 0.18, 0.36, 2.46)
            if fine and 1 <= level < floors-1:
                # The small condenser units sit on the sill, outside the narrow opening lights.
                for u in (-11.95, 7.33):
                    x = sign*(3.41+u)
                    wall.box("wall", x, 0.43, base+0.75, 0.89, 0.36, 0.65)
                    wall.panel("roof_flat", x-0.07, 0.625, base+0.75, 0.54, 0.45)
                    for k in range(-2, 3):
                        wall.panel("trim", x-0.07, 0.635, base+0.75+0.078*k, 0.54, 0.028)

    front = faces[0]
    core = 3.18-front.length/2
    front.box("wall", core, -5.2, tw_h+0.32, 6.42, 10.75, 7.65)
    front.box("trim", core, -5.2, tw_crown, 7.95, 12.24, 0.38)
    front.box("trim", core, -5.2, tw_h-3.49, 6.85, 11.14, 0.33)
    front.box("wall", 1.2, -5.2, tw_h+1.08, 10.5, 5.6, 2.16)
    front.box("trim", 1.2, -5.2, tw_h+2.16, 11.0, 6.1, 0.24)
    if detail_level != "lod2":
        front.ribbon(1.2, tw_h+1.39, 8.4, 0.82, pitch=1.05, frame="mullion", v=-2.4)

    # 64287: deep courtyard bays, a glazed centre and shaded open galleries.
    levels = spec["podium"]["levels"]
    fh = (pod_h-plinth_h)/levels
    for i in (0, 1, 2, 3, 4, 10, 11):
        wall = Facade(bm, pts[i], pts[(i+1)%len(pts)], mats, detail_level)
        w = wall.length
        gallery = i == 10
        wall.box("trim", 0, 0.32, pod_h+0.31, w+1.15, 0.96, 0.36)
        bays = 8 if gallery else max(2,round(w/4.6))
        bay = (w-0.6)/bays
        for j in range(bays+1):
            u = (j-bays/2)*bay
            wall.box("wall", u, 0.39 if gallery else 0.11, pod_h/2, 0.57 if gallery else 0.39,
                     0.84 if gallery else 0.31, pod_h)
        for level in range(levels):
            base = plinth_h+level*fh
            for j in range(bays):
                u = (j-(bays-1)/2)*bay
                if gallery and abs(u)<7 and level < 2:
                    continue
                if gallery and abs(u)>10:
                    wall.panel("roof_flat", u, 0.09, base+1.75, bay-0.48, fh-0.12)
                    wall.box("sandstone", u, 0.41, base+0.42, bay-0.5, 0.65, 0.89)
                    if detail_level != "lod2":
                        wall.box("mullion", u, 0.68, base+1.16, bay-0.5, 0.07, 0.07)
                        for p in (-1,0,1):
                            wall.panel("mullion", u+p, 0.68, base+1, 0.06, 0.38)
                elif gallery or i in (3, 4, 11):
                    wall.ribbon(u, base+1.95, bay-0.35, 2.38, pitch=1.18, frame="mullion")
                    wall.box("sandstone", u, 0.16, base+0.12, bay-0.32, 0.36, 1.1)
                else:
                    wall.window(u, base+1.82, bay-1.09, 1.81, lights=3)
                    if detail_level != "lod2":
                        wall.box("sandstone", u, 0.063, base+0.11, bay-0.3, 0.14, 0.37)
        if gallery:
            build_portico(wall, "jiaoyuan")
            wall.box("sandstone", 0, 0.62, 7.16, 13.7, 0.54, 2.26)
            if detail_level != "lod2":
                wall.sign(0, 0.934, 7.42, 7.8, 1.59)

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
        wall = Facade(bm, pts[i], pts[(i+1)%len(pts)], mats, detail_level)
        w = wall.length
        bays = max(2, round(w/4.51))
        pitch = (w-1.35)/bays
        wall.box("trim", 0, 0.31, height+0.44, w+1.34, 0.91, 0.32)
        for lv in range(levels):
            z = plinth_h+lv*fh
            wall.box("sandstone", 0, 0.04, z+0.16, w+0.09, 0.11, 0.35)
            for j in range(bays):
                u = (j-(bays-1)/2)*pitch
                if lv == levels-1:
                    wall.ribbon(u, z+1.83, pitch-0.66, 1.95, frame="mullion", pitch=1.12)
                else:
                    for side in (-1, 1):
                        wall.window(u+side*0.72, z+1.85, 1.08, 1.85, lights=1, frame="trim")
        if w>20:
            u = (bays//2-bays/2)*pitch
            wall.box("sandstone", u, 0.2, height/2, 1.12, 0.48, height)
            for side in (-1, 1):
                wall.box("trim", u+side*0.52, 0.37, height/2, 0.16, 0.24, height)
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
