"""Procedural 3D architectural facade grammar for Blender (L2 & L1 shared components)."""
from __future__ import annotations

import math
from typing import Sequence
import bpy
import bmesh
from mathutils import Matrix, Vector

from .coords import Pt2, ensure_ccw


def create_mesh_object(name: str, bm: bmesh.types.BMesh, mat: bpy.types.Material | None = None) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def add_box_to_bm(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    cz: float,
    sx: float,
    sy: float,
    sz: float,
    rot_z: float = 0.0,
    mat_index: int = 0,
) -> None:
    """Add an oriented box centered at (cx, cy, cz) with full dimensions (sx, sy, sz)."""
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    ca, sa = math.cos(rot_z), math.sin(rot_z)
    corners = (
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
        (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
    )
    vs = [bm.verts.new((cx + x * ca - y * sa, cy + x * sa + y * ca, cz + z)) for x, y, z in corners]
    for quad in (
        (vs[3], vs[2], vs[1], vs[0]),
        (vs[4], vs[5], vs[6], vs[7]),
        (vs[0], vs[1], vs[5], vs[4]),
        (vs[1], vs[2], vs[6], vs[5]),
        (vs[2], vs[3], vs[7], vs[6]),
        (vs[3], vs[0], vs[4], vs[7]),
    ):
        f = bm.faces.new(quad)
        f.material_index = mat_index


def extrude_polygon_to_bm(
    bm: bmesh.types.BMesh,
    poly_xy: Sequence[Pt2],
    z_bottom: float,
    z_top: float,
    mat_index: int = 0,
) -> None:
    """Extrude a CCW 2D polygon cleanly from z_bottom to z_top."""
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    if n < 3 or z_top <= z_bottom:
        return
    bot_verts = [bm.verts.new((x, y, z_bottom)) for x, y in pts]
    top_verts = [bm.verts.new((x, y, z_top)) for x, y in pts]

    # Bottom face (reverse order for -Z normal)
    try:
        f_bot = bm.faces.new(list(reversed(bot_verts)))
        f_bot.material_index = mat_index
    except ValueError:
        pass

    # Top face (+Z normal)
    try:
        f_top = bm.faces.new(top_verts)
        f_top.material_index = mat_index
    except ValueError:
        pass

    # Side walls
    for i in range(n):
        j = (i + 1) % n
        try:
            f_side = bm.faces.new([bot_verts[i], bot_verts[j], top_verts[j], top_verts[i]])
            f_side.material_index = mat_index
        except ValueError:
            pass


def offset_poly_simple(poly_xy: Sequence[Pt2], dist: float) -> list[Pt2]:
    """Simple mitered outward offset for CCW 2D polygon."""
    pts = ensure_ccw(poly_xy)
    n = len(pts)
    out: list[Pt2] = []
    for i in range(n):
        p_prev = pts[(i - 1) % n]
        p_curr = pts[i]
        p_next = pts[(i + 1) % n]
        e1x, e1y = p_curr[0] - p_prev[0], p_curr[1] - p_prev[1]
        e2x, e2y = p_next[0] - p_curr[0], p_next[1] - p_curr[1]
        l1 = math.hypot(e1x, e1y) or 1.0
        l2 = math.hypot(e2x, e2y) or 1.0
        # Outward normals for CCW polygon: (dy, -dx)
        n1x, n1y = e1y / l1, -e1x / l1
        n2x, n2y = e2y / l2, -e2x / l2
        bx, by = n1x + n2x, n1y + n2y
        bl = math.hypot(bx, by)
        if bl < 1e-4:
            out.append((p_curr[0] + n1x * dist, p_curr[1] + n1y * dist))
        else:
            bx /= bl
            by /= bl
            dot = max(0.35, n1x * bx + n1y * by)
            scale = min(abs(dist) * 2.2, abs(dist) / dot) * (1.0 if dist >= 0 else -1.0)
            out.append((p_curr[0] + bx * scale, p_curr[1] + by * scale))
    return out


class Facade:
    """Local wall frame. u runs from left to right, v projects out from a CCW edge."""

    def __init__(self, bm, a: Pt2, b: Pt2, materials: dict[str, int], detail: str):
        self.bm, self.materials, self.detail = bm, materials, detail
        self.length = math.dist(a, b)
        self.x, self.y = (a[0]+b[0])/2, (a[1]+b[1])/2
        self.ux, self.uy = (b[0]-a[0])/self.length, (b[1]-a[1])/self.length
        self.angle = math.atan2(self.uy, self.ux)

    def xy(self, u, v):
        return self.x+u*self.ux+v*self.uy, self.y+u*self.uy-v*self.ux

    def box(self, key, u, v, z, width, depth, height):
        add_box_to_bm(self.bm, *self.xy(u,v), z, width, depth, height, self.angle, self.materials[key])

    def _loop(self, u, v, z, w, h):
        return [self.bm.verts.new((*self.xy(u+du*w/2,v),z+dz*h/2))
                for du,dz in ((-1,-1),(1,-1),(1,1),(-1,1))]

    def panel(self, key, u, v, z, w, h):
        face = self.bm.faces.new(self._loop(u,v,z,w,h))
        face.material_index = self.materials[key]
        return face

    def sign(self, u, v, z, w, h):
        uv = self.bm.loops.layers.uv.verify()
        face = self.panel("sign",u,v,z,w,h)
        for loop, coords in zip(face.loops, ((0,0),(1,0),(1,1),(0,1))):
            loop[uv].uv = coords

    def window(self, u, z, width, height, *, lights=3, frame="mullion", glass="glass",
               v=0, sill=True, transom=True):
        """Four-sided reveal with no solid back plate. Glass remains visible at every LOD."""
        if self.detail == "lod2":
            self.panel(glass,u,v+0.065,z,width,height)
            return
        fine = self.detail == "lod0"
        w, h = width-0.16, height-0.16
        pane = self._loop(u,v+0.064,z,w,h)
        self.bm.faces.new(pane).material_index = self.materials[glass]
        outer = self._loop(u,v+0.012,z,width,height)
        # Join the perimeter rings only. A single sloped bevel suffices at intermediate zoom.
        rings = [outer]
        if fine:
            rings.append(self._loop(u,v+0.18,z,width-0.025,height-0.025))
        rings.append(pane)
        for a,b in zip(rings,rings[1:]):
            for j in range(4):
                face = self.bm.faces.new([a[j-1],a[j],b[j],b[j-1]])
                face.material_index = self.materials[frame]
        if fine:
            for j in range(1,lights):
                self.panel(frame,u+w*(j/lights-0.5),v+0.111,z,0.062,h)
            if transom:
                self.panel(frame,u,v+0.145,z+h*0.19,w,0.066)
            if sill:
                self.box("trim",u,v+0.117,z-height/2-0.048,width+0.17,0.245,0.097)

    def ribbon(self, u, z, w, h, *, pitch=1.4, frame="trim", glass="glass", v=0):
        """Continuous glazing with a projecting head, sill and slim vertical mullions."""
        self.panel(glass,u,v+0.058,z,w,h)
        if self.detail == "lod2":
            return
        for sign in (-1,1):
            self.box(frame,u,v+0.115,z+sign*(h/2+0.025),w+0.15,0.23,0.11)
        fine = self.detail == "lod0"
        bays = max(1,round(w/pitch))
        for k in range(0,bays+1,1 if fine else 2):
            self.panel(frame,u+w*(k/bays-0.5),v+0.108,z,0.069 if fine else 0.09,h)
        if not fine and bays % 2:
            self.panel(frame,u+w/2,v+0.108,z,0.09,h)
        if fine:
            self.panel(frame,u,v+0.142,z+h*0.22,w,0.068)


def add_wall_bay_detail(
    bm: bmesh.types.BMesh,
    p0: Pt2,
    p1: Pt2,
    z_base: float,
    levels: int,
    floor_h: float,
    bay_w: float,
    mats: dict[str, int],
    spandrel_mat: str = "ochre_stucco",
    ground_brick: bool = True,
    detail_level: str = "lod0",
) -> None:
    """Populate a CCW wall edge with pilasters, framed windows and spandrel panels."""
    if math.dist(p0,p1) < 3.2:
        return
    wall = Facade(bm,p0,p1,mats,detail_level)
    n_bays = max(1,round((wall.length-0.8)/bay_w))
    bay = (wall.length-0.6)/n_bays
    total_h = levels*floor_h
    if detail_level != "lod2":
        for i in range(n_bays+1):
            w = 0.38 if i in (0,n_bays) else 0.30
            wall.box("wall",(i-n_bays/2)*bay,0.06,z_base+total_h/2,w,0.16,total_h)
    win_w = max(0.9,bay*0.64)
    for lv in range(levels):
        bottom = z_base+lv*floor_h
        h = floor_h*(0.54 if lv else 0.56)
        sill = bottom+(1.05 if lv else 0.95)
        for i in range(n_bays):
            u = (i+0.5-n_bays/2)*bay
            if lv and spandrel_mat in mats and mats[spandrel_mat] != mats["wall"]:
                wall.panel(spandrel_mat,u,0.065,bottom+0.51,win_w+0.06,0.90)
            elif not lv and ground_brick and detail_level=="lod0":
                wall.panel("wall",u,0.05,bottom+0.45,win_w+0.04,0.84)
            wall.window(u,sill+h/2,win_w,h)

    wall.box("trim",0,0.14,z_base+total_h-0.16,wall.length+0.25,0.30,0.32)


def build_l2_building(
    name: str,
    poly_xy: Sequence[Pt2],
    levels: int,
    floor_h: float,
    roof_type: str,
    mat_map: dict[str, bpy.types.Material],
    bay_w: float = 3.8,
    detail_level: str = "lod0",
    wall_mat: str = "red_brick",
    spandrel_mat: str = "ochre_stucco",
    trim_mat: str = "cream_plaster",
) -> bpy.types.Object:
    """Build a complete L2 procedural building from footprint polygon with 3D facade & roof."""
    from .roof import build_flat_roof_into_bm, build_hip_roof_from_poly_into_bm

    pts = ensure_ccw(poly_xy)
    plinth_h = 0.75
    wall_top = plinth_h + levels * floor_h

    mat_list: list[bpy.types.Material] = []
    mat_idx: dict[str, int] = {}

    def idx(key: str) -> int:
        if key not in mat_idx:
            mat_idx[key] = len(mat_list)
            mat_list.append(mat_map[key])
        return mat_idx[key]

    mats = {
        "plinth": idx("plinth_stone"),
        "wall": idx(wall_mat),
        "spandrel": idx(spandrel_mat),
        "trim": idx(trim_mat),
        "mullion": idx("dark_wood"),
        "glass": idx("window_glass"),
        "roof_slate": idx("slate_tile"),
        "roof_flat": idx("concrete_canopy"),
    }

    bm = bmesh.new()

    # 1. Granite plinth
    plinth_poly = offset_poly_simple(pts, 0.18)
    extrude_polygon_to_bm(bm, plinth_poly, 0.0, plinth_h, mats["plinth"])

    # 2. Main structural shell (slightly inset so 3D bays sit cleanly proud)
    extrude_polygon_to_bm(bm, pts, plinth_h, wall_top, mats["wall"])

    # 3. 3D Facade bays on each exterior wall
    n = len(pts)
    for i in range(n):
        add_wall_bay_detail(
            bm,
            pts[i],
            pts[(i + 1) % n],
            plinth_h,
            levels,
            floor_h,
            bay_w,
            mats,
            spandrel_mat="spandrel",
            detail_level=detail_level,
        )

    # 4. Roof
    if roof_type in ("hip-slate", "hip-red"):
        build_hip_roof_from_poly_into_bm(
            bm,
            pts,
            wall_top,
            slope_rad=math.radians(26.0),
            overhang=0.65,
            roof_mat_idx=mats["roof_slate"],
            trim_mat_idx=mats["trim"],
            fascia_mat_idx=mats["mullion"],
            detail_level=detail_level,
        )
    else:
        build_flat_roof_into_bm(
            bm,
            pts,
            wall_top,
            parapet_mat_idx=mats["trim"],
            deck_mat_idx=mats["roof_flat"],
            prop_mat_idx=mats["roof_flat"],
            detail_level=detail_level,
        )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    for m in mat_list:
        mesh.materials.append(m)

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj
