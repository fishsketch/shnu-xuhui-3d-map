"""Dedicated L1 procedural builder for 第一教学大楼 (yijiao) from yijiao.spec.json."""
from __future__ import annotations

import json
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Matrix

from ..lib.facade import add_box_to_bm, extrude_polygon_to_bm
from ..lib.roof import add_pitched_bar_roof_into_bm

ROOT = Path(__file__).resolve().parents[3]
SPEC_PATH = ROOT / "assets-src" / "landmarks" / "yijiao.spec.json"


def _add_sign_plane(
    bm: bmesh.types.BMesh,
    u: float,
    v: float,
    z: float,
    width: float,
    height: float,
    mat_idx: int,
) -> None:
    """Add a south-facing (-Y) planar quad with exact [0,1] UVs for the golden plaque."""
    uv_lay = bm.loops.layers.uv.verify()
    hw, hh = width * 0.5, height * 0.5
    v0 = bm.verts.new((u - hw, v, z - hh))
    v1 = bm.verts.new((u + hw, v, z - hh))
    v2 = bm.verts.new((u + hw, v, z + hh))
    v3 = bm.verts.new((u - hw, v, z + hh))
    f = bm.faces.new([v0, v1, v2, v3])
    f.material_index = mat_idx
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for loop, uv in zip(f.loops, uvs):
        loop[uv_lay].uv = uv


def _add_recessed_window(
    bm: bmesh.types.BMesh,
    u: float,
    v_wall: float,
    z_sill: float,
    w: float,
    h: float,
    facing_sign: float,  # -1.0 for south (-v), +1.0 for north (+v)
    mats: dict[str, int],
    detail_level: str,
    rot_z: float = 0.0,
) -> None:
    """Add a framed window + glass + sill on a wall facing along Y (or rotated)."""
    nx, ny = -math.sin(rot_z) * facing_sign, math.cos(rot_z) * facing_sign
    ux, uy = math.cos(rot_z), math.sin(rot_z)
    cz = z_sill + h * 0.5

    if detail_level == "lod2":
        add_box_to_bm(bm, u + nx * 0.04, v_wall + ny * 0.04, cz, w, 0.08, h, rot_z, mats["glass"])
        return

    # Frame
    add_box_to_bm(bm, u + nx * 0.05, v_wall + ny * 0.05, cz, w, 0.12, h, rot_z, mats["mullion"])
    # Glass
    add_box_to_bm(bm, u + nx * 0.08, v_wall + ny * 0.08, cz, w - 0.14, 0.06, h - 0.14, rot_z, mats["glass"])

    if detail_level == "lod0":
        # Upper horizontal transom
        add_box_to_bm(bm, u + nx * 0.11, v_wall + ny * 0.11, cz + h * 0.18, w - 0.08, 0.05, 0.06, rot_z, mats["mullion"])
        # Vertical mullions (3-pane)
        for dx in (-w * 0.17, w * 0.17):
            add_box_to_bm(
                bm,
                u + ux * dx + nx * 0.11,
                v_wall + uy * dx + ny * 0.11,
                cz,
                0.055,
                0.05,
                h - 0.08,
                rot_z,
                mats["mullion"],
            )
        # Projecting sandstone sill
        add_box_to_bm(bm, u + nx * 0.12, v_wall + ny * 0.12, z_sill - 0.05, w + 0.18, 0.22, 0.11, rot_z, mats["cream"])


