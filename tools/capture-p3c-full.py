"""
Full Acceptance WebGL Capture for P3-B Batch 3 + P3-C (All L1 + Gates + L2 + L3).
Records overview stats across low/mid/high and captures 8 verification views.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "docs" / "p3c-full"
OUT_DIR.mkdir(parents=True, exist_ok=True)

HIGH_VIEWS = [
    ("web-01-overview.png", [-10, 710, 685, -10, 20]),
    ("web-02-gate-west.png", [102, 16, -34, 70, -39]),
    ("web-03-gate-east-central.png", [22, 118, 88, 122, -42]),
    ("web-04-west-academic.png", [-112, 30, 38, -155, -35]),
    ("web-05-west-dorms.png", [-230, 48, 225, -300, 145]),
    ("web-06-east-core.png", [85, 185, 220, 235, 10]),
    ("web-07-lake-wenyuan.png", [300, 46, 78, 300, -14]),
]


def main() -> None:
    srv = subprocess.Popen(
        [sys.executable, "-m", "http.server", "4180", "--bind", "127.0.0.1", "-d", str(ROOT / "dist")],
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
                page.goto(f"http://127.0.0.1:4180/?view=-10,710,685,-10,20&quality={q}", wait_until="domcontentloaded", timeout=30000)
                page.wait_for_function("window.__campusDebug && window.__campusDebug.frame && window.__campusDebug.glbReady", timeout=60000)
                page.evaluate("() => window.__campusDebug.glbReady")
                page.evaluate("() => { window.__campusDebug.frame(); window.__campusDebug.frame(); }")
                st = page.evaluate("() => window.__campusStats")
                quality_overview[q] = st
                print(f"Overview [{q}]: calls={st['calls']}, tris={st['triangles']}, frameMs={st['frameMs']}", flush=True)

            # 2. High quality 7 daytime views
            page.goto("http://127.0.0.1:4180/?view=-10,710,685,-10,20&quality=high", wait_until="domcontentloaded", timeout=30000)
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
                if fname == "web-01-overview.png":
                    quality_overview["high"] = stats
                out_png = OUT_DIR / fname
                page.screenshot(path=str(out_png), timeout=60000)
                results.append({"file": fname, "quality": "high", "view": v, "stats": stats, "pngBytes": out_png.stat().st_size})
                print(f"Captured {fname}: calls={stats['calls']}, tris={stats['triangles']}, frameMs={stats['frameMs']}", flush=True)

            # 3. Night acceptance view
            page.goto("http://127.0.0.1:4180/?time=night&view=60,38,10,100,-46&quality=mid", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("window.__campusDebug && window.__campusDebug.frame && window.__campusDebug.glbReady", timeout=60000)
            page.evaluate("() => window.__campusDebug.glbReady")
            page.evaluate("() => { window.__campusDebug.frame(); window.__campusDebug.frame(); }")
            night_stats = page.evaluate("() => window.__campusStats")
            night_png = OUT_DIR / "web-08-night-full.png"
            page.screenshot(path=str(night_png), timeout=60000)
            results.append({"file": "web-08-night-full.png", "quality": "mid", "time": "night", "view": [60, 38, 10, 100, -46], "stats": night_stats, "pngBytes": night_png.stat().st_size})
            print(f"Captured web-08-night-full.png: calls={night_stats['calls']}, tris={night_stats['triangles']}", flush=True)

            browser.close()
        (OUT_DIR / "stats.json").write_text(
            json.dumps({"errors": errors, "qualityOverview": quality_overview, "views": results}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        if errors:
            print("ERRORS:", errors)
            sys.exit(1)
        print("All 8 P3-C Full Acceptance captures succeeded with 0 errors!")
    finally:
        srv.terminate()
        srv.wait(timeout=5)


if __name__ == "__main__":
    main()
