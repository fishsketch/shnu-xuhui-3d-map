"""Dedicated L1 procedural builder for 文苑楼 (wenyuan) from wenyuan.spec.json."""
from __future__ import annotations

import json
import math
from pathlib import Path
import bpy
import bmesh

from ..lib.facade import add_box_to_bm

ROOT = Path(__file__).resolve().parents[3]
SPEC_PATH = ROOT / "assets-src" / "landmarks" / "wenyuan.spec.json"


def _add_sign_plane(
    bm: bmesh.types.BMesh,
    x: float,
    y: float,
    z: float,
    w: float,
    h: float,
    mat_idx: int,
) -> None:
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


def _add_arch_opening(
    bm: bmesh.types.BMesh,
    cx: float,
    front_y: float,
    z_base: float,
    r: float,
    spring_h: float,
    wall_mat: int,
    trim_mat: int,
    glass_mat: int,
    mullion_mat: int,
    detail_level: str,
) -> None:
    """Build a framed semicircular arch surround + recessed glazed portal."""
    # Recessed dark-wood & glass door panel behind arch
    add_box_to_bm(bm, cx, front_y + 0.55, z_base + (spring_h + r) * 0.5, r * 2.0, 0.14, spring_h + r, 0.0, mullion_mat)
    add_box_to_bm(bm, cx, front_y + 0.50, z_base + (spring_h + r) * 0.48, r * 1.84, 0.08, spring_h + r * 0.85, 0.0, glass_mat)
    if detail_level == "lod0":
        for mx in (-r * 0.45, 0.0, r * 0.45):
            add_box_to_bm(bm, cx + mx, front_y + 0.45, z_base + (spring_h + r) * 0.48, 0.07, 0.08, spring_h + r * 0.85, 0.0, mullion_mat)

    # Side jamb pilasters in cream travertine/plaster
    for side in (-1.0, 1.0):
        add_box_to_bm(bm, cx + side * (r + 0.22), front_y + 0.18, z_base + spring_h * 0.5, 0.44, 0.60, spring_h, 0.0, trim_mat)

    # Semicircular archivolt ring
    segs = 14 if detail_level == "lod0" else 8
    r_in = r
    r_out = r + 0.44
    for i in range(segs):
        a0 = math.pi * (i / segs)
        a1 = math.pi * ((i + 1) / segs)
        am = 0.5 * (a0 + a1)
        seg_w = (r_in + r_out) * 0.5 * (math.pi / segs) + 0.06
        ax = cx + math.cos(am) * (r_in + r_out) * 0.5
        az = z_base + spring_h + math.sin(am) * (r_in + r_out) * 0.5
        add_box_to_bm(bm, ax, front_y + 0.16, az, seg_w, 0.56, r_out - r_in, am - math.pi * 0.5, trim_mat)

    # Terracotta spandrel fill above arch corners
    add_box_to_bm(bm, cx, front_y + 0.24, z_base + spring_h + r + 0.55, (r + 0.6) * 2.0, 0.44, 0.70, 0.0, wall_mat)


