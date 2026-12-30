"""Dedicated L1 procedural builder for 西部5号楼 · 对外汉语学院小红楼 (no5)."""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh
from mathutils import Matrix

from ..lib.coords import Pt2, compute_obb_frame
from ..lib.facade import add_box_to_bm, add_wall_bay_detail
from ..lib.roof import add_pitched_bar_roof_into_bm


def _add_east_sign(bm: bmesh.types.BMesh, x: float, y: float, z: float, w: float, h: float, mat_idx: int) -> None:
    """Signboard facing +X (East street-facing end of 小红楼)."""
    uv_lay = bm.loops.layers.uv.verify()
    hw, hh = w * 0.5, h * 0.5
    v0 = bm.verts.new((x, y - hw, z - hh))
    v1 = bm.verts.new((x, y + hw, z - hh))
    v2 = bm.verts.new((x, y + hw, z + hh))
    v3 = bm.verts.new((x, y - hw, z + hh))
    f = bm.faces.new([v0, v1, v2, v3])
    f.material_index = mat_idx
    for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_lay].uv = uv


def build_no5(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """3F historic red-brick 小红楼 with Chinese-red gable pediments & twin pale pilasters (photo 63543)."""
    ang, cx, cy, length, width = compute_obb_frame(poly_xy)
    plinth_h = 0.75
    levels = 3
    wall_top = 12.6
    fh = (wall_top - plinth_h) / levels
    hl, hw = length * 0.5, width * 0.5

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "wall": idx("red_brick"),
        "ochre": idx("ochre_stucco"),
        "trim": idx("cream_plaster"),
        "gable_red": idx("red_gable"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "slate": idx("slate_tile"),
        "sign": idx("sign_no5"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    add_box_to_bm(bm, 0.0, 0.0, plinth_h * 0.5, length + 0.36, width + 0.36, plinth_h, 0.0, mats["plinth"])
    add_box_to_bm(bm, 0.0, 0.0, plinth_h + (wall_top - plinth_h) * 0.5, length, width, wall_top - plinth_h, 0.0, mats["wall"])

    # Side long walls (north/south)
    add_wall_bay_detail(bm, (-hl, -hw), (hl, -hw), plinth_h, levels, fh, 3.6, mats, spandrel_mat="ochre", detail_level=detail_level)
    add_wall_bay_detail(bm, (hl, hw), (-hl, hw), plinth_h, levels, fh, 3.6, mats, spandrel_mat="ochre", detail_level=detail_level)

    # Signature symmetric gable ends (-X and +X): twin pale pilasters + bright ochre central spandrel
    for end_s in (-1.0, 1.0):
        ex = end_s * hl
        for py in (-2.9, 2.9):
            add_box_to_bm(bm, ex + end_s * 0.14, py, plinth_h + (wall_top - plinth_h) * 0.5, 0.36, 0.72, wall_top - plinth_h, 0.0, mats["trim"])
        # Warm yellow spandrel band between 2F & 3F
        add_box_to_bm(bm, ex + end_s * 0.08, 0.0, plinth_h + fh * 1.35, 0.18, 5.1, 1.15, 0.0, mats["ochre"])
        for lv in (1, 2):
            cz = plinth_h + lv * fh + fh * 0.52
            for wy in (-1.55, 0.0, 1.55):
                add_box_to_bm(bm, ex + end_s * 0.08, wy, cz, 0.14, 1.15, fh * 0.58, 0.0, mats["mullion"])
                add_box_to_bm(bm, ex + end_s * 0.11, wy, cz, 0.08, 0.98, fh * 0.50, 0.0, mats["glass"])
        # Cornice band
        add_box_to_bm(bm, ex + end_s * 0.18, 0.0, wall_top - 0.18, 0.42, width + 0.4, 0.36, 0.0, mats["trim"])

    # East-end entrance (+X): cantilevered grey canopy + dark wood double doors + ICCS gold sign
    add_box_to_bm(bm, hl + 0.10, 0.0, 2.35, 0.24, 4.4, 3.2, 0.0, mats["mullion"])
    add_box_to_bm(bm, hl + 0.16, 0.0, 2.25, 0.14, 3.6, 2.8, 0.0, mats["glass"])
    add_box_to_bm(bm, hl + 0.95, 0.0, 4.15, 1.9, 5.6, 0.38, 0.0, mats["trim"])
    if detail_level != "lod2":
        _add_east_sign(bm, hl + 0.25, 0.0, 5.15, 4.8, 0.88, mats["sign"])

    # Overhanging dark-slate gabled roof with Chinese-red triangular gable pediments
    add_pitched_bar_roof_into_bm(
        bm, cx=0.0, cy=0.0, length=length, width=width, angle=0.0,
        eave_z=wall_top, ridge_h=3.35, overhang=0.78,
        roof_mat_idx=mats["slate"], soffit_mat_idx=mats["trim"],
        fascia_mat_idx=mats["mullion"], ridge_mat_idx=mats["mullion"],
        gable_mat_idx=mats["gable_red"], hip_ends=(False, False), detail_level=detail_level,
    )
    if detail_level != "lod2":
        for end_s in (-1.0, 1.0):
            add_box_to_bm(bm, end_s * (hl + 0.55), 0.0, wall_top + 3.72, 0.32, 0.32, 0.55, 0.0, mats["trim"])

    xf = Matrix.Translation((cx, cy, 0.0)) @ Matrix.Rotation(ang, 4, "Z")
    bmesh.ops.transform(bm, matrix=xf, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"no5_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"no5_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
