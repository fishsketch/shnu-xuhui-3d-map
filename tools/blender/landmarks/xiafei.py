"""Dedicated L1 procedural builder for 霞棐剧院 / 艺苑楼 (xiafei-theater)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Sequence
import bpy
import bmesh

from ..lib.coords import Pt2, ensure_ccw
from ..lib.facade import add_box_to_bm, add_wall_bay_detail, extrude_polygon_to_bm, offset_poly_simple
from ..lib.roof import build_flat_roof_into_bm

ROOT = Path(__file__).resolve().parents[3]
SPEC_PATH = ROOT / "assets-src" / "landmarks" / "xiafei.spec.json"


def _add_sign_plane(bm: bmesh.types.BMesh, x: float, y: float, z: float, w: float, h: float, mat_idx: int) -> None:
    uv_lay = bm.loops.layers.uv.verify()
    hw, hh = w * 0.5, h * 0.5
    v0 = bm.verts.new((x - hw, y, z - hh))
    v1 = bm.verts.new((x + hw, y, z - hh))
    v2 = bm.verts.new((x + hw, y, z + hh))
    v3 = bm.verts.new((x - hw, y, z + hh))
    f = bm.faces.new([v0, v1, v2, v3])
    f.material_index = mat_idx
    for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_lay].uv = uv


def build_xiafei(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    eb = spec["eastBlock"]
    wc = spec["westColonnade"]
    plinth_h = 0.75
    east_h = eb["height"]       # 21.0
    fly_h = eb["flyTowerHeight"]# 25.8
    west_h = wc["height"]       # 12.2

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "wall": idx("xiafei_rust_clad"),
        "travertine": idx("travertine_stone"),
        "trim": idx("cream_plaster"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "roof_flat": idx("dark_concrete"),
        "sign": idx("sign_xiafei"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    # Exact local coords relative to center [215.34, 101.48] (+X East, +Y North):
    # East main block (exact stepped south footprint, no overhang over west-south recess):
    east_poly = ensure_ccw([
        (-11.73, -14.53), (13.58, -14.79), (13.51, -20.92),
        (45.43, -21.25), (45.97, 28.06), (-11.50, 28.68),
    ])
    # West travertine colonnaded wing:
    west_poly = ensure_ccw([(-47.73, -14.14), (-11.73, -14.53), (-11.73, 6.97), (-47.50, 7.35)])

    # 1. Plinth under combined footprint
    pts = ensure_ccw(poly_xy)
    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.20), 0.0, plinth_h, mats["plinth"])

    # 2. East Main Terracotta Theater & Arts Block
    extrude_polygon_to_bm(bm, east_poly, plinth_h, east_h, mats["wall"])
    fh_e = (east_h - plinth_h) / eb["levels"]
    for i in range(len(east_poly)):
        add_wall_bay_detail(
            bm,
            east_poly[i],
            east_poly[(i + 1) % len(east_poly)],
            plinth_h,
            eb["levels"],
            fh_e,
            4.2,
            mats,
            spandrel_mat="trim",
            ground_brick=False,
            detail_level=detail_level,
        )
    build_flat_roof_into_bm(bm, east_poly, east_h, mats["wall"], mats["roof_flat"], mats["travertine"], detail_level)

    # Theater fly-tower (central-north roof mass)
    add_box_to_bm(bm, 16.0, 10.0, east_h + (fly_h - east_h) * 0.5, 22.0, 18.0, fly_h - east_h, 0.0, mats["wall"])
    add_box_to_bm(bm, 16.0, 10.0, fly_h + 0.2, 22.6, 18.6, 0.4, 0.0, mats["trim"])

    # Signature East Cantilevered Frame Box (东侧悬挑框体, matching photo 73946)
    add_box_to_bm(bm, 46.8, 3.5, 13.5, 3.2, 24.0, 13.5, 0.0, mats["wall"])
    add_box_to_bm(bm, 48.2, 3.5, 13.5, 0.6, 20.0, 9.8, 0.0, mats["glass"])

    # South Entrance Portal & Double-Height Glass Lobby (flush on true south-east main theater wall at x=29.2, y=-21.1)
    add_box_to_bm(bm, 29.2, -23.5, 9.8, 22.0, 5.2, 2.2, 0.0, mats["wall"])
    add_box_to_bm(bm, 29.2, -22.2, 4.4, 18.5, 2.6, 7.6, 0.0, mats["glass"])
    if detail_level != "lod2":
        _add_sign_plane(bm, 29.2, -26.15, 9.8, 9.6, 1.7, mats["sign"])

    # 3. West Travertine Colonnaded Wing
    extrude_polygon_to_bm(bm, west_poly, plinth_h, west_h, mats["travertine"])
    # Recessed dark lobby behind front colonnade piers
    add_box_to_bm(bm, -29.6, -14.36, 4.5, 31.0, 0.12, 7.5, 0.0, mats["glass"])
    if detail_level != "lod2":
        for px in (-44.0, -37.0, -30.0, -23.0, -16.0):
            add_box_to_bm(bm, px, -14.52, 6.2, 1.1, 1.1, 11.2, 0.0, mats["travertine"])
    add_box_to_bm(bm, -29.6, -3.55, west_h + 0.28, 36.2, 21.8, 0.56, 0.0, mats["trim"])
    add_box_to_bm(bm, -29.6, -3.55, west_h + 0.04, 34.4, 20.0, 0.08, 0.0, mats["roof_flat"])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"xiafei-theater_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"xiafei-theater_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
