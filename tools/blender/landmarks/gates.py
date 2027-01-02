"""Dedicated L1 procedural builders in Blender 4.2 for 桂林路 100 号正门 (gate-west) & 桂林路 81 号东门 (gate-east)."""
from __future__ import annotations

import json
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Matrix, Vector

from ..lib.facade import add_box_to_bm


def _add_x_sign_plane(
    bm: bmesh.types.BMesh,
    x: float,
    y: float,
    z: float,
    w: float,
    h: float,
    facing: float,
    mat_idx: int,
    uv_rect=(0.0,0.0,1.0,1.0),
) -> None:
    """Vertical signboard quad facing +X (facing=+1) or -X (facing=-1) with exact [0,1] UVs."""
    uv_lay = bm.loops.layers.uv.verify()
    hw, hh = w * 0.5, h * 0.5
    if facing >= 0:
        v0 = bm.verts.new((x, y - hw, z - hh))
        v1 = bm.verts.new((x, y + hw, z - hh))
        v2 = bm.verts.new((x, y + hw, z + hh))
        v3 = bm.verts.new((x, y - hw, z + hh))
    else:
        v0 = bm.verts.new((x, y + hw, z - hh))
        v1 = bm.verts.new((x, y - hw, z - hh))
        v2 = bm.verts.new((x, y - hw, z + hh))
        v3 = bm.verts.new((x, y + hw, z + hh))
    f = bm.faces.new([v0, v1, v2, v3])
    f.material_index = mat_idx
    u0,v0,u1,v1=uv_rect
    for loop, uv in zip(f.loops, [(u0,v0),(u1,v0),(u1,v1),(u0,v1)]):
        loop[uv_lay].uv = uv


def _screen(bm, center, width, bottom, top, material, lod):
    """Folded ceramic cells with diamond apertures and a continuous inner reveal."""
    cols, rows = (10,10)
    dy, dz = width/cols, (top-bottom)/rows
    for i in range(cols):
        for j in range(rows):
            y = center-width/2 + (i+0.5)*dy
            z = bottom + (j+0.5)*dz
            loops = []
            for sign in (1,-1):
                rim = [bm.verts.new((sign*0.24,y+u*dy,z+v*dz))
                       for u,v in ((-0.5,-0.5),(0.5,-0.5),(0.5,0.5),(-0.5,0.5))]
                # A shallow mouth and two folded triangular planes on either side of the slit.
                throat = [bm.verts.new((sign*0.123,y+u*dy,z+v*dz))
                          for u,v in ((-0.22,-0.32),(0.22,-0.32),(0.064,0.12),(-0.064,0.12))]
                loops.append(throat)
                for k in range(4):
                    a,b = rim[k-1],rim[k]
                    c,d = throat[k],throat[k-1]
                    triangles = ((a,b,c),(a,c,d)) if k<2 else ((a,b,d),(b,c,d))
                    for tri in triangles:
                        bm.faces.new(tri if sign>0 else tri[::-1]).material_index = material
            if lod == "lod0":
                front,back = loops
                for k in range(4):
                    bm.faces.new([front[k-1],front[k],back[k],back[k-1]]).material_index = material


