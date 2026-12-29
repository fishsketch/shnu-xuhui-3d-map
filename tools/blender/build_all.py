"""
Master Blender asset build orchestrator.
Usage:
  python -X utf8 tools/blender/build_all.py --pilot
  python -X utf8 tools/blender/build_all.py --batch east-core
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BLENDER_EXE = Path(r"H:\tools\blender\blender.exe")

EAST_CORE_IDS = [
    "yijiao",
    "archive",
    "wenyuan",
    "jiaoyuan",
    "osm-863132645",
    "osm-863132647",
    "xiafei-theater",
    "concert-hall",
    "music-school",
    "xuesi-pavilion",
]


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
    from tools.blender.lib.materials import create_campus_materials, load_palette_dict
    from tools.blender.lib.facade import build_l2_building
    from tools.blender.lib.bake_export import bake_ao_on_object, export_object_glb
    from tools.blender.landmarks.yijiao import build_yijiao
    from tools.blender.landmarks.wenyuan import build_wenyuan
    from tools.blender.landmarks.jiaoyuan import build_jiaoyuan_main, build_jiaoyuan_annex
    from tools.blender.landmarks.xiafei import build_xiafei
    from tools.blender.landmarks.concert_hall import build_concert_hall
    from tools.blender.landmarks.xuesi_pavilion import build_xuesi_pavilion

    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    pilot_only = "--pilot" in argv
    batch_name = None
    if "--batch" in argv:
        idx_b = argv.index("--batch")
        if idx_b + 1 < len(argv):
            batch_name = argv[idx_b + 1]

    out_dir = ROOT / "public" / "assets" / "buildings"
    out_dir.mkdir(parents=True, exist_ok=True)
    pal = load_palette_dict()

    # Load building data (prefer data/buildings.master.geojson, fallback to osmCampus.json)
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
                    "tier": props.get("tier", "L2"),
                    "style": props.get("style", "classic-brick"),
                    "center": props.get("center", [0, 0]),
                    "levels": props.get("levels", 3),
                    "floorHeight": props.get("floorHeight", 3.6),
                    "height": props.get("height", 10.8),
                    "roofType": props.get("roofType", "flat"),
                    "polygon": feat["geometry"]["coordinates"][0][:-1],
                }

    # Add synthetic pavilion entry (non-building landmark on Xuesi Lake island)
    pav_spec = json.loads((ROOT / "assets-src" / "landmarks" / "xuesi-pavilion.spec.json").read_text(encoding="utf-8"))
    by_id["xuesi-pavilion"] = {
        "id": "xuesi-pavilion",
        "name": pav_spec["name"],
        "tier": "L1",
        "center": pav_spec["center"],
        "yOffset": pav_spec["yOffset"],
        "bbox": [6.5, 6.5],
    }

    if pilot_only:
        target_ids = ["yijiao", "archive"]
    elif batch_name == "east-core":
        target_ids = EAST_CORE_IDS
    else:
        target_ids = list(by_id.keys())

    manifest_entries = []

    for bid in target_ids:
        if bid not in by_id:
            print(f"Skipping unknown id: {bid}")
            continue
        b = by_id[bid]
        center = b["center"]
        y_offset = float(b.get("yOffset", 0.0))
        tier = b.get("tier") or ("L1" if bid in ("yijiao", "wenyuan", "jiaoyuan", "xiafei-theater", "concert-hall", "xuesi-pavilion") else "L2")
        lod_urls = {}
        tri_counts = {}

        for lod in ("lod0", "lod1", "lod2"):
            bpy.ops.wm.read_factory_settings(use_empty=True)
            local_mats = create_campus_materials(pal)

            if bid == "yijiao":
                obj = build_yijiao(local_mats, detail_level=lod)
            elif bid == "wenyuan":
                obj = build_wenyuan(local_mats, detail_level=lod)
            elif bid == "jiaoyuan":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_jiaoyuan_main(poly_b, local_mats, detail_level=lod)
            elif bid == "osm-863132645":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_jiaoyuan_annex(bid, poly_b, 4, 14.8, 18.2, local_mats, detail_level=lod)
            elif bid == "osm-863132647":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_jiaoyuan_annex(bid, poly_b, 5, 18.5, 21.5, local_mats, detail_level=lod)
            elif bid == "xiafei-theater":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_xiafei(poly_b, local_mats, detail_level=lod)
            elif bid == "concert-hall":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_concert_hall(poly_b, local_mats, detail_level=lod)
            elif bid == "xuesi-pavilion":
                obj = build_xuesi_pavilion(local_mats, detail_level=lod)
            elif bid == "music-school":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_l2_building(
                    f"{bid}_{lod}", poly_b,
                    levels=int(b.get("levels", 3)), floor_h=float(b.get("floorHeight", 3.6)),
                    roof_type="hip-slate", mat_map=local_mats, bay_w=3.6, detail_level=lod,
                    wall_mat="cream_plaster", spandrel_mat="red_brick", trim_mat="red_brick",
                )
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
                ao_res = 512
                bake_ao_on_object(obj, tex_size=ao_res, ao_distance=4.2, samples=16)

            out_glb = out_dir / f"{bid}.{lod}.glb"
            tris = export_object_glb(obj, out_glb)
            lod_urls[lod] = f"./assets/buildings/{bid}.{lod}.glb"
            tri_counts[lod] = tris
            print(f"[{bid} {lod}] tris={tris} -> {out_glb.name}", flush=True)

        entry = {
            "id": bid,
            "name": b.get("name", bid),
            "tier": tier,
            "center": center,
            "bbox": b.get("bbox", [40, 20]),
            "lodUrls": lod_urls,
            "triangles": tri_counts,
        }
        if y_offset != 0.0:
            entry["yOffset"] = y_offset
        manifest_entries.append(entry)

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps({"version": 1, "buildings": manifest_entries}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {manifest_path} ({len(manifest_entries)} entries)")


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
