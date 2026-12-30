"""Dedicated L1 procedural builder for 音乐厅 (concert-hall) from concert-hall.spec.json."""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Sequence
import bpy
import bmesh
from mathutils import Matrix

from ..lib.coords import Pt2, compute_obb_frame, ensure_ccw
from ..lib.facade import add_box_to_bm, add_wall_bay_detail, extrude_polygon_to_bm, offset_poly_simple
from ..lib.roof import add_pitched_bar_roof_into_bm

ROOT = Path(__file__).resolve().parents[3]
SPEC_PATH = ROOT / "assets-src" / "landmarks" / "concert-hall.spec.json"


def _add_sign_plane_west(bm: bmesh.types.BMesh, x: float, y: float, z: float, w: float, h: float, mat_idx: int) -> None:
    """Sign plane facing West (-X) on the concert hall canopy fascia."""
    uv_lay = bm.loops.layers.uv.verify()
    hw, hh = w * 0.5, h * 0.5
    v0 = bm.verts.new((x, y + hw, z - hh))
    v1 = bm.verts.new((x, y - hw, z - hh))
    v2 = bm.verts.new((x, y - hw, z + hh))
    v3 = bm.verts.new((x, y + hw, z + hh))
    f = bm.faces.new([v0, v1, v2, v3])
    f.material_index = mat_idx
    for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_lay].uv = uv


