"""
Generate unified data/buildings.master.geojson and data/ground-2d.geojson
from official-data/xuhui-scene-index.json, art/refs/index.json, and panorama-reference/index.json.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INDEX_PATH = ROOT / "official-data" / "xuhui-scene-index.json"
REFS_INDEX_PATH = ROOT / "art" / "refs" / "index.json"
PANO_INDEX_PATH = ROOT / "official-data" / "panorama-reference" / "index.json"
OUT_DIR = ROOT / "data"

STYLE_ROOF_MAP = {
    "yijiao": "hip-slate",
    "classic-brick": "hip-slate",
    "library-old": "hip-slate",
    "garden": "hip-slate",
    "music-hall": "hip-slate",
    "ball-gym": "hip-slate",
    "jiaoyuan": "pergola",
}


def poly_centroid(pts: list[list[float]]) -> list[float]:
    if not pts:
        return [0.0, 0.0]
    xs = [p[0] for p in pts]
    zs = [p[1] for p in pts]
    return [round(sum(xs) / len(xs), 2), round(sum(zs) / len(zs), 2)]


def close_ring(pts: list[list[float]]) -> list[list[float]]:
    if not pts:
        return []
    ring = [[round(float(p[0]), 2), round(float(p[1]), 2)] for p in pts]
    if ring[0] != ring[-1]:
        ring.append(ring[0])
    return ring


def infer_roof_type(bid: str, style: str) -> str:
    if bid in ("yijiao", "no5", "west-lib-old", "archive", "ball-gym"):
        return "hip-slate"
    if bid == "jiaoyuan":
        return "pergola"
    if bid in ("wenyuan", "west-lib-main", "xiafei-theater", "west-conference", "admin", "concert-hall"):
        return "flat"
    return STYLE_ROOF_MAP.get(style, "flat")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    idx = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
    refs_idx = json.loads(REFS_INDEX_PATH.read_text(encoding="utf-8"))
    pano_idx = json.loads(PANO_INDEX_PATH.read_text(encoding="utf-8"))

    l1_ids = {item["id"] for item in refs_idx.get("l1Landmarks", [])}

    # Build sceneId -> official record lookup
    official_by_scene: dict[str, dict] = {}
    for rec in idx.get("records", []):
        sid = rec.get("sceneId")
        if sid and sid not in official_by_scene:
            official_by_scene[sid] = rec

    # Build panorama lookup by name/id proximity
    panos = pano_idx.get("items", [])

    features: list[dict] = []

    # 1. Campus volumes (L1 & L2)
    for vol in idx.get("volumes", []):
        bid = vol["id"]
        poly = vol.get("polygon") or []
        if len(poly) < 3:
            continue
        levels = int(vol.get("levelsApprox") or 3)
        height = float(vol.get("wallHeightM") or round(levels * 3.6, 2))
        floor_h = round(height / max(1, levels), 2)
        style = vol.get("style") or "modern-academic"
        center = poly_centroid(poly)
        rec = official_by_scene.get(bid)
        tier = "L1" if bid in l1_ids else "L2"

        photos: list[str] = []
        if rec and rec.get("photo"):
            photos.append(f"official-data/{rec['photo']}")

        matched_panos: list[str] = []
        for p in panos:
            ploc = p.get("local")
            if ploc and math.hypot(ploc[0] - center[0], ploc[1] - center[1]) < 45.0:
                matched_panos.append(f"official-data/panorama-reference/{p['id']}")

        features.append({
            "type": "Feature",
            "geometry": {
                "type": "Polygon",
                "coordinates": [close_ring(poly)],
            },
            "properties": {
                "id": bid,
                "name": vol.get("name", bid),
                "officialId": rec.get("id") if rec else None,
                "tier": tier,
                "style": style,
                "levels": levels,
                "floorHeight": floor_h,
                "height": height,
                "roofType": infer_roof_type(bid, style),
                "center": center,
                "entranceHint": None,
                "photos": photos,
                "panoramas": matched_panos,
                "partOf": vol.get("partOf"),
                "review": bool(rec.get("review")) if rec else False,
            },
        })

    # 2. Surrounding city blocks (L3)
    for i, sur in enumerate(idx.get("surroundings", [])):
        poly = sur.get("poly") or []
        if len(poly) < 3:
            continue
        levels = int(sur.get("levels") or 6)
        floor_h = 3.2
        height = round(levels * floor_h, 2)
        center = poly_centroid(poly)
        features.append({
            "type": "Feature",
            "geometry": {
                "type": "Polygon",
                "coordinates": [close_ring(poly)],
            },
            "properties": {
                "id": f"l3-{sur.get('wayId') or i}",
                "name": f"校外街区-{i + 1}",
                "officialId": None,
                "tier": "L3",
                "style": sur.get("type") or "city",
                "levels": levels,
                "floorHeight": floor_h,
                "height": height,
                "roofType": "flat",
                "center": center,
                "entranceHint": None,
                "photos": [],
                "panoramas": [],
                "partOf": None,
                "review": False,
            },
        })

    buildings_fc = {
        "type": "FeatureCollection",
        "metadata": {
            "coordinateSystem": idx.get("meta", {}).get("coordinateSystem"),
            "primaryReference": "ditu.shnu.edu.cn (2.5D) + xuhui-hand-drawn-map.jpg + xuhui-scene-index.json",
            "counts": {
                "L1": sum(1 for f in features if f["properties"]["tier"] == "L1"),
                "L2": sum(1 for f in features if f["properties"]["tier"] == "L2"),
                "L3": sum(1 for f in features if f["properties"]["tier"] == "L3"),
                "total": len(features),
            },
        },
        "features": features,
    }
    (OUT_DIR / "buildings.master.geojson").write_text(
        json.dumps(buildings_fc, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # 3. Ground 2D vectors (roads + campus boundaries)
    ground_features: list[dict] = []
    for rd in idx.get("roads", []):
        pts = rd.get("center") or []
        if len(pts) < 2:
            continue
        ground_features.append({
            "type": "Feature",
            "geometry": {
                "type": "LineString",
                "coordinates": [[round(float(p[0]), 2), round(float(p[1]), 2)] for p in pts],
            },
            "properties": {
                "id": rd.get("id"),
                "name": rd.get("name"),
                "kind": rd.get("kind"),
                "zone": rd.get("zone"),
                "widthM": rd.get("widthM"),
            },
        })

    for zone_name, poly in (idx.get("campusPolygons") or {}).items():
        if len(poly) >= 3:
            ground_features.append({
                "type": "Feature",
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [close_ring(poly)],
                },
                "properties": {
                    "id": f"campus-boundary-{zone_name}",
                    "kind": "campus-boundary",
                    "zone": zone_name,
                },
            })

    ground_fc = {
        "type": "FeatureCollection",
        "metadata": {
            "roads": len(idx.get("roads", [])),
            "boundaries": len(idx.get("campusPolygons") or {}),
        },
        "features": ground_features,
    }
    (OUT_DIR / "ground-2d.geojson").write_text(
        json.dumps(ground_fc, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print(
        f"Generated buildings.master.geojson ({buildings_fc['metadata']['counts']}) "
        f"and ground-2d.geojson ({len(ground_features)} features)"
    )


if __name__ == "__main__":
    main()
