"""PBR material & UV helpers for Blender 4.2 + Cycles AO + glTF export."""
from __future__ import annotations

import json
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[3]
PALETTE_PATH = ROOT / "art" / "palette.json"
TEX_DIR = ROOT / "assets-src" / "textures"

_IMAGE_CACHE: dict[str, bpy.types.Image] = {}


def load_palette_dict() -> dict[str, dict]:
    data = json.loads(PALETTE_PATH.read_text(encoding="utf-8"))
    out: dict[str, dict] = {}
    for item in data.get("palette", []):
        out[item["id"]] = item
    for k, item in data.get("groundAndContext", {}).items():
        out[k] = item
    return out


def _get_image(path: Path, colorspace: str = "sRGB") -> bpy.types.Image | None:
    if not path.exists():
        return None
    key = f"{path}|{colorspace}"
    if key in _IMAGE_CACHE:
        cached = _IMAGE_CACHE[key]
        try:
            if cached.name in bpy.data.images:
                return cached
        except ReferenceError:
            pass
        _IMAGE_CACHE.pop(key, None)
    img = bpy.data.images.load(str(path), check_existing=True)
    img.colorspace_settings.name = colorspace
    _IMAGE_CACHE[key] = img
    return img


def get_or_create_pbr_material(
    mat_name: str,
    tex_prefix: str | None = None,
    fallback_hex: str = "#B65E45",
    roughness: float = 0.80,
    metallic: float = 0.0,
    uv_scale: tuple[float, float] = (1.0, 1.0),
    single_image: str | None = None,
) -> bpy.types.Material:
    """Create a Blender 4.2 Principled BSDF material with optional local PBR maps."""
    if mat_name in bpy.data.materials:
        return bpy.data.materials[mat_name]

    mat = bpy.data.materials.new(name=mat_name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (250, 0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.35
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # Fallback hex color
    hx = fallback_hex.lstrip("#")
    r, g, b = [pow(int(hx[i:i + 2], 16) / 255.0, 2.2) for i in (0, 2, 4)]
    bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)

    if single_image is not None:
        img = _get_image(TEX_DIR / single_image, "sRGB")
        if img:
            uv_s = nodes.new("ShaderNodeUVMap")
            uv_s.uv_map = "UVMap"
            uv_s.location = (-580, 180)
            tex = nodes.new("ShaderNodeTexImage")
            tex.image = img
            tex.location = (-350, 180)
            links.new(uv_s.outputs["UV"], tex.inputs["Vector"])
            links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        return mat

    if tex_prefix is None:
        return mat

    uv_node = nodes.new("ShaderNodeTexCoord")
    uv_node.location = (-950, 0)
    mapping = nodes.new("ShaderNodeMapping")
    mapping.location = (-740, 0)
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])

    albedo_img = _get_image(TEX_DIR / f"{tex_prefix}_albedo.png", "sRGB")
    if albedo_img:
        tex_a = nodes.new("ShaderNodeTexImage")
        tex_a.image = albedo_img
        tex_a.location = (-420, 260)
        links.new(mapping.outputs["Vector"], tex_a.inputs["Vector"])
        links.new(tex_a.outputs["Color"], bsdf.inputs["Base Color"])

    rough_img = _get_image(TEX_DIR / f"{tex_prefix}_roughness.png", "Non-Color")
    if rough_img:
        tex_r = nodes.new("ShaderNodeTexImage")
        tex_r.image = rough_img
        tex_r.location = (-420, -20)
        links.new(mapping.outputs["Vector"], tex_r.inputs["Vector"])
        links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    norm_img = _get_image(TEX_DIR / f"{tex_prefix}_normal.png", "Non-Color")
    if norm_img:
        tex_n = nodes.new("ShaderNodeTexImage")
        tex_n.image = norm_img
        tex_n.location = (-420, -300)
        links.new(mapping.outputs["Vector"], tex_n.inputs["Vector"])
        nmap = nodes.new("ShaderNodeNormalMap")
        nmap.location = (-100, -280)
        nmap.inputs["Strength"].default_value = 0.75
        links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def attach_baked_ao(mat: bpy.types.Material, ao_image: bpy.types.Image, uv_layer_name: str = "AO_UV", blend_factor: float = 0.28) -> None:
    """Attach UV2 baked AO both to glTF Occlusion output (for Three.js aoMap) and Base Color multiply."""
    if not mat.use_nodes:
        return
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links

    bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        return

    # Avoid duplicating AO wiring if called multiple times on a shared material
    if any(n.name == "AO_IMAGE_NODE" for n in nodes):
        return

    uv_node = nodes.new("ShaderNodeUVMap")
    uv_node.uv_map = uv_layer_name
    uv_node.location = (-550, 520)

    ao_tex = nodes.new("ShaderNodeTexImage")
    ao_tex.name = "AO_IMAGE_NODE"
    ao_tex.image = ao_image
    ao_tex.location = (-320, 520)
    links.new(uv_node.outputs["UV"], ao_tex.inputs["Vector"])

    # Mix AO into Base Color for immediate Cycles/viewport contrast
    base_inp = bsdf.inputs["Base Color"]
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = blend_factor
    mix.location = (20, 320)

    if base_inp.is_linked:
        orig_socket = base_inp.links[0].from_socket
        links.remove(base_inp.links[0])
        links.new(orig_socket, mix.inputs[6])  # Color A
    else:
        mix.inputs[6].default_value = base_inp.default_value

    links.new(ao_tex.outputs["Color"], mix.inputs[7])  # Color B
    links.new(mix.outputs[2], base_inp)

    # Also add glTF Material Output node if available in Blender 4.2 glTF exporter
    try:
        gltf_out = nodes.new("ShaderNodeGroup")
        gltf_out.name = "glTF Material Output"
        # Blender 4.2 glTF exporter recognizes a group named "glTF Material Output" with "Occlusion" input
        ng = bpy.data.node_groups.get("glTF Material Output")
        if ng is None:
            ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
            ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        gltf_out.node_tree = ng
        gltf_out.location = (250, 480)
        links.new(ao_tex.outputs["Color"], gltf_out.inputs["Occlusion"])
    except Exception:
        pass