def build_concert_hall(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    ang, cx, cy, length, width = compute_obb_frame(poly_xy)
    plinth_h = 0.75
    eave_h = spec["eaveHeight"]      # 9.6
    ridge_h = spec["ridgeHeight"]    # 2.8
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
        "cream": idx("cream_plaster"),
        "brick": idx("red_brick"),
        "red": idx("red_gable"),
        "dark": idx("dark_concrete"),
        "slate": idx("slate_tile"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "sign": idx("sign_concert"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    # Build in local bar frame (u along length, v along width, -u = West entrance facing Yanhua Rd)
    # 1. Granite plinth + crisp white main auditorium shell
    add_box_to_bm(bm, 0.0, 0.0, plinth_h * 0.5, length + 0.4, width + 0.4, plinth_h, 0.0, mats["plinth"])
    add_box_to_bm(bm, 0.0, 0.0, plinth_h + (eave_h - plinth_h) * 0.5, length, width, eave_h - plinth_h, 0.0, mats["cream"])

    # 2. Side wall red-brick window piers & clerestory auditorium windows (matching photo 61847)
    n_bays = 7
    bw = (length - 4.0) / n_bays
    for side_v in (-1.0, 1.0):
        vy = side_v * hw
        for i in range(n_bays + 1):
            ux = -hl + 2.0 + i * bw
            add_box_to_bm(bm, ux, vy + side_v * 0.12, plinth_h + (eave_h - plinth_h) * 0.5, 0.72, 0.28, eave_h - plinth_h, 0.0, mats["cream"])
        for i in range(n_bays):
            ux = -hl + 2.0 + (i + 0.5) * bw
            # Red brick recessed bay backing + upper clerestory window
            add_box_to_bm(bm, ux, vy + side_v * 0.04, plinth_h + (eave_h - plinth_h) * 0.5, bw - 0.75, 0.12, eave_h - plinth_h - 0.4, 0.0, mats["brick"])
            add_box_to_bm(bm, ux, vy + side_v * 0.10, 6.2, bw - 1.2, 0.10, 3.2, 0.0, mats["glass"])

    # 3. Signature West Entrance (-u end): Dark Concrete Cantilevered Canopy + Crimson Columns + Red Steps
    cn = spec["canopy"]
    c_w = cn["width"]      # 14.5
    c_d = cn["depth"]      # 4.8
    c_z = cn["bottomZ"]    # 5.4
    c_h = cn["height"]     # 1.1
    west_u = -hl

    # 3 Crimson granite steps
    for s in range(3):
        sh = 0.16 * (3 - s)
        add_box_to_bm(bm, west_u - 1.0 - s * 0.35, 0.0, sh * 0.5, 2.2 + s * 0.6, c_w * 0.88 + s * 0.4, sh, 0.0, mats["red"])

    # Glazed wood doors + red-brick portal piers
    add_box_to_bm(bm, west_u - 0.05, 0.0, 2.7, 0.18, 9.8, 4.4, 0.0, mats["mullion"])
    for dy in (-3.0, 0.0, 3.0):
        add_box_to_bm(bm, west_u - 0.12, dy, 2.5, 0.10, 2.2, 3.4, 0.0, mats["glass"])
    for py in (-4.8, -1.6, 1.6, 4.8):
        add_box_to_bm(bm, west_u - 0.10, py, 2.8, 0.45, 0.55, 4.8, 0.0, mats["brick"])

    # Dark concrete cantilevered canopy + sign
    add_box_to_bm(bm, west_u - c_d * 0.5, 0.0, c_z + c_h * 0.5, c_d, c_w, c_h, 0.0, mats["dark"])
    if detail_level != "lod2":
        _add_sign_plane_west(bm, west_u - c_d - 0.05, 0.0, c_z + c_h * 0.5, 5.2, 0.92, mats["sign"])

    # Crimson-red cylindrical support columns + hanging red lanterns
    for cy_col in (-5.6, 5.6):
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.38, radius2=0.34, depth=c_z)
        bmesh.ops.transform(bm, matrix=Matrix.Translation((west_u - c_d + 0.9, cy_col, c_z * 0.5)), verts=res["verts"])
        vset = set(res["verts"])
        for f in bm.faces:
            if all(v in vset for v in f.verts):
                f.material_index = mats["red"]

    # 4. Dark-slate hipped roof
    add_pitched_bar_roof_into_bm(
        bm,
        cx=0.0,
        cy=0.0,
        length=length,
        width=width,
        angle=0.0,
        eave_z=eave_h,
        ridge_h=ridge_h,
        overhang=0.65,
        roof_mat_idx=mats["slate"],
        soffit_mat_idx=mats["cream"],
        fascia_mat_idx=mats["dark"],
        ridge_mat_idx=mats["dark"],
        hip_ends=(True, True),
        detail_level=detail_level,
    )

    # Transform to world centroid & exact angle
    xf = Matrix.Translation((cx, cy, 0.0)) @ Matrix.Rotation(ang, 4, "Z")
    bmesh.ops.transform(bm, matrix=xf, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"concert-hall_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"concert-hall_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def build_music_school(poly_xy: Sequence[Pt2], mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """Dedicated builder for L-shaped 音乐学院楼 (music-school) with two cleanly fitted hipped wing roofs."""
    pts = ensure_ccw(poly_xy)
    plinth_h = 0.75
    levels = 3
    wall_top = plinth_h + levels * 3.75  # 12.0m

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
        "spandrel": idx("red_brick"),
        "trim": idx("red_brick"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "slate": idx("slate_tile"),
        "cream": idx("cream_plaster"),
    }

    bm = bmesh.new()
    extrude_polygon_to_bm(bm, offset_poly_simple(pts, 0.18), 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["wall"])

    fh = (wall_top - plinth_h) / levels
    for i in range(len(pts)):
        add_wall_bay_detail(
            bm, pts[i], pts[(i + 1) % len(pts)], plinth_h, levels, fh, 3.6,
            mats, spandrel_mat="spandrel", ground_brick=False, detail_level=detail_level,
        )

    # Two cleanly fitted L-wing hipped roofs (never clips into adjacent 教苑楼 tower)
    wing_ang = math.radians(1.81)
    add_pitched_bar_roof_into_bm(
        bm, cx=-11.6, cy=17.1, length=62.2, width=10.6, angle=wing_ang,
        eave_z=wall_top, ridge_h=2.6, overhang=0.55,
        roof_mat_idx=mats["slate"], soffit_mat_idx=mats["cream"],
        fascia_mat_idx=mats["mullion"], ridge_mat_idx=mats["mullion"],
        hip_ends=(True, True), detail_level=detail_level,
    )
    add_pitched_bar_roof_into_bm(
        bm, cx=4.6, cy=-2.2, length=29.8, width=12.8, angle=wing_ang + math.pi * 0.5,
        eave_z=wall_top, ridge_h=2.8, overhang=0.55,
        roof_mat_idx=mats["slate"], soffit_mat_idx=mats["cream"],
        fascia_mat_idx=mats["mullion"], ridge_mat_idx=mats["mullion"],
        hip_ends=(True, True), detail_level=detail_level,
    )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"music-school_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"music-school_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