def build_gate_west(mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """桂林路 100 号正门: travertine monumental portal + 3D diamond-pyramid perforated wings (photo 63478)."""
    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "stone": idx("travertine_stone"),
        "plinth": idx("dark_concrete"),
        "lattice": idx("cream_plaster"),
        "grille": idx("dark_wood"),
        "sign": idx("sign_gate_west"),
    }

    bm = bmesh.new()

    spec = json.loads((Path(__file__).resolve().parents[3] / "assets-src/landmarks/gate-west.spec.json").read_text())
    inner, middle, end = spec["piers"]
    w, d, span = spec["pierWidth"], spec["pierDepth"], spec["span"]
    beam, top, opening = spec["beamBottom"], spec["height"], spec["clearance"]
    sill = spec["plinth"]
    def box(key,x,y,z,depth,width,height):
        add_box_to_bm(bm,x,y,z,depth,width,height,0,mats[key])

    # Continuous pale lintel over three separate openings, with a recessed central frieze.
    box("stone",0,0,(top+beam)/2,2.18,span,top-beam)
    box("stone",0,0,top+0.055,2.32,span+0.12,0.11)
    box("grille",0,0,beam-0.07,1.64,middle*2,0.14)
    box("stone",0,0,opening+0.14,1.76,inner*2,0.28)
    box("stone",0,0,(beam+opening)/2+0.10,1.36,inner*2,beam-opening-0.25)
    for side in (-1,1):
        for u in spec["piers"]:
            box("stone",0,side*u,beam/2,d,w,beam)
            box("plinth",0,side*u,0.39,d+0.12,w+0.09,0.78)
        box("stone",0,side*(inner+middle)/2,(beam+opening)/2,1.12,middle-inner,beam-opening)
        box("grille",0,side*(inner+middle)/2,opening+0.09,1.36,middle-inner,0.18)
        mid = (middle+end)/2
        panel_w = end-middle-w
        box("plinth",0,side*mid,sill/2,1.21,panel_w,sill)
        box("stone",0,side*mid,sill-0.045,1.31,panel_w,0.09)
        _screen(bm,side*mid,panel_w,sill,beam,mats["lattice"],detail_level)
        if detail_level == "lod0":
            # Thin shadow joints on the travertine facing. Stay inside the reveal at the side doors.
            for u in (inner,middle,end):
                for j in range(1,9):
                    box("plinth",d/2+0.006,side*u,j*0.99,0.014,w-0.02,0.018)
            for j in range(1,20):
                box("plinth",side*1.096,(j-10)*span/20,(beam+top)/2,0.015,0.018,top-beam)
        # Use the existing six glyphs as an atlas. Each is on its own raised dark plaque (63478).
        for k in range(6):
            y = side*(k-2.5)*1.46
            box("grille",side*0.726,y,7.61,0.106,1.26,1.28)
            if detail_level != "lod2":
                u = 0.5+(k-2.5)*0.115
                _add_x_sign_plane(bm,side*0.798,y,7.61,1.24,1.26,side,mats["sign"],
                                  (u-0.053,0.285,u+0.053,0.715))

    ang = math.atan(spec["azimuthSlope"])
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(ang, 4, "Z"), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"gate-west_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"gate-west_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def build_gate_east(mat_map: dict[str, bpy.types.Material], detail_level: str = "lod0") -> bpy.types.Object:
    """桂林路 81 号东门: brick & stone piers with globe lanterns + campus name monument + guardhouse."""
    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "brick": idx("red_brick"),
        "stone": idx("travertine_stone"),
        "plinth": idx("dark_concrete"),
        "glass": idx("window_glass"),
        "white": idx("cream_plaster"),
        "sign": idx("sign_gate_east"),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    # Twin monumental piers at y = +-15.8m (width=30m carriageway)
    for side in (-1.0, 1.0):
        py = side * 15.8
        add_box_to_bm(bm, 0.0, py, 2.55, 1.60, 1.60, 5.10, 0.0, mats["brick"])
        add_box_to_bm(bm, 0.0, py, 0.22, 1.76, 1.76, 0.44, 0.0, mats["plinth"])
        add_box_to_bm(bm, 0.0, py, 5.25, 1.92, 1.92, 0.30, 0.0, mats["stone"])
        # Globe lantern pedestal & lamp
        add_box_to_bm(bm, 0.0, py, 5.55, 0.22, 0.22, 0.30, 0.0, mats["plinth"])
        res = bmesh.ops.create_icosphere(bm, subdivisions=2 if detail_level == "lod0" else 1, radius=0.28)
        bmesh.ops.transform(bm, matrix=Matrix.Translation((0.0, py, 5.95)), verts=res["verts"])
        vset = set(res["verts"])
        for f in bm.faces:
            if all(v in vset for v in f.verts):
                f.material_index = mats["glass"]

    # Campus Nameplate Monument (校名石) on south side (-Y)
    sy = -20.4
    add_box_to_bm(bm, 0.0, sy, 0.16, 1.05, 6.8, 0.32, 0.0, mats["plinth"])
    add_box_to_bm(bm, 0.0, sy, 0.98, 0.56, 6.4, 1.35, 0.0, mats["stone"])
    if detail_level != "lod2":
        _add_x_sign_plane(bm, 0.30, sy, 1.00, 5.8, 0.96, 1.0, mats["sign"])

    # Guardhouse (门卫室) inside north flank
    gx, gy = -2.4, 17.6
    add_box_to_bm(bm, gx, gy, 1.35, 2.8, 3.2, 2.7, 0.0, mats["stone"])
    add_box_to_bm(bm, gx, gy, 2.82, 3.3, 3.7, 0.24, 0.0, mats["plinth"])
    add_box_to_bm(bm, gx + 0.04, gy, 1.70, 1.6, 3.26, 1.1, 0.0, mats["glass"])

    # Raised barrier arm & housing
    add_box_to_bm(bm, -3.2, 11.0, 0.55, 0.32, 0.32, 1.1, 0.0, mats["plinth"])
    add_box_to_bm(bm, -3.2, 11.0, 3.40, 0.10, 0.10, 4.6, 0.0, mats["white"])

    # Rotate outward West (pi + 0.1573 rad)
    ang = math.pi + math.atan2(0.1586, 1.0)
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(ang, 4, "Z"), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"gate-east_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"gate-east_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def render_gate_cycles_preview(obj: bpy.types.Object, out_png: Path, cam_offset: tuple[float, float, float]) -> None:
    """Render an authentic Blender Cycles preview of a gate for visual inspection."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.filepath = str(out_png)
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -2.2

    world = scene.world or bpy.data.worlds.new("GatePreviewWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"
    sky.sun_elevation = math.radians(38)
    sky.sun_rotation = math.radians(40)
    bg.inputs["Strength"].default_value = 0.85
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Ground plane
    bpy.ops.mesh.primitive_plane_add(size=90, location=(0, 0, -0.02))
    ground = bpy.context.active_object
    gmat = bpy.data.materials.new("PreviewAsphalt")
    gmat.use_nodes = True
    gmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.05, 0.055, 0.065, 1.0)
    ground.data.materials.append(gmat)

    # Camera looking at gate center (0, 0, 3.6)
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 35
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = Vector(cam_offset)
    direction = Vector((0.0, 0.0, 3.6)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    out_png.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.render.render(write_still=True)


SECONDARY_GATE_SPECS: dict[str, dict] = {
    "gate-life": {"width": 9.0, "dirX": 0.16, "dirZ": 1.0, "kind": "side", "sign": "sign_gate_life"},
    "gate-east-south": {"width": 10.0, "dirX": 0.938, "dirZ": -0.346, "kind": "side", "sign": "sign_gate_east_south"},
    "gate-east-s": {"width": 8.0, "dirX": 0.1586, "dirZ": 1.0, "kind": "side", "sign": "sign_gate_east_s"},
    "gate-east-n": {"width": 7.0, "dirX": 0.1586, "dirZ": 1.0, "kind": "pedestrian", "sign": "sign_gate_east_n"},
    "gate-west-ne": {"width": 7.0, "dirX": 0.131, "dirZ": 1.0, "kind": "pedestrian", "sign": "sign_gate_west_ne"},
    "gate-hospital": {"width": 9.0, "dirX": 0.15, "dirZ": 1.0, "kind": "pedestrian", "sign": "sign_gate_hospital"},
}


def build_secondary_gate(
    bid: str,
    mat_map: dict[str, bpy.types.Material],
    detail_level: str = "lod0",
) -> bpy.types.Object:
    """
    Build all 6 secondary/student-living gates (photos 62207 & 62196):
    brick/stone piers with pillar lamps, wrought-iron gate panels, tiled guardhouse
    with curved blue translucent awning, barrier boom, and crisp signboard beam.
    """
    spec = SECONDARY_GATE_SPECS[bid]
    w = float(spec["width"])
    is_ped = spec["kind"] == "pedestrian"

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "brick": idx("red_brick"),
        "stone": idx("travertine_stone"),
        "plinth": idx("dark_concrete"),
        "iron": idx("dark_wood"),
        "glass": idx("window_glass"),
        "white": idx("cream_plaster"),
        "blue": idx("blue_awning"),
        "sign": idx(spec["sign"]),
    }

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    pier_w = 0.72 if is_ped else 1.10
    pier_h = 3.15 if is_ped else 4.05
    half_span = w * 0.5 + pier_w * 0.35

    # 1. Twin brick & stone piers + pillar-top globe lamps
    for side in (-1.0, 1.0):
        px = side * half_span
        add_box_to_bm(bm, px, 0.0, (pier_h - 0.3) * 0.5, pier_w, pier_w, pier_h - 0.3, 0.0, mats["brick"])
        add_box_to_bm(bm, px, 0.0, 0.16, pier_w + 0.16, pier_w + 0.16, 0.32, 0.0, mats["plinth"])
        add_box_to_bm(bm, px, 0.0, pier_h - 0.15, pier_w + 0.24, pier_w + 0.24, 0.30, 0.0, mats["stone"])
        if detail_level != "lod2":
            add_box_to_bm(bm, px, 0.0, pier_h + 0.12, 0.16, 0.16, 0.24, 0.0, mats["iron"])
            add_box_to_bm(bm, px, 0.0, pier_h + 0.36, 0.34, 0.34, 0.28, 0.0, mats["glass"])

    # 2. Overhead lintel beam & double-sided calligraphy signboard
    beam_h = 0.52 if is_ped else 0.72
    beam_z = pier_h - beam_h * 0.5 - 0.06
    beam_w = w + pier_w * 2.0 + 0.5
    add_box_to_bm(bm, 0.0, 0.0, beam_z, beam_w, 0.58, beam_h, 0.0, mats["stone"])
    add_box_to_bm(bm, 0.0, 0.0, beam_z + beam_h * 0.5 + 0.07, beam_w + 0.22, 0.70, 0.14, 0.0, mats["plinth"])

    if detail_level != "lod2":
        sw = min(beam_w * 0.68, 5.4)
        sh = beam_h * 0.82
        uv_lay = bm.loops.layers.uv.verify()
        for facing in (1.0, -1.0):
            yy = facing * 0.31
            hw, hh = sw * 0.5, sh * 0.5
            if facing > 0:
                vs = [
                    bm.verts.new((-hw, yy, beam_z - hh)),
                    bm.verts.new((hw, yy, beam_z - hh)),
                    bm.verts.new((hw, yy, beam_z + hh)),
                    bm.verts.new((-hw, yy, beam_z + hh)),
                ]
            else:
                vs = [
                    bm.verts.new((hw, yy, beam_z - hh)),
                    bm.verts.new((-hw, yy, beam_z - hh)),
                    bm.verts.new((-hw, yy, beam_z + hh)),
                    bm.verts.new((hw, yy, beam_z + hh)),
                ]
            f = bm.faces.new(vs)
            f.material_index = mats["sign"]
            for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
                loop[uv_lay].uv = uv

    # 3. Retracted wrought-iron gate leaves on each flank (keeping carriageway clear for A* navigation)
    if detail_level != "lod2":
        for side in (-1.0, 1.0):
            leaf_w = 1.45 if is_ped else 1.85
            lx = side * (half_span - pier_w * 0.5 - leaf_w * 0.5)
            add_box_to_bm(bm, lx, 0.0, 2.05, leaf_w, 0.08, 0.08, 0.0, mats["iron"])
            add_box_to_bm(bm, lx, 0.0, 0.28, leaf_w, 0.08, 0.08, 0.0, mats["iron"])
            n_bars = 5 if detail_level == "lod0" else 3
            for k in range(n_bars):
                bx = lx + (k / max(1, n_bars - 1) - 0.5) * (leaf_w - 0.16)
                add_box_to_bm(bm, bx, 0.0, 1.16, 0.06, 0.06, 1.82, 0.0, mats["iron"])

    # 4. Tiled guardhouse (门卫室) with curved blue translucent awning + raised barrier arm (photo 62207)
    gx = -(half_span + pier_w * 0.5 + 1.85)
    gy = -1.65
    gw, gd, gh = (2.1, 1.9, 2.45) if is_ped else (2.9, 2.5, 2.70)
    add_box_to_bm(bm, gx, gy, gh * 0.5, gw, gd, gh, 0.0, mats["stone"])
    add_box_to_bm(bm, gx, gy, 0.12, gw + 0.22, gd + 0.22, 0.24, 0.0, mats["plinth"])
    add_box_to_bm(bm, gx, gy, 1.55, gw + 0.05, gd * 0.58, 1.05, 0.0, mats["glass"])
    # Curved blue canopy over guard booth
    add_box_to_bm(bm, gx, gy, gh + 0.14, gw + 0.65, gd + 0.65, 0.12, 0.0, mats["blue"])
    add_box_to_bm(bm, gx, gy, gh + 0.24, gw + 0.20, gd * 0.55, 0.12, 0.0, mats["blue"])

    if not is_ped:
        # Raised barrier arm & housing
        bx = -(half_span - 1.2)
        by = -2.2
        add_box_to_bm(bm, bx, by, 0.55, 0.30, 0.30, 1.10, 0.0, mats["plinth"])
        add_box_to_bm(bm, bx, by, 2.85, 0.09, 0.09, 3.6, 0.0, mats["white"])

    # Rotate in Blender XY so local +X aligns with (dirX, -dirZ) from GATE_OPENINGS
    ang = math.atan2(-float(spec["dirZ"]), float(spec["dirX"]))
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(ang, 4, "Z"), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"{bid}_{detail_level}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"{bid}_{detail_level}", mesh)
    bpy.context.collection.objects.link(obj)
    return obj