def apply_box_uv_meters(obj: bpy.types.Object, meters_per_tile: float = 2.4) -> None:
    """Assign clean world-space triplanar/box UV coordinates scaled to meters_per_tile."""
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    else:
        me.uv_layers[0].name = "UVMap"
    uv_layer = me.uv_layers.active.data

    bm = bmesh.new()
    bm.from_mesh(me)
    uv_lay = bm.loops.layers.uv.verify()
    inv = 1.0 / max(0.05, meters_per_tile)

    for face in bm.faces:
        mat = me.materials[face.material_index] if face.material_index < len(me.materials) else None
        if mat and mat.name.startswith("sign_"):
            continue
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                # Top/bottom face: project XY
                loop[uv_lay].uv = (co.x * inv, co.y * inv)
            elif ax >= ay:
                # East/West wall: project Y, Z
                loop[uv_lay].uv = (co.y * inv, co.z * inv)
            else:
                # North/South wall: project X, Z
                loop[uv_lay].uv = (co.x * inv, co.z * inv)

    bm.to_mesh(me)
    bm.free()
    me.update()


def _add_sign_materials(out: dict[str, bpy.types.Material]) -> None:
    sign_specs = [
        ("sign_yijiao", "#4A3E38", "sign_yijiao.png"),
        ("sign_wenyuan", "#8F3F34", "sign_wenyuan.png"),
        ("sign_xiafei", "#7A2D23", "sign_xiafei.png"),
        ("sign_concert", "#3E3632", "sign_concert.png"),
        ("sign_jiaoyuan", "#E9E3D5", "sign_jiaoyuan.png"),
        ("sign_lib_main", "#D2CDC2", "sign_lib_main.png"),
        ("sign_lib_old", "#3B3F45", "sign_lib_old.png"),
        ("sign_no5", "#8F3F34", "sign_no5.png"),
        ("sign_ball_gym", "#E8E3D8", "sign_ball_gym.png"),
        ("sign_west_conf", "#4A3F3B", "sign_west_conf.png"),
        ("sign_admin", "#4A3F3B", "sign_admin.png"),
        ("sign_gate_west", "#2A2826", "sign_gate_west.png"),
        ("sign_gate_east", "#EFE8DA", "sign_gate_east.png"),
        ("sign_erjiao", "#7A2D24", "sign_erjiao.png"),
        ("sign_wujiao", "#3A3430", "sign_wujiao.png"),
        ("sign_wujiao_tourism", "#76261E", "sign_wujiao_tourism.png"),
        ("sign_liujiao", "#802E24", "sign_liujiao.png"),
        ("sign_math_east", "#7A2D24", "sign_math_east.png"),
        ("sign_math_bldg", "#7A2D24", "sign_math_bldg.png"),
        ("sign_tihua", "#383A40", "sign_tihua.png"),
        ("sign_xiangzhang", "#8E3628", "sign_xiangzhang.png"),
        ("sign_badminton", "#2E3844", "sign_badminton.png"),
        ("sign_sanjiao", "#843026", "sign_sanjiao.png"),
        ("sign_sijiao", "#3A3632", "sign_sijiao.png"),
        ("sign_ziweiyuan", "#8A2E26", "sign_ziweiyuan.png"),
        ("sign_foreign_n", "#7A2D24", "sign_foreign_n.png"),
        ("sign_foreign_s", "#7A2D24", "sign_foreign_s.png"),
        ("sign_lib_arts", "#7E2E26", "sign_lib_arts.png"),
        ("sign_gate_life", "#2B3038", "sign_gate_life.png"),
        ("sign_gate_east_south", "#8B2D24", "sign_gate_east_south.png"),
        ("sign_gate_east_n", "#2B3038", "sign_gate_east_n.png"),
        ("sign_gate_east_s", "#2B3038", "sign_gate_east_s.png"),
        ("sign_gate_west_ne", "#2B3038", "sign_gate_west_ne.png"),
        ("sign_gate_hospital", "#2B3038", "sign_gate_hospital.png"),
    ]
    for mat_name, hx, img in sign_specs:
        out[mat_name] = get_or_create_pbr_material(mat_name, None, hx, 0.45, 0.15, single_image=img)


