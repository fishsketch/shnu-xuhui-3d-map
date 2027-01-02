"""Dedicated L1 procedural builder for 文苑楼 (wenyuan) from wenyuan.spec.json."""
from __future__ import annotations

import json
import math
from pathlib import Path
import bpy
import bmesh

from ..lib.facade import add_box_to_bm
from ..lib.materials import apply_box_uv_meters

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


def _profile(bm, outline, front, depth, material):
    """Extrude an X/Z section northward, keeping the arch in the facade plane."""
    rows = [[bm.verts.new((x, y, z)) for x, z in outline] for y in (front, front + depth)]
    a, b = rows
    for face in (a, list(reversed(b))):
        bm.faces.new(face).material_index = material
    for i in range(len(a)):
        bm.faces.new([a[i-1], b[i-1], b[i], a[i]]).material_index = material


def _portal(bm, x, front, base, r, spring, top, mats, lod):
    # The stone reveals wrap the portal. A slightly recessed glass wall sits behind the masonry.
    count = {"lod0": 28, "lod1": 16, "lod2": 8}[lod]
    main = r > 2
    z = base + spring
    depth = 1.45 if main else 2.05
    trim = 0.46 if main else 0.38
    inner = r - trim * 0.38

    def arc(radius):
        return [(x + radius * math.cos(math.pi * i / count),
                 z + radius * math.sin(math.pi * i / count)) for i in range(count+1)]

    def box(key, dx, y, h, width, d, height):
        add_box_to_bm(bm, x+dx, front+y, h, width, d, height, 0, mats[key])

    # Full spandrel and soffit above the curved opening, without a rectangular glass corner.
    _profile(bm, arc(r) + [(x-r, top), (x+r, top)], front, depth, mats["terra"])
    bands = [(inner, inner+trim, -0.15, depth+0.15)]
    if lod != "lod2":
        bands.append((inner+trim*0.75, inner+trim, -0.24, 0.09))
    for ri, ro, y, d in bands:
        _profile(bm, arc(ri) + arc(ro)[::-1], front+y, d, mats["cream"])
        for side in (-1, 1):
            box("cream", side*(ri+ro)/2, y+d/2, base+spring/2, ro-ri, d, spring)
    if main:
        _profile(bm, [(-0.30,z+r-0.20),(0.30,z+r-0.20),(0.45,z+r+0.72),(-0.45,z+r+0.72)],
                 front-0.36, 0.38, mats["cream"])
    box("glass" if main else "mullion", 0, depth+0.06, base+(spring+r)/2, r*2, 0.12, spring+r)
    if lod == "lod2":
        return
    for side in (-1, 1):
        box("plinth", side*(inner+trim/2), 0, base+0.27, trim+0.08, 0.52, 0.54)
        box("cream", side*(inner+trim/2), 0, z, trim+0.06, 0.53, 0.16)
    if not main:
        return
    # Recessed double doors, shallow bronze canopy and radial fanlight seen in 64285.
    transom = base + 3.58
    for i in range(-2, 3):
        height = spring + math.sqrt(r*r - (i*r/3)**2)
        box("mullion", i*r/3, depth-0.05, base+height/2, 0.09, 0.12, height)
    for h in (base+2.66, transom, z+0.62):
        box("mullion", 0, depth-0.05, h, r*2, 0.17, 0.12)
    box("mullion", 0, 0.85, transom, 2*inner, 1.20, 0.26)
    box("cream", 0, 0.23, transom+0.12, 2*inner, 0.11, 0.08)
    if lod == "lod0":
        for i in range(1, 8):
            a = math.pi*i/8
            dx, dz = math.cos(a), math.sin(a)
            end = 1.32
            _profile(bm, [(dx*t-dz*w, transom+dz*t+dx*w)
                          for t, w in ((0,-0.025),(end,-0.025),(end,0.025),(0,0.025))],
                     front+0.36, 0.05, mats["plinth"])
        fan = [(t*math.cos(i*math.pi/18), transom+t*math.sin(i*math.pi/18))
               for t, seq in [(1.31,range(19)), (1.40,range(18,-1,-1))] for i in seq]
        _profile(bm, fan, front+0.34, 0.08, mats["plinth"])


