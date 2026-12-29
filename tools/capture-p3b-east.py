"""
Capture live WebGL P3-B Batch 1 (East Campus Core Landmarks) screenshots & __campusStats
from Vite build (dist/) via Python HTTP server + Playwright (single page load, 5 camera views).
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "docs" / "p3b-east"
OUT_DIR.mkdir(parents=True, exist_ok=True)

VIEWS = [
    ("web-wenyuan.png", [300, 42, -60, 235, -140]),
    ("web-lake-pavilion.png", [300, 46, 78, 300, -14]),
    ("web-jiaoyuan-canal.png", [105, 68, 95, 205, 18]),
    ("web-xiafei.png", [145, 38, 162, 215, 98]),
    ("web-east-aerial.png", [85, 185, 220, 235, 10]),
]


def main() -> None:
    srv = subprocess.Popen(
        [sys.executable, "-m", "http.server", "4177", "--bind", "127.0.0.1", "-d", str(ROOT / "dist")],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    time.sleep(0.6)
    errors: list[str] = []
    results = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--enable-unsafe-swiftshader"])
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)

            page.goto("http://127.0.0.1:4177/?view=300,42,-60,235,-140&quality=high", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("window.__campusDebug && window.__campusDebug.frame && window.__campusDebug.glbReady", timeout=60000)
            page.evaluate("() => window.__campusDebug.glbReady")

            for fname, v in VIEWS:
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
        (OUT_DIR / "stats.json").write_text(json.dumps({"errors": errors, "views": results}, ensure_ascii=False, indent=2), encoding="utf-8")
        if errors:
            print("ERRORS:", errors)
            sys.exit(1)
        print("All 5 East Campus captures succeeded with 0 errors!")
    finally:
        srv.terminate()
        srv.wait(timeout=5)


if __name__ == "__main__":
    main()
