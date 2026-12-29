"""
Master Blender asset build orchestrator.
Can be run directly with system Python (`python -X utf8 tools/blender/build_all.py --pilot`),
which invokes headless Blender 4.2 (`H:\\tools\\blender\\blender.exe -b -P ...`).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BLENDER_EXE = Path(r"H:\tools\blender\blender.exe")


def run_outside_blender() -> None:
    if not BLENDER_EXE.exists():
        raise FileNotFoundError(f"Blender not found at {BLENDER_EXE}")
    args = [str(BLENDER_EXE), "-b", "-P", str(Path(__file__).resolve()), "--"] + sys.argv[1:]
    res = subprocess.run(args, cwd=str(ROOT), check=False)
    sys.exit(res.returncode)


def run_inside_blender() -> None:
    import bpy

    sys.path.insert(0, str(ROOT))
    from tools.blender.lib.coords import three_to_blender_poly
    from tools.blender.lib.materials import get_or_create_pbr_material, load_palette_dict
    from tools.blender.lib.facade import build_l2_building
    from tools.blender.lib.bake_export import bake_ao_on_object, export_object_glb
    from tools.blender.landmarks.yijiao import build_yijiao

    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    pilot_only = "--pilot" in argv

    out_dir = ROOT / "public" / "assets" / "buildings"
    out_dir.mkdir(parents=True, exist_ok=True)

    pal = load_palette_dict()
    mat_map = {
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

    # Load building data (prefer DeepSeek's master.geojson if available, fallback to osmCampus.json)
    master_path = ROOT / "data" / "buildings.master.geojson"
    osm_path = ROOT / "src" / "data" / "osmCampus.json"
    osm_data = json.loads(osm_path.read_text(encoding="utf-8"))
    by_id = {b["id"]: b for b in osm_data["buildings"]}

    if master_path.exists():
        gj = json.loads(master_path.read_text(encoding="utf-8"))
        for feat in gj.get("features", []):
            props = feat.get("properties", {})
            bid = props.get("id")
            if bid and "coordinates" in feat.get("geometry", {}):
                by_id[bid] = {
                    "id": bid,
                    "name": props.get("name", bid),
                    "center": props.get("center", [0, 0]),
                    "levels": props.get("levels", 3),
                    "floorHeight": props.get("floorHeight", 3.6),
                    "roofType": props.get("roofType", "flat"),
                    "polygon": feat["geometry"]["coordinates"][0],
                }

    target_ids = ["yijiao", "archive"] if pilot_only else list(by_id.keys())
    manifest_entries = []

    for bid in target_ids:
        if bid not in by_id:
            continue
        b = by_id[bid]
        center = b["center"]
        tier = "L1" if bid == "yijiao" else "L2"
        lod_urls = {}
        tri_counts = {}

        for lod in ("lod0", "lod1", "lod2"):
            bpy.ops.wm.read_factory_settings(use_empty=True)
            # Re-create materials cleanly per building pass so AO bake is isolated
            local_mats = {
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

            if bid == "yijiao":
                obj = build_yijiao(local_mats, detail_level=lod)
            else:
                poly_b = three_to_blender_poly(b["polygon"], center)
                roof_type = b.get("roofType") or ("hip-slate" if b.get("style", "classic-brick") == "classic-brick" else "flat")
                obj = build_l2_building(
                    f"{bid}_{lod}",
                    poly_b,
                    levels=int(b.get("levels", 3)),
                    floor_h=float(b.get("floorHeight", 3.65)),
                    roof_type=roof_type,
                    mat_map=local_mats,
                    bay_w=3.8,
                    detail_level=lod,
                )

            if lod in ("lod0", "lod1"):
                ao_res = 1024 if (bid == "yijiao" and lod == "lod0") else 512
                bake_ao_on_object(obj, tex_size=ao_res, ao_distance=4.2, samples=16)

            out_glb = out_dir / f"{bid}.{lod}.glb"
            tris = export_object_glb(obj, out_glb)
            lod_urls[lod] = f"./assets/buildings/{bid}.{lod}.glb"
            tri_counts[lod] = tris
            print(f"[{bid} {lod}] tris={tris} -> {out_glb.name}")

        manifest_entries.append({
            "id": bid,
            "name": b.get("name", bid),
            "tier": tier,
            "center": center,
            "bbox": b.get("bbox", [40, 20]),
            "lodUrls": lod_urls,
            "triangles": tri_counts,
        })

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps({"version": 1, "buildings": manifest_entries}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {manifest_path}")


if __name__ == "__main__":
    try:
        import bpy  # noqa: F401
        INSIDE_BLENDER = True
    except ImportError:
        INSIDE_BLENDER = False

    if INSIDE_BLENDER:
        run_inside_blender()
    else:
        run_outside_blender()