def build_wenyuan(mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    tw, pd = spec["tower"], spec["podium"]
    hw, hd = tw["widthEW"]/2, tw["depthNS"]/2
    plinth, high, low = tw["plinthH"], tw["centerHeight"], tw["wingHeight"]
    core, shaft = tw["centerWidth"]/2, tw["stairwellWidth"]/2
    fine, far = detail_level == "lod0", detail_level == "lod2"
    keys = {"plinth":"plinth_stone", "terra":"wenyuan_terracotta", "cream":"cream_plaster",
            "dark":"dark_concrete", "mullion":"dark_wood", "glass":"window_glass", "sign":"sign_wenyuan"}
    mats = {key:i for i,key in enumerate(keys)}
    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    def box(key, x, y, z, w, d, h):
        add_box_to_bm(bm, x, y, z, w, d, h, 0, mats[key])

    # A dark roof inside the light parapet, with a split open crest above the middle landing.
    def roof(x, w, z, d):
        box("cream", x, 0, z+0.15, w+0.48, d+0.5, 0.30)
        box("dark", x, 0, z+0.32, w-0.45, d-0.46, 0.08)
        if not far:
            for s in (-1, 1):
                box("cream", x, s*(d/2-0.08), z+0.54, w, 0.22, 0.49)
                box("cream", x+s*(w/2-0.10), 0, z+0.54, 0.20, d-0.38, 0.49)

    box("plinth", 0, 0, plinth/2, hw*2+0.5, hd*2+0.5, plinth)
    box("terra", 0, 0, (plinth+high)/2, core*2, hd*2, high-plinth)
    roof(0, core*2, high, hd*2)
    for s in (-1, 1):
        x = s*(core+hw)/2
        box("terra", x, 0, (plinth+low)/2, hw-core, hd*2, low-plinth)
        roof(x, hw-core, low, hd*2)
        x = s*7.12
        box("terra", x, 0, high+1.82, 7.4, hd*2, 3.64)
        roof(x, 7.4, high+3.64, hd*2)
        _profile(bm, [(s*0.22, high+5.60), (s*0.22, high+6.15),
                      (s*10.95, high+4.04), (s*10.95, high+3.55)], -hd-0.38, 0.96, mats["cream"])
        box("cream", s*3.56, -hd+0.09, high+4.42, 0.36, 0.76, 1.48)
    box("cream", 0, -hd+0.09, high+3.75, 6.92, 0.74, 0.34)

    # Match the stacked landings and paired projecting brick piers in photo 61733.
    # Only the nearest level carries sash bars and individual sills.
    floor = high / tw["levels"]
    for sign in (-1, 1):
        front = sign < 0
        fy = sign*hd
        z0 = 10.7 if front else plinth
        box("glass", 0, fy+sign*0.06, (high+3.6+z0)/2, shaft*2, 0.12, high+3.6-z0)
        for s in (-1, 1):
            box("terra", s*(shaft+0.32), fy+sign*0.29, (high+3.6+z0)/2, 0.64, 0.62, high+3.6-z0)
        for lv in range(4 if front else 1, tw["levels"]+2):
            z = lv*floor
            box("cream", 0, fy+sign*0.31, z, shaft*2, 0.62, 1.11)
            if not far:
                box("dark", 0, fy+sign*0.34, z+0.59, shaft*2, 0.69, 0.09)
            if fine:
                for x in (-1.45, 0, 1.45):
                    box("plinth", x, fy+sign*0.15, z-floor/2, 0.065, 0.10, floor-1.1)
        for s in (-1, 1):
            # Three stepped bands on each side, with continuous cream trim on the two inner bands.
            for start, end, count, top in ((3.55,10.82,4,high+3.64),(10.82,core,2,high),(core,hw,3,low)):
                bw = (end-start)/count
                for i in range(count):
                    x = s*(start+(i+0.5)*bw)
                    ww = min(bw*0.66, 1.55)
                    if not far and start < core:
                        px = s*(start+i*bw+0.04)
                        box("terra", px, fy+sign*0.20, (z0+top)/2, 0.35, 0.44, top-z0)
                        box("cream", px, fy+sign*0.48, (z0+top)/2, 0.16, 0.15, top-z0)
                    for lv in range(3 if front else 0, round(top/floor)):
                        z = lv*floor + floor*0.53
                        box("glass", x, fy+sign*0.055, z, ww, 0.11, 1.86)
                        if fine and front:
                            box("plinth", x, fy+sign*0.15, z+0.48, ww, 0.095, 0.072)
                            box("cream", x, fy+sign*0.15, z-0.98, ww+0.18, 0.34, 0.12)
                            box("plinth", x, fy+sign*0.15, z-0.24, 0.05, 0.09, 1.38)
    for s in (-1, 1):
        for y in (-6.2,-2.1,2.1,6.2):
            for lv in range(1, tw["levels"]-1):
                box("glass", s*(hw+0.05), y, (lv+0.53)*floor, 0.10, 1.6, 1.78)

    # South podium. The masonry between portals reaches the paving, including both wings.
    pw, depth, top = pd["centerWidth"]/2, pd["centerDepth"], pd["centerHeight"]
    front = -hd-depth
    box("terra", 0, -hd-(depth-2.15)/2, top/2, pw*2, depth-2.15, top)
    box("plinth", 0, -hd-depth/2, plinth/2, pw*2, depth, plinth)
    last = -pw
    for x in (-5.38, 0, 5.38):
        r = pd["mainArchRadius" if x == 0 else "sideArchRadius"]
        box("terra", (last+x-r)/2, front+1.08, (top+plinth)/2, x-r-last, 2.16, top-plinth)
        _portal(bm, x, front, plinth, r, 4.9 if x == 0 else 3.65, top, mats, detail_level)
        last = x+r
    box("terra", (last+pw)/2, front+1.08, (top+plinth)/2, pw-last, 2.16, top-plinth)
    box("terra", 0, front+depth/2, top+0.54, 10.7, depth, 1.08)
    box("cream", 0, front+depth/2, top+1.22, 11.2, depth+0.48, 0.28)
    for s in (-1, 1):
        for z, w in ((top, 3.0), (top-1.68, 4.14)):
            box("cream", s*(pw+0.2-w/2), front+0.04, z, w, 0.49, 0.24)
            box("plinth", s*(pw+0.2-w/2), front+0.08, z-0.19, w, 0.32, 0.13)
    if not far:
        _add_sign_plane(bm, 0, front-0.04, top-0.39, 5.32, 1.25, mats["sign"])
    for i in range(4):
        h = plinth*(4-i)/4
        box("plinth", 0, front-0.17-i*0.32, h/2, pw*2+i*0.35, 0.34, h)

    width, d, h = pd["wingWidth"], pd["wingDepth"], pd["wingHeight"]
    for s in (-1, 1):
        x = s*(pw+width/2)
        box("terra", x, -hd-d/2, h/2, width, d, h)
        box("cream", x, -hd-d/2, h+0.20, width+0.4, d+0.5, 0.40)
        box("plinth", x, -hd-d/2, 0.31, width, d+0.35, 0.62)
        for i in range(5):
            bx = s*(pw+(i+0.5)*width/5)
            box("cream", bx, -hd-d-0.12, 4.74, width/5-0.09, 0.31, 8.26)
            for z in (2.61, 6.92):
                box("glass", bx, -hd-d-0.29, z, 1.40, 0.07, 3.27)
                if not far:
                    box("mullion", bx, -hd-d-0.35, z, 0.07, 0.07, 3.27)
                    box("mullion", bx, -hd-d-0.35, z+0.95, 1.39, 0.07, 0.08)
            if not far:
                box("cream", bx+s*0.98, -hd-d-0.28, 4.74, 0.21, 0.33, 8.26)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"wenyuan_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for name in keys.values():
        mesh.materials.append(mat_map[name])
    obj = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.collection.objects.link(obj)
    if far:  # The other LODs get box UVs during the AO bake.
        apply_box_uv_meters(obj, meters_per_tile=2.4)
    return obj
