"""
Capture live WebGL P3-B Batch 2 (West Campus Core Landmarks + East Clipping Fixes)
screenshots & __campusStats from Vite build (dist/) via Python HTTP server + Playwright.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "docs" / "p3b-west"
OUT_DIR.mkdir(parents=True, exist_ok=True)

HIGH_VIEWS = [
    ("web-east-fix-check.png", [140, 56, 60, 222, 12]),
    ("web-west-libs.png", [-272, 34, -85, -330, -112]),
    ("web-no5-yijiao.png", [-42, 22, -40, -76, -66]),
    ("web-ball-admin.png", [-34, 42, 82, 24, 76]),
    ("web-west-conf.png", [32, 28, 146, 68, 102]),
    ("web-west-aerial.png", [-160, 195, 225, -135, -25]),
]


def main() -> None:
    srv = subprocess.Popen(
        [sys.executable, "-m", "http.server", "4179", "--bind", "127.0.0.1", "-d", str(ROOT / "dist")],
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

            # 1. Mid overview stats
            page.goto("http://127.0.0.1:4179/?view=-10,710,685,-10,20&quality=mid", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("window.__campusDebug && window.__campusDebug.frame && window.__campusDebug.glbReady", timeout=60000)
            page.evaluate("() => window.__campusDebug.glbReady")
            page.evaluate("() => { window.__campusDebug.frame(); window.__campusDebug.frame(); }")
            mid_stats = page.evaluate("() => window.__campusStats")
            print(f"Mid overview stats: calls={mid_stats['calls']}, tris={mid_stats['triangles']}, frameMs={mid_stats['frameMs']}", flush=True)

            # 2. High quality 6 verification views
            page.goto("http://127.0.0.1:4179/?view=140,56,60,222,12&quality=high", wait_until="domcontentloaded", timeout=30000)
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
                results.append({"file": fname, "view": v, "stats": stats, "pngBytes": out_png.stat().st_size})
                print(f"Captured {fname}: calls={stats['calls']}, tris={stats['triangles']}, frameMs={stats['frameMs']}", flush=True)

            browser.close()
        (OUT_DIR / "stats.json").write_text(
            json.dumps({"errors": errors, "midOverview": mid_stats, "views": results}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        if errors:
            print("ERRORS:", errors)
            sys.exit(1)
        print("All 6 P3-B West + Fix captures succeeded with 0 errors!")
    finally:
        srv.terminate()
        srv.wait(timeout=5)


if __name__ == "__main__":
    main()
