"""
Final Complete Release Acceptance WebGL Capture -> docs/final/.
Records overview stats across low/mid/high, captures 8 fixed daytime views +
sunset/rain/night presets, and logs public/assets/ byte totals with 0 errors.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "docs" / "final"
OUT_DIR.mkdir(parents=True, exist_ok=True)

HIGH_VIEWS = [
    ("web-01-overview-day.png", [-10, 710, 685, -10, 20]),
    ("web-02-gate-west.png", [102, 16, -34, 70, -39]),
    ("web-03-gate-east-central.png", [22, 118, 88, 122, -42]),
    ("web-04-east-lake-halls.png", [225, 115, 78, 305, -52]),
    ("web-05-east-south.png", [305, 125, 225, 315, 45]),
    ("web-06-west-core.png", [-145, 125, -45, -155, -145]),
    ("web-07-west-lib-living.png", [-235, 115, 185, -335, 35]),
    ("web-08-roam-street.png", [102, 8.5, -22, 65, -40]),
]

TIME_VIEWS = [
    ("web-09-sunset.png", "sunset", "22,118,88,122,-42"),
    ("web-10-rain.png", "rain", "22,118,88,122,-42"),
    ("web-11-night.png", "night", "60,38,10,100,-46"),
]


def dir_bytes(p: Path) -> int:
    return sum(f.stat().st_size for f in p.rglob("*") if f.is_file()) if p.exists() else 0


def main() -> None:
    srv = subprocess.Popen(
        [sys.executable, "-m", "http.server", "4181", "--bind", "127.0.0.1", "-d", str(ROOT / "dist")],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    time.sleep(0.6)
    errors: list[str] = []
    results = []
    quality_overview = {}
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--enable-unsafe-swiftshader"])
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)

            # 1. Measure low and mid overview stats
            for q in ("low", "mid"):
                page.goto(f"http://127.0.0.1:4181/?view=-10,710,685,-10,20&quality={q}", wait_until="domcontentloaded", timeout=30000)
                page.wait_for_function("window.__campusDebug && window.__campusDebug.frame && window.__campusDebug.glbReady", timeout=60000)
                page.evaluate("() => window.__campusDebug.glbReady")
                page.evaluate("() => { window.__campusDebug.frame(); window.__campusDebug.frame(); }")
                st = page.evaluate("() => window.__campusStats")
                quality_overview[q] = st
                print(f"Overview [{q}]: calls={st['calls']}, tris={st['triangles']}, frameMs={st['frameMs']}", flush=True)

            # 2. High quality 8 fixed daytime views
            page.goto("http://127.0.0.1:4181/?view=-10,710,685,-10,20&quality=high", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("window.__campusDebug && window.__campusDebug.frame && window.__campusDebug.glbReady", timeout=60000)
            page.evaluate("() => window.__campusDebug.glbReady")

            for fname, v in HIGH_VIEWS:
                cx, cy, cz, tx, tz = v
                page.evaluate(
                    """([cx, cy, cz, tx, tz]) => {
                        const d = window.__campusDebug;
                        d.camera.position.set(cx, cy, cz);
                        d.orbit.controls.target.set(tx, 6, tz);
                        d.orbit.controls.update();
                        d.frame();
                        d.frame();
                    }""",
                    [cx, cy, cz, tx, tz],
                )
                time.sleep(0.25)
                page.evaluate("() => window.__campusDebug.frame()")
                stats = page.evaluate("() => window.__campusStats")
                if fname == "web-01-overview-day.png":
                    quality_overview["high"] = stats
                out_png = OUT_DIR / fname
                page.screenshot(path=str(out_png), timeout=60000)
                results.append({"file": fname, "quality": "high", "time": "day", "view": v, "stats": stats, "pngBytes": out_png.stat().st_size})
                print(f"Captured {fname}: calls={stats['calls']}, tris={stats['triangles']}, frameMs={stats['frameMs']}", flush=True)

            # 3. Sunset / Rain / Night presets
            for fname, preset, view_str in TIME_VIEWS:
                page.goto(f"http://127.0.0.1:4181/?time={preset}&view={view_str}&quality=mid", wait_until="domcontentloaded", timeout=30000)
                page.wait_for_function("window.__campusDebug && window.__campusDebug.frame && window.__campusDebug.glbReady", timeout=60000)
                page.evaluate("() => window.__campusDebug.glbReady")
                page.evaluate("() => { window.__campusDebug.frame(); window.__campusDebug.frame(); }")
                st = page.evaluate("() => window.__campusStats")
                out_png = OUT_DIR / fname
                page.screenshot(path=str(out_png), timeout=60000)
                results.append({"file": fname, "quality": "mid", "time": preset, "view": [float(x) for x in view_str.split(",")], "stats": st, "pngBytes": out_png.stat().st_size})
                print(f"Captured {fname}: calls={st['calls']}, tris={st['triangles']}", flush=True)

            browser.close()

        assets_dir = ROOT / "public" / "assets"
        bldg_bytes = dir_bytes(assets_dir / "buildings")
        tex_bytes = dir_bytes(assets_dir / "textures")
        (OUT_DIR / "stats.json").write_text(
            json.dumps(
                {
                    "errors": errors,
                    "qualityOverview": quality_overview,
                    "assets": {
                        "buildingsMB": round(bldg_bytes / (1024 * 1024), 2),
                        "texturesMB": round(tex_bytes / (1024 * 1024), 2),
                        "totalMB": round((bldg_bytes + tex_bytes) / (1024 * 1024), 2),
                    },
                    "views": results,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )
        if errors:
            print("ERRORS:", errors)
            sys.exit(1)
        print("All 11 Final Acceptance captures succeeded with 0 errors!")
    finally:
        srv.terminate()
        srv.wait(timeout=5)


if __name__ == "__main__":
    main()
