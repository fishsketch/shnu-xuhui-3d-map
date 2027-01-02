"""Cycles AO baking + multi-LOD GLB export for Blender 4.2."""
from __future__ import annotations

from pathlib import Path
import bpy

from .materials import apply_box_uv_meters, attach_baked_ao


def configure_cycles_for_bake(samples: int = 24) -> str:
    """Configure Cycles using OPTIX/CUDA GPU if available, safely falling back to CPU."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.bake_type = "AO"

    prefs = bpy.context.preferences.addons.get("cycles")
    backend = "CPU"
    if prefs:
        cprefs = prefs.preferences
        for dev_type in ("OPTIX", "CUDA"):
            try:
                cprefs.compute_device_type = dev_type
                cprefs.get_devices()
                gpus = [d for d in cprefs.devices if d.type == dev_type]
                if gpus:
                    for d in cprefs.devices:
                        d.use = (d.type in (dev_type, "CPU")) if dev_type == "CUDA" else (d.type == dev_type)
                    scene.cycles.device = "GPU"
                    backend = dev_type
                    break
            except Exception:
                continue
    if backend == "CPU":
        scene.cycles.device = "CPU"
    return backend


def bake_ao_on_object(
    obj: bpy.types.Object,
    tex_size: int = 1024,
    ao_distance: float = 4.5,
    samples: int = 24,
) -> bpy.types.Image:
    """
    Create UV2 ('AO_UV') via Smart UV Project, bake Cycles AO into a single image,
    and attach it to every material slot on the object.
    """
    configure_cycles_for_bake(samples=samples)
    scene = bpy.context.scene
    scene.world = scene.world or bpy.data.worlds.new("BakeWorld")
    scene.world.light_settings.distance = ao_distance

    # Ensure primary box UVs exist first
    apply_box_uv_meters(obj, meters_per_tile=2.4)

    me = obj.data
    ao_uv = me.uv_layers.get("AO_UV") or me.uv_layers.new(name="AO_UV")
    me.uv_layers.active = ao_uv
    ao_uv.active_render = True

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.018)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Restore primary UVMap as active & active_render for albedo/roughness/normal sampling
    if "UVMap" in me.uv_layers:
        me.uv_layers.active = me.uv_layers["UVMap"]
        me.uv_layers["UVMap"].active_render = True

    img_name = f"{obj.name}_ao"
    if img_name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[img_name])
    ao_img = bpy.data.images.new(img_name, width=tex_size, height=tex_size, alpha=False)
    ao_img.colorspace_settings.name = "Non-Color"

    # Temporarily detach image refs on sign_* materials so Cycles AO bake
    # never treats sign_*.png as a bake target, then restore right after bake.
    saved_sign_images: list[tuple[bpy.types.Node, bpy.types.Image]] = []
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nodes = mat.node_tree.nodes
        for n in nodes:
            n.select = False
        if mat.name.startswith("sign_"):
            nodes.active = None
            for n in nodes:
                if n.type == "TEX_IMAGE" and n.image is not None:
                    saved_sign_images.append((n, n.image))
                    n.image = None

    # Temporarily place an active target Image Texture node in each non-sign material for Cycles bake
    temp_nodes: list[tuple[bpy.types.Material, bpy.types.Node]] = []
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes or mat.name.startswith("sign_"):
            continue
        nodes = mat.node_tree.nodes
        bake_node = nodes.new("ShaderNodeTexImage")
        bake_node.image = ao_img
        bake_node.select = True
        nodes.active = bake_node
        temp_nodes.append((mat, bake_node))

    bpy.ops.object.bake(type="AO", uv_layer="AO_UV", margin=4, use_clear=True)

    for node, img in saved_sign_images:
        node.image = img

    # Remove temporary bake target nodes and wire final AO into materials
    for mat, bake_node in temp_nodes:
        mat.node_tree.nodes.remove(bake_node)
        attach_baked_ao(mat, ao_img, uv_layer_name="AO_UV", blend_factor=0.30)

    # Pack AO image so glTF exporter embeds it cleanly
    ao_img.pack()
    return ao_img


def export_object_glb(obj: bpy.types.Object, out_path: Path) -> int:
    """Export a single Blender object to GLB (+Y up, meters) and return triangle count."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    # Ensure primary box UVs exist and validate mesh topology
    me = obj.data
    if not me.uv_layers:
        apply_box_uv_meters(obj, meters_per_tile=2.4)
    me.validate(verbose=False)
    me.calc_loop_triangles()
    tri_count = len(me.loop_triangles)

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=82,
    )
    return tri_count
