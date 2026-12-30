"""
Capture live WebGL P3-D (Official 2.5D Aesthetic: Vegetation, Roads, Canal & Ground)
screenshots, stats (mid + high), and export data/vegetation.json via Playwright.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "docs" / "p3d-env"
OUT_DIR.mkdir(parents=True, exist_ok=True)

HIGH_VIEWS = [
    ("web-central-25d.png", [22, 118, 88, 122, -42]),
    ("web-gate-guilin.png", [60, 38, 10, 100, -46]),
    ("web-yijiao-front.png", [-112, 22, 34, -150, -30]),
    ("web-wenyuan.png", [300, 42, -60, 235, -140]),
    ("web-lake-pavilion.png", [300, 46, 78, 300, -14]),
    ("web-east-aerial.png", [85, 185, 220, 235, 10]),
    ("web-overview.png", [-10, 710, 685, -10, 20]),
]


def main() -> None:
    srv = subprocess.Popen(
        [sys.executable, "-m", "http.server", "4178", "--bind", "127.0.0.1", "-d", str(ROOT / "dist")],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    time.sleep(0.6)
    errors: list[str] = []
    results = []
    mid_stats = None
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--enable-unsafe-swiftshader"])
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)

            # 1. Load mid quality to capture apples-to-apples stats vs baseline + export vegetation.json
            page.goto("http://127.0.0.1:4178/?view=-10,710,685,-10,20&quality=mid", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("window.__campusDebug && window.__campusDebug.frame && window.__campusDebug.glbReady", timeout=60000)
            page.evaluate("() => window.__campusDebug.glbReady")
            page.evaluate("() => { window.__campusDebug.frame(); window.__campusDebug.frame(); }")
            mid_stats = page.evaluate("() => window.__campusStats")
            veg = page.evaluate("() => window.__campusDebug.vegetation || []")
            (ROOT / "data" / "vegetation.json").write_text(json.dumps(veg, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"Mid overview stats: calls={mid_stats['calls']}, tris={mid_stats['triangles']}, frameMs={mid_stats['frameMs']}, trees={len(veg)}", flush=True)

            # 2. Load high quality once and capture all 7 daytime views
            page.goto("http://127.0.0.1:4178/?view=22,118,88,122,-42&quality=high", wait_until="domcontentloaded", timeout=30000)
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
                time.sleep(0.2)
                page.evaluate("() => window.__campusDebug.frame()")
                stats = page.evaluate("() => window.__campusStats")
                out_png = OUT_DIR / fname
                page.screenshot(path=str(out_png), timeout=60000)
                results.append({"file": fname, "quality": "high", "view": v, "stats": stats, "pngBytes": out_png.stat().st_size})
                print(f"Captured {fname}: calls={stats['calls']}, tris={stats['triangles']}, frameMs={stats['frameMs']}", flush=True)

            # 3. Verify night preset at Guilin Gate
            page.goto("http://127.0.0.1:4178/?time=night&view=60,38,10,100,-46&quality=mid", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("window.__campusDebug && window.__campusDebug.frame && window.__campusDebug.glbReady", timeout=60000)
            page.evaluate("() => window.__campusDebug.glbReady")
            page.evaluate("() => { window.__campusDebug.frame(); window.__campusDebug.frame(); }")
            night_stats = page.evaluate("() => window.__campusStats")
            night_png = OUT_DIR / "web-night-gate.png"
            page.screenshot(path=str(night_png), timeout=60000)
            results.append({"file": "web-night-gate.png", "quality": "mid", "time": "night", "view": [60, 38, 10, 100, -46], "stats": night_stats, "pngBytes": night_png.stat().st_size})
            print(f"Captured web-night-gate.png: calls={night_stats['calls']}, tris={night_stats['triangles']}", flush=True)

            browser.close()
        (OUT_DIR / "stats.json").write_text(
            json.dumps({"errors": errors, "midOverview": mid_stats, "treeCount": len(veg), "views": results}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        if errors:
            print("ERRORS:", errors)
            sys.exit(1)
        print("All 8 P3-D captures succeeded with 0 errors!")
    finally:
        srv.terminate()
        srv.wait(timeout=5)


if __name__ == "__main__":
    main()
