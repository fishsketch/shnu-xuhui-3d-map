"""
Headless Cycles verification renderer for P2 Pilot (yijiao + archive + local aerial context).
Run via: H:\tools\blender\blender.exe -b -P tools/blender/render_pilot_verify.py
"""
from __future__ import annotations

import math
import sys
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from tools.blender.lib.materials import get_or_create_pbr_material, load_palette_dict
from tools.blender.lib.bake_export import configure_cycles_for_bake


def aim_camera(cam_obj: bpy.types.Object, pos: tuple[float, float, float], target: tuple[float, float, float], lens: float = 32.0) -> None:
    cam_obj.location = Vector(pos)
    direction = Vector(target) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam_obj.data.lens = lens
    cam_obj.data.clip_end = 2500.0


def add_ground_plane(name: str, cx: float, cy: float, z: float, sx: float, sy: float, mat: bpy.types.Material) -> None:
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(cx, cy, z))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (sx, sy, 1.0)
    obj.data.materials.append(mat)


def add_simple_tree(x: float, y: float, scale: float, trunk_mat: bpy.types.Material, leaf_mat: bpy.types.Material) -> None:
    bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=0.22 * scale, depth=3.2 * scale, location=(x, y, 1.6 * scale))
    t = bpy.context.active_object
    t.data.materials.append(trunk_mat)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=2.6 * scale, location=(x, y, 4.4 * scale))
    c = bpy.context.active_object
    c.scale = (1.15, 1.15, 0.85)
    c.data.materials.append(leaf_mat)


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    configure_cycles_for_bake(samples=48)
    scene = bpy.context.scene
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -2.4

    # Nishita sky + afternoon sun
    world = bpy.data.worlds.new("PilotSky")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"
    sky.sun_elevation = math.radians(42.0)
    sky.sun_rotation = math.radians(215.0)
    bg.inputs["Strength"].default_value = 0.85
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Build yijiao & archive directly in Blender for Cycles verification (avoids meshopt-import limitation)
    import json
    from tools.blender.landmarks.yijiao import build_yijiao
    from tools.blender.lib.facade import build_l2_building
    from tools.blender.lib.coords import three_to_blender_poly
    from tools.blender.lib.bake_export import bake_ao_on_object

    pal = load_palette_dict()
    bld_mats = {
        "red_brick": get_or_create_pbr_material("red_brick", "red_brick", pal["shnu_red_brick"]["hex"], 0.86, 0.0, (1.0, 1.0)),
        "ochre_stucco": get_or_create_pbr_material("ochre_stucco", "ochre_stucco", pal["yijiao_ochre_stucco"]["hex"], 0.84, 0.0, (1.0, 1.0)),
        "cream_plaster": get_or_create_pbr_material("cream_plaster", "cream_plaster", pal["warm_cream_plaster"]["hex"], 0.78, 0.0, (1.0, 1.0)),
        "concrete_canopy": get_or_create_pbr_material("concrete_canopy", "concrete_canopy", pal["concrete_canopy"]["hex"], 0.82, 0.0, (0.5, 0.5)),
        "slate_tile": get_or_create_pbr_material("slate_tile", "slate_tile", pal["slate_roof_tile"]["hex"], 0.72, 0.04, (1.2, 1.2)),
        "red_gable": get_or_create_pbr_material("red_gable", "red_gable", pal["chinese_red_gable"]["hex"], 0.82, 0.0, (1.0, 1.0)),
        "plinth_stone": get_or_create_pbr_material("plinth_stone", "plinth_stone", pal["granite_plinth"]["hex"], 0.78, 0.0, (1.0, 1.0)),
        "dark_wood": get_or_create_pbr_material("dark_wood", "dark_wood", pal["window_mullion_dark"]["hex"], 0.50, 0.12, (1.0, 1.0)),
        "window_glass": get_or_create_pbr_material("window_glass", "window_glass", pal["glass_day_slate"]["hex"], 0.12, 0.22, (1.0, 1.0)),
        "sign_yijiao": get_or_create_pbr_material("sign_yijiao", None, "#4A3E38", 0.45, 0.15, single_image="sign_yijiao.png"),
    }
    yj_obj = build_yijiao(bld_mats, detail_level="lod0")
    bake_ao_on_object(yj_obj, tex_size=1024, ao_distance=4.2, samples=16)

    osm_data = json.loads((ROOT / "src" / "data" / "osmCampus.json").read_text(encoding="utf-8"))
    arch_data = next(b for b in osm_data["buildings"] if b["id"] == "archive")
    arch_poly = three_to_blender_poly(arch_data["polygon"], arch_data["center"])
    arch_obj = build_l2_building("archive_lod0", arch_poly, 3, 3.65, "hip-slate", bld_mats, 3.8, "lod0")
    bake_ao_on_object(arch_obj, tex_size=512, ao_distance=4.2, samples=16)
    arch_obj.location.x = arch_data["center"][0] - (-148.5)
    arch_obj.location.y = -(arch_data["center"][1] - (-27.63))

    # Re-apply Nishita sky world after bake_ao_on_object updated world AO settings
    scene.world = world
    scene.cycles.samples = 48
    mat_grass = get_or_create_pbr_material("ctx_grass", "ground_grass", pal["campus_lawn"]["hex"], 0.92, 0.0, (25.0, 25.0))
    mat_conc = get_or_create_pbr_material("ctx_conc", "concrete_canopy", pal["concrete_canopy"]["hex"], 0.84, 0.0, (12.0, 12.0))
    mat_asph = get_or_create_pbr_material("ctx_asph", "ground_asphalt", pal["asphalt_road"]["hex"], 0.88, 0.0, (16.0, 16.0))
    mat_track = get_or_create_pbr_material("ctx_track", "ground_track_red", pal["track_terracotta"]["hex"], 0.84, 0.0, (12.0, 12.0))
    mat_leaf = get_or_create_pbr_material("ctx_leaf", None, pal["camphor_foliage"]["hex"], 0.85, 0.0)
    mat_trunk = get_or_create_pbr_material("ctx_trunk", None, "#6B5E52", 0.90, 0.0)

    # Local campus ground context
    add_ground_plane("GroundGrass", -10.0, 0.0, -0.02, 360.0, 280.0, mat_grass)
    add_ground_plane("YijiaoPlaza", 8.0, -23.0, 0.01, 110.0, 14.0, mat_conc)
    add_ground_plane("XuesiRoad", 0.0, -34.0, 0.03, 280.0, 8.5, mat_asph)
    add_ground_plane("TrackNorth", 0.0, -78.0, 0.02, 110.0, 72.0, mat_track)
    add_ground_plane("TrackInfield", 0.0, -78.0, 0.04, 72.0, 44.0, mat_grass)

    # Sparse representative plane trees along XueSi Road (leaving central portico clear)
    for tx in (-48, -36, -24, 28, 40, 52):
        add_simple_tree(tx, -28.0, 1.05, mat_trunk, mat_leaf)

    cam_data = bpy.data.cameras.new("VerifyCam")
    cam_obj = bpy.data.objects.new("VerifyCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    out_dir = ROOT / "docs" / "pilot"
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. Front street view matching official photo 63541 / v2-yijiao
    aim_camera(cam_obj, (36.0, -64.0, 14.0), (5.0, -8.0, 8.5), lens=34.0)
    scene.render.filepath = str(out_dir / "blender-yijiao-front.png")
    bpy.ops.render.render(write_still=True)

    # 2. 45° oblique drone aerial view over Yijiao + Archive + Track
    aim_camera(cam_obj, (32.0, -115.0, 95.0), (-18.0, -5.0, 6.0), lens=30.0)
    scene.render.filepath = str(out_dir / "blender-yijiao-aerial-45.png")
    bpy.ops.render.render(write_still=True)

    # 3. Top-down aerial orthographic check
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 185.0
    aim_camera(cam_obj, (-20.0, -12.0, 160.0), (-20.0, -12.0, 0.0))
    scene.render.filepath = str(out_dir / "blender-yijiao-topdown.png")
    bpy.ops.render.render(write_still=True)

    print("Rendered pilot verification images to docs/pilot/")


if __name__ == "__main__":
    main()