def create_campus_materials(pal: dict[str, dict]) -> dict[str, bpy.types.Material]:
    """Create the shared palette-calibrated Blender PBR material dictionary."""
    out = {
        "red_brick": get_or_create_pbr_material("red_brick", "red_brick", pal["shnu_red_brick"]["hex"], 0.86, 0.0, (1.0, 1.0)),
        "ochre_stucco": get_or_create_pbr_material("ochre_stucco", "ochre_stucco", pal["yijiao_ochre_stucco"]["hex"], 0.84, 0.0, (1.0, 1.0)),
        "cream_plaster": get_or_create_pbr_material("cream_plaster", "cream_plaster", pal["warm_cream_plaster"]["hex"], 0.78, 0.0, (1.0, 1.0)),
        "concrete_canopy": get_or_create_pbr_material("concrete_canopy", "concrete_canopy", pal["concrete_canopy"]["hex"], 0.82, 0.0, (0.5, 0.5)),
        "slate_tile": get_or_create_pbr_material("slate_tile", "slate_tile", pal["slate_roof_tile"]["hex"], 0.72, 0.04, (1.2, 1.2)),
        "red_gable": get_or_create_pbr_material("red_gable", "red_gable", pal["chinese_red_gable"]["hex"], 0.82, 0.0, (1.0, 1.0)),
        "wenyuan_terracotta": get_or_create_pbr_material("wenyuan_terracotta", "wenyuan_terracotta", pal["wenyuan_terracotta"]["hex"], 0.76, 0.0, (1.0, 1.0)),
        "xiafei_rust_clad": get_or_create_pbr_material("xiafei_rust_clad", "xiafei_rust_clad", pal["xiafei_rust_clad"]["hex"], 0.68, 0.05, (0.8, 0.8)),
        "sandstone_tower": get_or_create_pbr_material("sandstone_tower", "sandstone_tower", pal["sandstone_tower"]["hex"], 0.76, 0.0, (1.0, 1.0)),
        "travertine_stone": get_or_create_pbr_material("travertine_stone", "travertine_stone", pal["travertine_stone"]["hex"], 0.74, 0.0, (0.8, 0.8)),
        "dark_concrete": get_or_create_pbr_material("dark_concrete", "dark_concrete", "#5E6166", 0.82, 0.02, (0.8, 0.8)),
        "plinth_stone": get_or_create_pbr_material("plinth_stone", "plinth_stone", pal["granite_plinth"]["hex"], 0.78, 0.0, (1.0, 1.0)),
        "dark_wood": get_or_create_pbr_material("dark_wood", "dark_wood", pal["window_mullion_dark"]["hex"], 0.50, 0.12, (1.0, 1.0)),
        "window_glass": get_or_create_pbr_material("window_glass", "window_glass", pal["glass_day_slate"]["hex"], 0.12, 0.22, (1.0, 1.0)),
        "dark_brown_granite": get_or_create_pbr_material("dark_brown_granite", "dark_brown_granite", "#574A45", 0.52, 0.04, (0.8, 0.8)),
        "frosted_glass": get_or_create_pbr_material("frosted_glass", "frosted_glass", "#D8E6E0", 0.28, 0.08, (1.0, 1.0)),
        "dorm_plaster": get_or_create_pbr_material("dorm_plaster", "dorm_plaster", "#E5DBC9", 0.80, 0.0, (1.0, 1.0)),
        "city_wall_cool": get_or_create_pbr_material("city_wall_cool", "city_wall_cool", "#D4D7DA", 0.84, 0.0, (1.0, 1.0)),
        "xiangzhang_tile": get_or_create_pbr_material("xiangzhang_tile", "xiangzhang_tile", "#E4E7E8", 0.36, 0.02, (1.0, 1.0)),
        "pebbledash_gray": get_or_create_pbr_material("pebbledash_gray", "pebbledash_gray", "#A69E92", 0.84, 0.0, (1.0, 1.0)),
        "ochre_spandrel": get_or_create_pbr_material("ochre_spandrel", "ochre_spandrel", "#D0A448", 0.72, 0.0, (1.0, 1.0)),
        "timber_louver": get_or_create_pbr_material("timber_louver", "timber_louver", "#986C44", 0.70, 0.02, (1.0, 1.0)),
        "cream_tile": get_or_create_pbr_material("cream_tile", "cream_tile", "#DED6C2", 0.46, 0.02, (1.0, 1.0)),
        "crimson_fascia": get_or_create_pbr_material("crimson_fascia", "crimson_fascia", "#7C2A22", 0.56, 0.04, (1.0, 1.0)),
        "shop_red": get_or_create_pbr_material("shop_red", "shop_red", "#BA2C22", 0.48, 0.02, (1.0, 1.0)),
        "blue_awning": get_or_create_pbr_material("blue_awning", None, "#2D6FA8", 0.26, 0.15),
        "gold_trim": get_or_create_pbr_material("gold_trim", "gold_trim", "#DAB256", 0.26, 0.72, (1.0, 1.0)),
    }
    _add_sign_materials(out)
    return out


