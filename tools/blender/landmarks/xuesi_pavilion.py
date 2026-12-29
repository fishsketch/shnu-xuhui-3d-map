"""Dedicated L1 procedural builder for 学思湖湖心亭 (xuesi-pavilion, hexagonal Chinese pavilion)."""
from __future__ import annotations

import json
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Matrix

from ..lib.facade import add_box_to_bm, extrude_polygon_to_bm

ROOT = Path(__file__).resolve().parents[3]
SPEC_PATH = ROOT / "assets-src" / "landmarks" / "xuesi-pavilion.spec.json"


def build_xuesi_pavilion(mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    r_base = spec["radius"]           # 2.15
    col_h = spec["columnHeight"]      # 2.45
    r_eave = spec["eaveRadius"]       # 3.15
    apex_z = spec["apexHeight"]       # 4.35
    finial_z = spec["finialTop"]      # 4.85

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "red": idx("red_gable"),
        "wood": idx("dark_wood"),
        "slate": idx("slate_tile"),
        "cream": idx("cream_plaster"),
    }

    bm = bmesh.new()

    # 1. Hexagonal granite plinth
    hex_base = [(r_base * math.cos(i * math.pi / 3.0), r_base * math.sin(i * math.pi / 3.0)) for i in range(6)]
    extrude_polygon_to_bm(bm, hex_base, 0.0, 0.18, mats["plinth"])

    # 2. 6 Crimson round columns + stone bases + perimeter tie-beams + benches
    r_col = r_base - 0.25
    col_pts = [(r_col * math.cos(i * math.pi / 3.0), r_col * math.sin(i * math.pi / 3.0)) for i in range(6)]
    for cx, cy in col_pts:
        add_box_to_bm(bm, cx, cy, 0.25, 0.30, 0.30, 0.14, 0.0, mats["plinth"])
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.11, radius2=0.10, depth=col_h)
        bmesh.ops.transform(bm, matrix=Matrix.Translation((cx, cy, 0.18 + col_h * 0.5)), verts=res["verts"])
        vset = set(res["verts"])
        for f in bm.faces:
            if all(v in vset for v in f.verts):
                f.material_index = mats["red"]

    # Perimeter tie-beams & timber benches (leave edges 0 and 3 open as walkways)
    for i in range(6):
        a = col_pts[i]
        b = col_pts[(i + 1) % 6]
        mx, my = 0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])
        ang = math.atan2(b[1] - a[1], b[0] - a[0])
        seg_l = math.hypot(b[0] - a[0], b[1] - a[1])
        add_box_to_bm(bm, mx, my, 0.18 + col_h - 0.12, seg_l, 0.14, 0.22, ang, mats["red"])
        if detail_level != "lod2" and i not in (0, 3):
            add_box_to_bm(bm, mx, my, 0.54, seg_l - 0.22, 0.36, 0.09, ang, mats["wood"])
            add_box_to_bm(bm, mx, my, 0.35, 0.12, 0.12, 0.34, ang, mats["wood"])

    # 3. Multi-tier curved hexagonal slate roof (2-ring sweeping upturned eaves)
    eave_z = 0.18 + col_h
    mid_r = r_eave * 0.54
    mid_z = eave_z + (apex_z - eave_z) * 0.42
    outer_pts = [(r_eave * math.cos(i * math.pi / 3.0), r_eave * math.sin(i * math.pi / 3.0)) for i in range(6)]
    mid_pts = [(mid_r * math.cos(i * math.pi / 3.0), mid_r * math.sin(i * math.pi / 3.0)) for i in range(6)]

    v_out_top = [bm.verts.new((x, y, eave_z + 0.16)) for x, y in outer_pts]
    v_out_bot = [bm.verts.new((x, y, eave_z + 0.02)) for x, y in outer_pts]
    v_mid = [bm.verts.new((x, y, mid_z)) for x, y in mid_pts]
    v_apex = bm.verts.new((0.0, 0.0, apex_z))
    v_center_bot = bm.verts.new((0.0, 0.0, eave_z + 0.10))

    for i in range(6):
        j = (i + 1) % 6
        # Lower flared slope
        f1 = bm.faces.new([v_out_top[i], v_out_top[j], v_mid[j], v_mid[i]])
        f1.material_index = mats["slate"]
        # Upper steep slope
        f2 = bm.faces.new([v_mid[i], v_mid[j], v_apex])
        f2.material_index = mats["slate"]
        # Eave fascia & soffit
        f_fas = bm.faces.new([v_out_bot[i], v_out_bot[j], v_out_top[j], v_out_top[i]])
        f_fas.material_index = mats["red"]
        f_sof = bm.faces.new([v_out_bot[j], v_out_bot[i], v_center_bot])
        f_sof.material_index = mats["cream"]

    # 6 Upturned hip ridges + ornamental lotus finial (宝顶)
    if detail_level != "lod2":
        for i in range(6):
            ox, oy = outer_pts[i]
            mx, my = mid_pts[i]
            ang = math.atan2(oy, ox)
            add_box_to_bm(bm, 0.5 * (ox + mx), 0.5 * (oy + my), 0.5 * (eave_z + 0.22 + mid_z), math.hypot(ox - mx, oy - my), 0.12, 0.14, ang, mats["wood"])
            add_box_to_bm(bm, ox * 1.01, oy * 1.01, eave_z + 0.26, 0.18, 0.14, 0.18, ang, mats["wood"])

    res_fin = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.22, radius2=0.04, depth=finial_z - apex_z)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((0.0, 0.0, 0.5 * (apex_z + finial_z))), verts=res_fin["verts"])
    vset_f = set(res_fin["verts"])
    for f in bm.faces:
        if all(v in vset_f for v in f.verts):
            f.material_index = mats["red"]

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"xuesi-pavilion_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"xuesi-pavilion_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
