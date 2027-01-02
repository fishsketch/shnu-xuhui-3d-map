"""
Master Blender asset build orchestrator.
Usage:
  python -X utf8 tools/blender/build_all.py --pilot
  python -X utf8 tools/blender/build_all.py --batch east-core
  python -X utf8 tools/blender/build_all.py --only wenyuan
  python -X utf8 tools/blender/build_all.py --batch campus-windows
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

WEST_CORE_IDS = [
    "west-lib-main",
    "west-lib-old",
    "no5",
    "west-conference",
    "ball-gym",
    "admin",
]

CAMPUS_HALLS_IDS = [
    "erjiao",
    "wujiao",
    "liujiao",
    "math-east",
    "math-building",
    "tihua-hall",
    "xiangzhang",
    "badminton-hall",
    "sanjiao",
    "sijiao",
    "ziweiyuan",
    "foreign-lang-north",
    "foreign-south",
    "liberal-arts-lab",
]


def run_outside_blender() -> None:
    if not BLENDER_EXE.exists():
        raise FileNotFoundError(f"Blender not found at {BLENDER_EXE}")
    args = [str(BLENDER_EXE), "-b", "--python-exit-code", "1", "-P", str(Path(__file__).resolve()), "--"] + sys.argv[1:]
    res = subprocess.run(args, cwd=str(ROOT), check=False)
    sys.exit(res.returncode)


def run_inside_blender() -> None:
    import bpy

    sys.path.insert(0, str(ROOT))
    from tools.blender.lib.coords import three_to_blender_poly
    from tools.blender.lib.materials import (
        create_campus_materials,
        create_lightweight_shared_materials,
        load_palette_dict,
    )
    from tools.blender.lib.facade import build_l2_building
    from tools.blender.lib.bake_export import bake_ao_on_object, export_object_glb
    from tools.blender.landmarks.yijiao import build_yijiao
    from tools.blender.landmarks.wenyuan import build_wenyuan
    from tools.blender.landmarks.jiaoyuan import build_jiaoyuan_main, build_jiaoyuan_annex
    from tools.blender.landmarks.xiafei import build_xiafei
    from tools.blender.landmarks.concert_hall import build_concert_hall, build_music_school
    from tools.blender.landmarks.xuesi_pavilion import build_xuesi_pavilion
    from tools.blender.landmarks.west_libs import build_west_lib_main, build_west_lib_old
    from tools.blender.landmarks.no5 import build_no5
    from tools.blender.landmarks.west_conf_gym import build_west_conference, build_ball_gym
    from tools.blender.landmarks.admin import build_admin
    from tools.blender.landmarks.gates import (
        SECONDARY_GATE_SPECS,
        build_gate_east,
        build_gate_west,
        build_secondary_gate,
        render_gate_cycles_preview,
    )
    from tools.blender.landmarks.campus_halls import build_campus_hall
    from tools.blender.landmarks.xiangzhang import build_xiangzhang
    from tools.blender.landmarks.teaching_west_v15 import build_liujiao, build_erjiao
    from tools.blender.landmarks.v16_heroes import (
        build_wujiao,
        build_tihua_hall,
        build_sanjiao,
        build_sijiao,
        build_ziweiyuan,
    )
    from tools.blender.batch_l2_l3 import build_l2_zone_chunk, build_l3_city_chunk, classify_l2_zone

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

    # Load building data (use data/buildings.master.geojson exclusively when present to avoid duplicate legacy IDs)
    master_path = ROOT / "data" / "buildings.master.geojson"
    osm_path = ROOT / "src" / "data" / "osmCampus.json"
    if master_path.exists():
        by_id = {}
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
    else:
        osm_data = json.loads(osm_path.read_text(encoding="utf-8"))
        by_id = {b["id"]: b for b in osm_data["buildings"]}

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

    only = "--only" in argv
    if only:
        target_ids = argv[argv.index("--only") + 1].split(",")
        if batch_name or pilot_only or not set(target_ids) <= set(EAST_CORE_IDS + WEST_CORE_IDS + CAMPUS_HALLS_IDS + ["gate-west", "gate-east"]):
            raise ValueError("--only requires standalone landmark IDs and cannot be combined with a batch")
    elif pilot_only:
        target_ids = ["yijiao", "archive"]
    elif batch_name == "east-core":
        target_ids = EAST_CORE_IDS
    elif batch_name == "west-core":
        target_ids = WEST_CORE_IDS
    elif batch_name == "p3b-all":
        target_ids = EAST_CORE_IDS + WEST_CORE_IDS
    elif batch_name == "p3c-full":
        target_ids = ["gate-west", "gate-east"]
    elif batch_name == "final-release":
        target_ids = ["gate-west", "gate-east"] + CAMPUS_HALLS_IDS
    elif batch_name == "v1.1-details":
        target_ids = list(SECONDARY_GATE_SPECS.keys()) + ["sanjiao", "xiangzhang", "tihua-hall", "ziweiyuan"]
    elif batch_name == "campus-windows":
        # Users of the shared wall-bay builder, plus the five L2 zone meshes below.
        target_ids = CAMPUS_HALLS_IDS + ["archive", "admin", "no5", "music-school", "xiafei-theater", "west-lib-old"]
    else:
        target_ids = list(by_id.keys())

    # Inject synthetic main gates for P3-B Batch 3
    by_id["gate-west"] = {
        "id": "gate-west",
        "name": "桂林路100号正门",
        "tier": "L1",
        "center": [69.8, -38.8],
        "bbox": [10.0, 36.0],
    }
    by_id["gate-east"] = {
        "id": "gate-east",
        "name": "桂林路81号东门",
        "tier": "L1",
        "center": [129.6, -48.35],
        "bbox": [12.0, 44.0],
    }
    for gid, gcenter in [
        ("gate-life", [-492.18, 214.44]),
        ("gate-east-south", [340.0, 236.2]),
        ("gate-east-s", [156.0, 129.3]),
        ("gate-east-n", [120.3, -95.5]),
        ("gate-west-ne", [55.8, -146.0]),
        ("gate-hospital", [-204.1, 211.0]),
    ]:
        by_id[gid] = {"id": gid, "name": gid, "tier": "L1", "center": gcenter, "bbox": [16.0, 16.0]}

    manifest_path = out_dir / "manifest.json"
    existing_entries: dict[str, dict] = {}
    zone_batch = batch_name in ("p3c-full", "final-release", "v1.1-details", "campus-windows")
    if only or batch_name == "campus-windows" or (zone_batch and manifest_path.exists()):
        old_mf = json.loads(manifest_path.read_text(encoding="utf-8"))
        for e in old_mf.get("buildings", []):
            existing_entries[e["id"]] = e
        if (only or batch_name == "campus-windows") and not set(target_ids).issubset(existing_entries.keys() & by_id.keys()):
            raise ValueError("Incremental rebuild requires existing landmarks in both master data and manifest")

    manifest_entries = []
    qa_items = []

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
            is_dedicated_hero = bid in ("xiangzhang", "liujiao", "erjiao", "wujiao", "tihua-hall", "sanjiao", "sijiao", "ziweiyuan")
            is_hall = (bid in CAMPUS_HALLS_IDS) and not is_dedicated_hero
            is_sec_gate = bid in SECONDARY_GATE_SPECS
            local_mats = create_lightweight_shared_materials(pal) if (is_hall or is_sec_gate) else create_campus_materials(pal)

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
                obj = build_music_school(poly_b, local_mats, detail_level=lod)
            elif bid == "west-lib-main":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_west_lib_main(poly_b, local_mats, detail_level=lod)
            elif bid == "west-lib-old":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_west_lib_old(poly_b, local_mats, detail_level=lod)
            elif bid == "no5":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_no5(poly_b, local_mats, detail_level=lod)
            elif bid == "west-conference":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_west_conference(poly_b, local_mats, detail_level=lod)
            elif bid == "ball-gym":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_ball_gym(poly_b, local_mats, detail_level=lod)
            elif bid == "admin":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_admin(poly_b, local_mats, detail_level=lod)
            elif bid == "xiangzhang":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_xiangzhang(poly_b, local_mats, detail_level=lod)
            elif bid == "liujiao":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_liujiao(poly_b, local_mats, detail_level=lod)
            elif bid == "erjiao":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_erjiao(poly_b, local_mats, detail_level=lod)
            elif bid == "wujiao":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_wujiao(poly_b, local_mats, detail_level=lod)
            elif bid == "tihua-hall":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_tihua_hall(poly_b, local_mats, detail_level=lod)
            elif bid == "sanjiao":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_sanjiao(poly_b, local_mats, detail_level=lod)
            elif bid == "sijiao":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_sijiao(poly_b, local_mats, detail_level=lod)
            elif bid == "ziweiyuan":
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_ziweiyuan(poly_b, local_mats, detail_level=lod)
            elif bid == "gate-west":
                obj = build_gate_west(local_mats, detail_level=lod)
            elif bid == "gate-east":
                obj = build_gate_east(local_mats, detail_level=lod)
            elif is_sec_gate:
                obj = build_secondary_gate(bid, local_mats, detail_level=lod)
            elif is_hall:
                poly_b = three_to_blender_poly(b["polygon"], center)
                obj = build_campus_hall(bid, poly_b, local_mats, detail_level=lod)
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

            if lod in ("lod0", "lod1") and not is_hall and not is_sec_gate:
                ao_res = 512
                bake_ao_on_object(obj, tex_size=ao_res, ao_distance=4.2, samples=16)

            out_glb = out_dir / f"{bid}.{lod}.glb"
            tris = export_object_glb(obj, out_glb)
            lod_urls[lod] = f"./assets/buildings/{bid}.{lod}.glb"
            tri_counts[lod] = tris
            print(f"[{bid} {lod}] tris={tris} -> {out_glb.name}", flush=True)

            if batch_name in ("p3c-full", "final-release") and lod == "lod0" and bid in ("gate-west", "gate-east"):
                cam_off = (26.0, -14.0, 12.0) if bid == "gate-west" else (-36.0, -6.0, 14.0)
                preview_dir = "final" if batch_name == "final-release" else "p3c-full"
                render_gate_cycles_preview(obj, ROOT / "docs" / preview_dir / f"blender-{bid}.png", cam_off)

        entry = {
            "id": bid,
            "name": b.get("name", bid),
            "tier": "L1" if (is_hall or is_dedicated_hero) else tier,
            "center": center,
            "bbox": b.get("bbox", [40, 20]),
            "lodUrls": lod_urls,
            "triangles": tri_counts,
        }
        if y_offset != 0.0:
            entry["yOffset"] = y_offset
        manifest_entries.append(entry)
        qa_items.append({"id": bid, "tier": tier, "buildings": 1, "triangles": tri_counts})

    if zone_batch:
        l1_done = set(EAST_CORE_IDS + WEST_CORE_IDS + ["gate-west", "gate-east"] + CAMPUS_HALLS_IDS + list(SECONDARY_GATE_SPECS.keys()))
        # Load campus road segments for L2 road-facing entrance orientation
        road_segments: list[tuple[tuple[float, float], tuple[float, float]]] = []
        ground_gj_path = ROOT / "data" / "ground-2d.geojson"
        if ground_gj_path.exists():
            ggj = json.loads(ground_gj_path.read_text(encoding="utf-8"))
            for feat in ggj.get("features", []):
                geom = feat.get("geometry", {})
                if geom.get("type") == "LineString" and feat.get("properties", {}).get("zone") != "city":
                    coords = geom.get("coordinates", [])
                    for idx_c in range(len(coords) - 1):
                        road_segments.append(((float(coords[idx_c][0]), float(coords[idx_c][1])), (float(coords[idx_c + 1][0]), float(coords[idx_c + 1][1]))))

        l2_zones: dict[str, list[dict]] = {}
        l3_zones: dict[str, list[dict]] = {"l3-city-west": [], "l3-city-east": []}
        for bid, b in by_id.items():
            if bid in l1_done or "polygon" not in b:
                continue
            tier_b = b.get("tier", "L2")
            if tier_b == "L3":
                zkey = "l3-city-west" if float(b["center"][0]) < 95.0 else "l3-city-east"
                l3_zones[zkey].append(b)
            else:
                zkey = classify_l2_zone(bid, b.get("style", "classic-brick"), b["center"])
                l2_zones.setdefault(zkey, []).append(b)

        for zkey, blist in sorted(l2_zones.items()):
            zcx = sum(float(b["center"][0]) for b in blist) / len(blist)
            zcz = sum(float(b["center"][1]) for b in blist) / len(blist)
            z_center = [round(zcx, 2), round(zcz, 2)]
            lod_urls = {}
            tri_counts = {}
            mesh_errors = {}
            for lod in ("lod0", "lod1", "lod2"):
                bpy.ops.wm.read_factory_settings(use_empty=True)
                sw_mats = create_lightweight_shared_materials(pal)
                obj, tris, had_err = build_l2_zone_chunk(zkey, blist, (zcx, zcz), sw_mats, detail_level=lod, road_segments=road_segments)
                out_glb = out_dir / f"{zkey}.{lod}.glb"
                export_object_glb(obj, out_glb)
                lod_urls[lod] = f"./assets/buildings/{zkey}.{lod}.glb"
                tri_counts[lod] = tris
                mesh_errors[lod] = had_err
                print(f"[{zkey} {lod}] buildings={len(blist)} tris={tris} valid={not had_err}", flush=True)
            manifest_entries.append({
                "id": zkey, "name": zkey, "tier": "L2",
                "center": z_center, "bbox": [450, 450],
                "lodUrls": lod_urls, "triangles": tri_counts,
            })
            qa_items.append({"id": zkey, "tier": "L2", "buildings": len(blist), "triangles": tri_counts, "meshErrors": mesh_errors})

        if batch_name not in ("v1.1-details","campus-windows"):
            for zkey, blist in sorted(l3_zones.items()):
                if not blist:
                    continue
                zcx = sum(float(b["center"][0]) for b in blist) / len(blist)
                zcz = sum(float(b["center"][1]) for b in blist) / len(blist)
                z_center = [round(zcx, 2), round(zcz, 2)]
                lod_urls = {}
                tri_counts = {}
                mesh_errors = {}
                for lod in ("lod0", "lod1"):
                    bpy.ops.wm.read_factory_settings(use_empty=True)
                    sw_mats = create_lightweight_shared_materials(pal)
                    obj, tris, had_err = build_l3_city_chunk(zkey, blist, (zcx, zcz), sw_mats, detail_level=lod)
                    out_glb = out_dir / f"{zkey}.{lod}.glb"
                    export_object_glb(obj, out_glb)
                    lod_urls[lod] = f"./assets/buildings/{zkey}.{lod}.glb"
                    tri_counts[lod] = tris
                    mesh_errors[lod] = had_err
                    print(f"[{zkey} {lod}] buildings={len(blist)} tris={tris} valid={not had_err}", flush=True)
                manifest_entries.append({
                    "id": zkey, "name": zkey, "tier": "L3",
                    "center": z_center, "bbox": [900, 900],
                    "lodUrls": lod_urls, "triangles": tri_counts,
                })
                qa_items.append({"id": zkey, "tier": "L3", "buildings": len(blist), "triangles": tri_counts, "meshErrors": mesh_errors})

        # Merge preserved L1 entries + newly built gate/hero/L2/L3 entries
        for e in manifest_entries:
            existing_entries[e["id"]] = e
        manifest_entries = list(existing_entries.values())

        report_dirs = {"campus-windows":"v1.4-streets", "v1.1-details":"v1.1-details", "final-release":"final"}
        qa_dir = ROOT / "docs" / report_dirs.get(batch_name,"p3c-full")
        qa_path = qa_dir / "qa-report.json"
        qa_path.parent.mkdir(parents=True, exist_ok=True)
        qa_path.write_text(json.dumps({
            "blenderVersion": "4.2.9 LTS",
            "l1Count": len(l1_done),
            "l2Buildings": sum(len(v) for v in l2_zones.values()),
            "l3Buildings": sum(len(v) for v in l3_zones.values()),
            "chunks": qa_items,
        }, ensure_ascii=False, indent=2), encoding="utf-8")

    if only:
        for entry in manifest_entries:
            existing_entries[entry["id"]] = entry
        manifest_entries = list(existing_entries.values())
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