def create_lightweight_shared_materials(pal: dict[str, dict]) -> dict[str, bpy.types.Material]:
    """Create untextured canonical Blender materials for P3-C zone GLBs (bound at runtime to WebP bank)."""
    specs = {
        "red_brick": (pal["shnu_red_brick"]["hex"], 0.86, 0.0),
        "ochre_stucco": (pal["yijiao_ochre_stucco"]["hex"], 0.84, 0.0),
        "cream_plaster": (pal["warm_cream_plaster"]["hex"], 0.78, 0.0),
        "dorm_plaster": ("#E5DBC9", 0.80, 0.0),
        "slate_tile": (pal["slate_roof_tile"]["hex"], 0.72, 0.04),
        "red_gable": (pal["chinese_red_gable"]["hex"], 0.82, 0.0),
        "wenyuan_terracotta": (pal["wenyuan_terracotta"]["hex"], 0.76, 0.0),
        "xiafei_rust_clad": (pal["xiafei_rust_clad"]["hex"], 0.68, 0.05),
        "sandstone_tower": (pal["sandstone_tower"]["hex"], 0.76, 0.0),
        "travertine_stone": (pal["travertine_stone"]["hex"], 0.74, 0.0),
        "dark_concrete": ("#5E6166", 0.82, 0.02),
        "plinth_stone": (pal["granite_plinth"]["hex"], 0.78, 0.0),
        "dark_wood": (pal["window_mullion_dark"]["hex"], 0.50, 0.12),
        "window_glass": (pal["glass_day_slate"]["hex"], 0.12, 0.22),
        "dark_brown_granite": ("#574A45", 0.52, 0.04),
        "city_wall_cool": ("#D4D7DA", 0.84, 0.0),
        "city_wall_warm": ("#DDD4C4", 0.84, 0.0),
        "city_wall_brick": ("#B87464", 0.86, 0.0),
        "city_roof_dark": ("#5E6268", 0.88, 0.0),
        "city_roof_red": ("#8A4E42", 0.86, 0.0),
        "blue_awning": ("#2D6FA8", 0.26, 0.15),
        "solar_panel": ("#1E324A", 0.16, 0.45),
        "shop_red": ("#B83024", 0.55, 0.02),
    }
    out = {
        k: get_or_create_pbr_material(k, None, hx, rough, metal)
        for k, (hx, rough, metal) in specs.items()
    }
    _add_sign_materials(out)
    return out