def build_wenyuan(mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    tw = spec["tower"]
    pd = spec["podium"]

    w_ew = tw["widthEW"]       # 45.22
    d_ns = tw["depthNS"]       # 21.47
    plinth_h = tw["plinthH"]   # 0.75
    levels = tw["levels"]      # 14
    h_ctr = tw["centerHeight"] # 46.2
    h_wing = tw["wingHeight"]  # 42.9
    ctr_w = tw["centerWidth"]  # 28.0
    st_w = tw["stairwellWidth"]# 5.8
    half_w = w_ew * 0.5        # 22.61
    half_d = d_ns * 0.5        # 10.735

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "terra": idx("wenyuan_terracotta"),
        "cream": idx("cream_plaster"),
        "dark": idx("dark_concrete"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "sign": idx("sign_wenyuan"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    # 1. Granite plinth
    add_box_to_bm(bm, 0.0, 0.0, plinth_h * 0.5, w_ew + 0.5, d_ns + 0.5, plinth_h, 0.0, mats["plinth"])

    # 2. Stepped 14F Main Tower (center 28m up to h_ctr=46.2, outer wings up to h_wing=42.9)
    wing_w = (w_ew - ctr_w) * 0.5  # 8.61m each side
    add_box_to_bm(bm, 0.0, 0.0, plinth_h + (h_ctr - plinth_h) * 0.5, ctr_w, d_ns, h_ctr - plinth_h, 0.0, mats["terra"])
    for side in (-1.0, 1.0):
        wx = side * (ctr_w * 0.5 + wing_w * 0.5)
        add_box_to_bm(bm, wx, 0.0, plinth_h + (h_wing - plinth_h) * 0.5, wing_w, d_ns, h_wing - plinth_h, 0.0, mats["terra"])
        # Wing white parapet cornice + dark roof deck
        add_box_to_bm(bm, wx, 0.0, h_wing + 0.24, wing_w + 0.45, d_ns + 0.45, 0.48, 0.0, mats["cream"])
        add_box_to_bm(bm, wx, 0.0, h_wing + 0.04, wing_w - 0.5, d_ns - 0.5, 0.08, 0.0, mats["dark"])

    # Center tower white cornice + stepped crown + signature split curved arch crest
    add_box_to_bm(bm, 0.0, 0.0, h_ctr + 0.26, ctr_w + 0.55, d_ns + 0.55, 0.52, 0.0, mats["cream"])
    add_box_to_bm(bm, 0.0, 0.0, h_ctr + 0.05, ctr_w - 0.6, d_ns - 0.6, 0.08, 0.0, mats["dark"])

    # Stepped center crown (46.2..49.8m) + twin curved white arch wings at top
    for side in (-1.0, 1.0):
        add_box_to_bm(bm, side * 6.8, 0.0, h_ctr + 1.85, 8.6, 12.2, 3.6, 0.0, mats["terra"])
        add_box_to_bm(bm, side * 6.8, 0.0, h_ctr + 3.80, 9.2, 12.8, 0.42, 0.0, mats["cream"])
        # Split curved white arch finial
        add_box_to_bm(bm, side * 2.1, -half_d + 0.8, h_ctr + 4.15, 4.2, 1.0, 0.46, -side * 0.24, mats["cream"])
    add_box_to_bm(bm, 0.0, 0.0, h_ctr + 2.35, 7.6, 1.0, 0.36, 0.0, mats["cream"])

    # 3. Tower Facades (South -Y and North +Y): Central Glass Stairwell + Vertical Cream Fins + Windows
    floor_h = (h_wing - plinth_h - 1.2) / levels
    for face_sign in (-1.0, 1.0):
        fy = face_sign * half_d
        # Central vertical glass stairwell shaft (Floors 3-14)
        st_z0 = 8.8
        st_h = h_ctr + 2.3 - st_z0
        add_box_to_bm(bm, 0.0, fy + face_sign * 0.28, st_z0 + st_h * 0.5, st_w, 0.52, st_h, 0.0, mats["glass"])
        for fx in (-3.25, -1.05, 1.05, 3.25):
            fin_w = 0.58 if abs(fx) > 2.0 else 0.14
            add_box_to_bm(bm, fx, fy + face_sign * 0.45, st_z0 + st_h * 0.5, fin_w, 0.65, st_h + 0.3, 0.0, mats["cream"])
        if detail_level != "lod2":
            for lv in range(3, levels + 1):
                add_box_to_bm(bm, 0.0, fy + face_sign * 0.58, plinth_h + lv * floor_h, st_w + 0.3, 0.22, 0.22, 0.0, mats["cream"])

        # Vertical cream pilasters & rhythmic windows on flanking bays (6 bays each side of stairwell)
        bay_start = 4.0
        bay_end = half_w - 0.6
        n_side_bays = 6
        bw = (bay_end - bay_start) / n_side_bays
        for side in (-1.0, 1.0):
            for i in range(n_side_bays + 1):
                px = side * (bay_start + i * bw)
                if detail_level != "lod2":
                    top_p = h_ctr if abs(px) <= ctr_w * 0.5 + 0.2 else h_wing
                    p_z0 = 8.6 if face_sign < 0 else plinth_h
                    add_box_to_bm(bm, px, fy + face_sign * 0.16, (p_z0 + top_p) * 0.5, 0.40, 0.36, top_p - p_z0, 0.0, mats["cream"])
            for i in range(n_side_bays):
                bx = side * (bay_start + (i + 0.5) * bw)
                max_lv = levels if abs(bx) <= ctr_w * 0.5 else levels - 1
                start_lv = 3 if face_sign < 0 else 1
                for lv in range(start_lv, max_lv):
                    wz = plinth_h + lv * floor_h + floor_h * 0.55
                    ww = bw * 0.58
                    wh = floor_h * 0.56
                    if detail_level == "lod2":
                        add_box_to_bm(bm, bx, fy + face_sign * 0.04, wz, ww, 0.08, wh, 0.0, mats["glass"])
                    else:
                        add_box_to_bm(bm, bx, fy + face_sign * 0.05, wz, ww, 0.10, wh, 0.0, mats["mullion"])
                        add_box_to_bm(bm, bx, fy + face_sign * 0.08, wz, ww - 0.14, 0.06, wh - 0.14, 0.0, mats["glass"])

    # East & West end walls windows
    for side_x in (-1.0, 1.0):
        ex = side_x * half_w
        for b_idx, by in enumerate((-6.2, -2.1, 2.1, 6.2)):
            for lv in range(2, levels - 1):
                wz = plinth_h + lv * floor_h + floor_h * 0.55
                add_box_to_bm(bm, ex + side_x * 0.05, by, wz, 0.08, 1.6, floor_h * 0.52, 0.0, mats["glass"])

    # 4. 2-Story Arched South Podium (matching 64285 photo & clearance)
    pc_w = pd["centerWidth"]   # 15.6
    pc_d = pd["centerDepth"]   # 5.2
    pc_h = pd["centerHeight"]  # 10.6
    p_front_y = -half_d - pc_d # -15.935

    # Central projecting archway pavilion
    add_box_to_bm(bm, 0.0, -half_d - pc_d * 0.42, plinth_h + (pc_h - plinth_h) * 0.5, pc_w, pc_d * 0.84, pc_h - plinth_h, 0.0, mats["terra"])
    add_box_to_bm(bm, 0.0, -half_d - pc_d * 0.5, pc_h + 0.15, pc_w + 0.4, pc_d + 0.4, 0.30, 0.0, mats["cream"])
    # Upper stepped attic + white coping + golden "文 苑 楼" plaque
    add_box_to_bm(bm, 0.0, -half_d - pc_d * 0.48, pc_h + 0.85, 10.8, pc_d * 0.96, 1.15, 0.0, mats["terra"])
    add_box_to_bm(bm, 0.0, -half_d - pc_d * 0.5, pc_h + 1.52, 11.2, pc_d + 0.2, 0.26, 0.0, mats["cream"])
    if detail_level != "lod2":
        _add_sign_plane(bm, 0.0, p_front_y - 0.12, pc_h - 0.35, 5.4, 1.15, mats["sign"])

    # 3 Arched openings on south podium front
    _add_arch_opening(bm, 0.0, p_front_y, plinth_h, pd["mainArchRadius"], 4.9, mats["terra"], mats["cream"], mats["glass"], mats["mullion"], detail_level)
    for side in (-1.0, 1.0):
        _add_arch_opening(bm, side * 5.38, p_front_y, plinth_h, pd["sideArchRadius"], 3.15, mats["terra"], mats["cream"], mats["glass"], mats["mullion"], detail_level)

    # 4 Granite entrance steps
    for s in range(4):
        sh = 0.18 * (4 - s)
        add_box_to_bm(bm, 0.0, p_front_y - 0.35 - s * 0.32, sh * 0.5, pc_w + s * 0.35, 0.36, sh, 0.0, mats["plinth"])

    # Flanking 2-story podium wings (10.4m wide each)
    pw_w = pd["wingWidth"]   # 10.4
    pw_d = pd["wingDepth"]   # 2.2
    pw_h = pd["wingHeight"]  # 9.6
    for side in (-1.0, 1.0):
        wx = side * (pc_w * 0.5 + pw_w * 0.5)
        wy = -half_d - pw_d * 0.5
        add_box_to_bm(bm, wx, wy, plinth_h + (pw_h - plinth_h) * 0.5, pw_w, pw_d, pw_h - plinth_h, 0.0, mats["terra"])
        add_box_to_bm(bm, wx, wy - 0.1, pw_h + 0.16, pw_w + 0.4, pw_d + 0.4, 0.32, 0.0, mats["cream"])
        for i in range(5):
            bx = side * (pc_w * 0.5 + 1.1 + i * 1.9)
            for y_win in (3.1, 6.8):
                add_box_to_bm(bm, bx, -half_d - pw_d - 0.05, y_win, 1.1, 0.12, 2.5, 0.0, mats["glass"])
            if detail_level != "lod2":
                add_box_to_bm(bm, bx + side * 0.95, -half_d - pw_d - 0.08, 5.1, 0.28, 0.22, 7.6, 0.0, mats["cream"])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"wenyuan_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)

    obj = bpy.data.objects.new(f"wenyuan_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