def build_yijiao(mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    fp = spec["footprint"]
    ht = spec["heights"]
    pv = spec["pavilion"]
    wg = spec["wings"]

    spine_l = fp["spineLength"]      # 101.6
    spine_d = fp["spineDepth"]       # 16.25
    wing_w = fp["wingWidth"]         # 14.56
    wing_nd = fp["wingNorthDepth"]   # 15.44
    half_l = spine_l * 0.5           # 50.8

    plinth_h = ht["plinth"]          # 0.75
    levels = ht["levels"]            # 4
    floor_h = ht["floorHeight"]      # 4.05
    wing_eave = ht["wingEave"]       # 16.95
    pav_eave = ht["pavilionEave"]    # 18.35

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "brick": idx("red_brick"),
        "ochre": idx("ochre_stucco"),
        "cream": idx("cream_plaster"),
        "canopy": idx("concrete_canopy"),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "slate": idx("slate_tile"),
        "gable_red": idx("red_gable"),
        "sign": idx("sign_yijiao"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    # 1. U-shaped footprint in local (u, v) space (u=0 center of south facade, v=0 south wall, +v north)
    u_poly = [
        (-half_l, 0.0),
        (half_l, 0.0),
        (half_l, spine_d + wing_nd),
        (half_l - wing_w, spine_d + wing_nd),
        (half_l - wing_w, spine_d),
        (-half_l + wing_w, spine_d),
        (-half_l + wing_w, spine_d + wing_nd),
        (-half_l, spine_d + wing_nd),
    ]
    # Granite plinth (+0.25m outward)
    plinth_poly = [
        (-half_l - 0.25, -0.25),
        (half_l + 0.25, -0.25),
        (half_l + 0.25, spine_d + wing_nd + 0.25),
        (half_l - wing_w - 0.25, spine_d + wing_nd + 0.25),
        (half_l - wing_w - 0.25, spine_d + 0.25),
        (-half_l + wing_w + 0.25, spine_d + 0.25),
        (-half_l + wing_w + 0.25, spine_d + wing_nd + 0.25),
        (-half_l - 0.25, spine_d + wing_nd + 0.25),
    ]
    extrude_polygon_to_bm(bm, plinth_poly, 0.0, plinth_h, mats["plinth"])
    extrude_polygon_to_bm(bm, u_poly, plinth_h, wing_eave, mats["brick"])

    # Continuous pale eave cornice band around the main wings
    add_box_to_bm(bm, 0.0, spine_d * 0.5, wing_eave - 0.18, spine_l + 0.35, spine_d + 0.35, 0.36, 0.0, mats["cream"])
    for side in (-1.0, 1.0):
        wx = side * (half_l - wing_w * 0.5)
        add_box_to_bm(bm, wx, spine_d + wing_nd * 0.5, wing_eave - 0.18, wing_w + 0.35, wing_nd + 0.35, 0.36, 0.0, mats["cream"])

    # 2. Central Projecting Pavilion (中央门楼)
    pav_w = pv["width"]              # 15.2
    pav_proj = pv["southProjection"] # 2.4
    pav_d = pv["depth"]              # 12.0
    pav_cy = -pav_proj + pav_d * 0.5
    add_box_to_bm(bm, 0.0, pav_cy, plinth_h + (pav_eave - plinth_h) * 0.5, pav_w, pav_d, pav_eave - plinth_h, 0.0, mats["brick"])
    # Pavilion plinth
    add_box_to_bm(bm, 0.0, pav_cy, plinth_h * 0.5, pav_w + 0.4, pav_d + 0.4, plinth_h, 0.0, mats["plinth"])
    # Pavilion cream eave band
    add_box_to_bm(bm, 0.0, pav_cy, pav_eave - 0.20, pav_w + 0.45, pav_d + 0.45, 0.40, 0.0, mats["cream"])

    # Central Pavilion Front Facade (v = -pav_proj):
    # Cream recessed center panel (7.3m wide, floors 2-4) + 4 vertical cream pilasters + 3x3 tall windows + 2x3 narrow side windows
    pav_front_v = -pav_proj
    add_box_to_bm(bm, 0.0, pav_front_v - 0.05, plinth_h + 4.3 + (pav_eave - plinth_h - 4.3) * 0.5, 7.2, 0.12, pav_eave - plinth_h - 4.6, 0.0, mats["cream"])
    for px in (-3.45, -1.15, 1.15, 3.45):
        # Vertical cream pilaster
        pil_h = pav_eave - 5.2
        add_box_to_bm(bm, px, pav_front_v - 0.16, 5.2 + pil_h * 0.5, 0.50, 0.32, pil_h, 0.0, mats["cream"])
        # Stepped capital under eave
        if detail_level != "lod2":
            add_box_to_bm(bm, px, pav_front_v - 0.20, pav_eave - 0.50, 0.68, 0.40, 0.28, 0.0, mats["cream"])

    # Pavilion upper-floor windows (Floors 2, 3, 4)
    for lv in range(1, levels):
        sill_z = plinth_h + lv * floor_h + 0.95
        # 3 central wide bays
        for bx in (-2.30, 0.0, 2.30):
            _add_recessed_window(bm, bx, pav_front_v - 0.10, sill_z, 1.85, 2.35, -1.0, mats, detail_level)
        # 2 flanking narrow brick-pier windows
        for bx in (-5.35, 5.35):
            _add_recessed_window(bm, bx, pav_front_v - 0.02, sill_z + 0.35, 1.05, 1.55, -1.0, mats, detail_level)

    # 3. Sculpted Entrance Portico (门厅雨篷, matching 64280/front.jpg)
    port_w = pv["porticoWidth"]      # 16.0
    port_d = pv["porticoDepth"]      # 4.6
    canopy_y = pv["porticoCanopyY"]  # 4.35
    canopy_h = pv["porticoCanopyH"]  # 1.00
    port_cy = pav_front_v - port_d * 0.5

    # 3 Granite entrance steps
    for s in range(3):
        sh = 0.15 * (3 - s)
        sd = port_d + 0.4 + s * 0.42
        sw = port_w - 2.6 + s * 0.5
        add_box_to_bm(bm, 0.0, pav_front_v - sd * 0.5, sh * 0.5, sw, sd, sh, 0.0, mats["plinth"])

    # Recessed dark-wood triple entrance doors
    add_box_to_bm(bm, 0.0, pav_front_v - 0.06, plinth_h + 1.85, 9.6, 0.14, 3.6, 0.0, mats["mullion"])
    for dx in (-3.0, 0.0, 3.0):
        add_box_to_bm(bm, dx, pav_front_v - 0.12, plinth_h + 1.75, 2.1, 0.08, 2.8, 0.0, mats["glass"])

    # Golden "第一教学大楼" sign plaque above central door
    if detail_level != "lod2":
        _add_sign_plane(bm, 0.0, pav_front_v - 0.16, 3.85, 3.2, 0.72, mats["sign"])

    # 4 Square Concrete Columns (outer thicker, inner slimmer) + granite bases
    col_v = pav_front_v - port_d + 0.65
    for cx_col, cw in [(-5.4, pv["outerColW"]), (-1.55, pv["innerColW"]), (1.55, pv["innerColW"]), (5.4, pv["outerColW"])]:
        add_box_to_bm(bm, cx_col, col_v, 0.45 + (canopy_y - 0.45) * 0.5, cw, 0.85, canopy_y - 0.45, 0.0, mats["canopy"])
        add_box_to_bm(bm, cx_col, col_v, 0.45 + 0.22, cw + 0.10, 0.95, 0.44, 0.0, mats["plinth"])

    # Canopy slab + top coping
    add_box_to_bm(bm, 0.0, port_cy, canopy_y + canopy_h * 0.5, port_w, port_d, canopy_h, 0.0, mats["canopy"])
    add_box_to_bm(bm, 0.0, port_cy - 0.08, canopy_y + canopy_h + 0.13, port_w + 0.45, port_d + 0.25, 0.26, 0.0, mats["cream"])

    # 5 Downward Corbels (牛腿) + 4 Recessed Fascia Panels on front of canopy
    if detail_level != "lod2":
        front_edge_v = pav_front_v - port_d - 0.02
        for k in range(-2, 3):
            kx = k * 3.65
            add_box_to_bm(bm, kx, front_edge_v, canopy_y + 0.15, 0.26, 0.28, 1.35, 0.0, mats["cream"])
            add_box_to_bm(bm, kx, front_edge_v, canopy_y - 0.48, 0.40, 0.40, 0.24, 0.0, mats["cream"])
        for px in (-5.475, -1.825, 1.825, 5.475):
            add_box_to_bm(bm, px, front_edge_v - 0.02, canopy_y + canopy_h * 0.5, 3.15, 0.06, 0.62, 0.0, mats["plinth"])

    # 4. West & East Wings South Facade (v = 0, rhythmic bays + ochre spandrels + brick pilasters)
    # Each wing spans from |u| = pav_w/2 (7.6) to half_l (50.8) -> 43.2m
    wing_span = half_l - pav_w * 0.5  # 43.2m
    stair_w = wg["stairBayWidth"]     # 4.2m
    n_bays = wg["baysPerWing"]        # 10
    bays_len = wing_span - stair_w - 0.8  # 38.2m -> ~3.82m per bay
    bay_w = bays_len / n_bays

    for side in (-1.0, 1.0):
        # Bays run from inner edge (7.6 + 0.4) outward to (half_l - stair_w - 0.4)
        for i in range(n_bays):
            u_center = side * (pav_w * 0.5 + 0.4 + (i + 0.5) * bay_w)
            # Vertical brick pilaster on outer edge of bay
            if detail_level != "lod2":
                u_pil = side * (pav_w * 0.5 + 0.4 + (i + 1) * bay_w)
                add_box_to_bm(bm, u_pil, -0.08, plinth_h + (wing_eave - plinth_h) * 0.5, 0.34, 0.18, wing_eave - plinth_h, 0.0, mats["brick"])

            for lv in range(levels):
                fl_z0 = plinth_h + lv * floor_h
                sill_z = fl_z0 + (0.95 if lv == 0 else 1.05)
                win_h = floor_h * 0.55
                win_w = bay_w * 0.64
                if lv > 0:
                    # Warm mustard-ochre stucco spandrel under window (floors 2-4)
                    add_box_to_bm(bm, u_center, -0.04, fl_z0 + 0.50, win_w + 0.10, 0.10, 0.92, 0.0, mats["ochre"])
                _add_recessed_window(bm, u_center, -0.02, sill_z, win_w, win_h, -1.0, mats, detail_level)

        # End stairwell bay (solid red brick + staggered small window + downspout)
        u_stair = side * (half_l - stair_w * 0.5)
        for lv in range(levels):
            _add_recessed_window(bm, u_stair, -0.02, plinth_h + lv * floor_h + 1.45, 1.35, 1.45, -1.0, mats, detail_level)
        if detail_level == "lod0":
            add_box_to_bm(bm, side * (half_l - 0.35), -0.10, plinth_h + (wing_eave - plinth_h) * 0.5, 0.14, 0.14, wing_eave - plinth_h, 0.0, mats["cream"])

    # 5. North Courtyard Facade & Outer East/West Wing Ends
    # North facade of main spine between wings: u in [-36.24, +36.24], v = spine_d (16.25)
    inner_span = spine_l - 2.0 * wing_w  # 72.48m
    n_north_bays = 16
    nb_w = (inner_span - 2.0) / n_north_bays
    for i in range(n_north_bays):
        u_c = -0.5 * (inner_span - 2.0) + (i + 0.5) * nb_w
        for lv in range(levels):
            if lv > 0:
                add_box_to_bm(bm, u_c, spine_d + 0.04, plinth_h + lv * floor_h + 0.50, nb_w * 0.64, 0.10, 0.92, 0.0, mats["ochre"])
            _add_recessed_window(bm, u_c, spine_d + 0.02, plinth_h + lv * floor_h + 1.02, nb_w * 0.62, floor_h * 0.54, +1.0, mats, detail_level)

    # North-side secondary entrance canopy (at u=0, v=spine_d)
    nc_w = wg["northCanopyWidth"]
    nc_d = wg["northCanopyDepth"]
    add_box_to_bm(bm, 0.0, spine_d + nc_d * 0.5, 5.1, nc_w, nc_d, 0.85, 0.0, mats["canopy"])
    for cx_col in (-6.0, -2.0, 2.0, 6.0):
        add_box_to_bm(bm, cx_col, spine_d + nc_d - 0.55, 2.35, 0.75, 0.75, 4.7, 0.0, mats["canopy"])

    # Outer West (u = -half_l) and East (u = +half_l) facades
    side_len = spine_d + wing_nd  # ~31.69m
    for side_sign, u_wall, rot in [(-1.0, -half_l, math.pi * 0.5), (1.0, half_l, -math.pi * 0.5)]:
        n_side = 7
        sb_w = (side_len - 2.0) / n_side
        for i in range(n_side):
            vc = 1.0 + (i + 0.5) * sb_w
            for lv in range(levels):
                if lv > 0:
                    add_box_to_bm(bm, u_wall + side_sign * 0.04, vc, plinth_h + lv * floor_h + 0.50, sb_w * 0.58, 0.10, 0.90, rot, mats["ochre"])
                _add_recessed_window(
                    bm,
                    u_wall + side_sign * 0.02,
                    vc,
                    plinth_h + lv * floor_h + 1.02,
                    sb_w * 0.56,
                    floor_h * 0.52,
                    1.0,
                    mats,
                    detail_level,
                    rot_z=rot,
                )

    # 6. Pitched Dark-Slate Tile Roofs (Aerial-faithful U-shape + Central Pavilion + Chimney)
    # 6a. Main East-West spine hipped roof
    add_pitched_bar_roof_into_bm(
        bm,
        cx=0.0,
        cy=spine_d * 0.5,
        length=spine_l,
        width=spine_d,
        angle=0.0,
        eave_z=wing_eave,
        ridge_h=ht["wingRidgeH"],
        overhang=0.75,
        roof_mat_idx=mats["slate"],
        soffit_mat_idx=mats["cream"],
        fascia_mat_idx=mats["mullion"],
        ridge_mat_idx=mats["mullion"],
        hip_ends=(True, True),
        detail_level=detail_level,
    )

    # 6b. West & East North Wings pitched roofs (running North-South, hipped at north end)
    for side in (-1.0, 1.0):
        wx = side * (half_l - wing_w * 0.5)
        add_pitched_bar_roof_into_bm(
            bm,
            cx=wx,
            cy=spine_d * 0.5 + wing_nd * 0.5,
            length=wing_nd + spine_d,
            width=wing_w,
            angle=math.pi * 0.5,
            eave_z=wing_eave,
            ridge_h=ht["wingRidgeH"] * 0.92,
            overhang=0.70,
            roof_mat_idx=mats["slate"],
            soffit_mat_idx=mats["cream"],
            fascia_mat_idx=mats["mullion"],
            ridge_mat_idx=mats["mullion"],
            hip_ends=(True, True),
            detail_level=detail_level,
        )

    # 6c. Central Pavilion Roof (Chinese-red front triangular gable + flared overhanging eaves)
    add_pitched_bar_roof_into_bm(
        bm,
        cx=0.0,
        cy=pav_cy,
        length=pav_d + 2.5,
        width=pav_w,
        angle=math.pi * 0.5,  # ridge runs North-South so front (-v) is gable end!
        eave_z=pav_eave,
        ridge_h=ht["pavilionRidgeH"],
        overhang=0.95,
        roof_mat_idx=mats["slate"],
        soffit_mat_idx=mats["cream"],
        fascia_mat_idx=mats["mullion"],
        ridge_mat_idx=mats["mullion"],
        gable_mat_idx=mats["gable_red"],
        hip_ends=(False, True),  # Front (south, -Y in local rotated frame = start of bar!) is red gable!
        detail_level=detail_level,
    )

    # Pavilion roof finial & lightning rod + east-wing brick chimney (visible in 63541 photo)
    if detail_level != "lod2":
        pav_peak = pav_eave + 0.22 + ht["pavilionRidgeH"]
        add_box_to_bm(bm, 0.0, pav_front_v - 0.75, pav_peak + 0.25, 0.36, 0.36, 0.55, 0.0, mats["mullion"])
        add_box_to_bm(bm, 0.0, pav_front_v - 0.75, pav_peak + 1.15, 0.05, 0.05, 1.4, 0.0, mats["mullion"])
        # East wing brick chimney
        add_box_to_bm(bm, 27.5, spine_d * 0.5 + 1.8, wing_eave + ht["wingRidgeH"] + 0.6, 0.85, 0.85, 2.6, 0.0, mats["brick"])
        add_box_to_bm(bm, 27.5, spine_d * 0.5 + 1.8, wing_eave + ht["wingRidgeH"] + 1.95, 1.05, 1.05, 0.16, 0.0, mats["cream"])

    # Transform entire local bmesh into Blender centroid coordinates
    sx, sy = spec["southMidLocalBlender"]
    ang_rad = math.radians(spec["angleDeg"])
    xf = Matrix.Translation((sx, sy, 0.0)) @ Matrix.Rotation(ang_rad, 4, "Z")
    bmesh.ops.transform(bm, matrix=xf, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"yijiao_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)

    obj = bpy.data.objects.new(f"yijiao_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
