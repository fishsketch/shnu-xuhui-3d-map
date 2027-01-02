"""
Targeted v1.1 Satellite-Calibrated Visual Acceptance Capture -> docs/v1.1-details/.
Captures 8 targeted close-ups (junctions, Sanjiao + XueSi Lake entrance, Xiangzhang plaza,
student-living gate + dorms, Qinzhou composite intersection + South Gate, East dorms + Ziweiyuan,
West core Tihua/Erjiao, and full overview) with 0 JS/WebGL errors.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "docs" / "v1.1-details"
OUT_DIR.mkdir(parents=True, exist_ok=True)

VIEWS = [
    ("01-guanshengyuan-t-junction.png", [22, 68, -110, 74, -173]),
    ("02-sanjiao-lake-entrance.png", [245, 58, -5, 325, -18]),
    ("03-xiangzhang-plaza.png", [-232, 32, 128, -280, 92]),
    ("04-gate-life-dorms.png", [-518, 22, 232, -460, 212]),
    ("05-qinzhou-composite-south-gate.png", [115, 78, 395, 145, 322]),
    ("06-east-dorms-ziweiyuan.png", [360, 76, 65, 415, -12]),
    ("07-west-core-tihua-erjiao.png", [-180, 82, -40, -195, -135]),
    ("08-overview-day.png", [-10, 710, 685, -10, 20]),
]


def main() -> None:
    srv = subprocess.Popen(
        [sys.executable, "-m", "http.server", "4182", "--bind", "127.0.0.1", "-d", str(ROOT / "dist")],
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
            page.on("pageerror", lambda e: (errors.append(f"pageerror: {e}"), print(f"PAGEERROR: {e}", flush=True)))
            page.on("console", lambda m: (errors.append(f"console.{m.type}: {m.text}"), print(f"CONSOLE.{m.type}: {m.text}", flush=True)) if m.type == "error" else None)

            page.goto("http://127.0.0.1:4182/?view=-10,710,685,-10,20&quality=high", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("window.__campusDebug && window.__campusDebug.frame && window.__campusDebug.glbReady", timeout=120000)
            page.evaluate("() => window.__campusDebug.glbReady")

            for fname, v in VIEWS:
                cx, cy, cz, tx, tz = v
                page.evaluate(
                    """([cx, cy, cz, tx, tz]) => {
                        const d = window.__campusDebug;
                        d.camera.position.set(cx, cy, cz);
                        d.orbit.controls.target.set(tx, 5, tz);
                        d.orbit.controls.update();
                        d.frame();
                        d.frame();
                    }""",
                    [cx, cy, cz, tx, tz],
                )
                time.sleep(0.3)
                page.evaluate("() => window.__campusDebug.frame()")
                stats = page.evaluate("() => window.__campusStats")
                out_png = OUT_DIR / fname
                page.screenshot(path=str(out_png), timeout=60000)
                results.append({"file": fname, "view": v, "stats": stats, "pngBytes": out_png.stat().st_size})
                print(f"Captured {fname}: calls={stats['calls']}, tris={stats['triangles']}", flush=True)

            browser.close()

        (OUT_DIR / "stats.json").write_text(
            json.dumps({"errors": errors, "views": results}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        if errors:
            print("ERRORS:", errors)
            sys.exit(1)
        print("All 8 v1.1 close-up captures succeeded with 0 errors!")
    finally:
        srv.terminate()
        srv.wait(timeout=5)


if __name__ == "__main__":
    main()
