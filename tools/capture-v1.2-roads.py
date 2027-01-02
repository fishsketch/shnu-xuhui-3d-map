"""
Targeted v1.2 Road Realignment Visual Verification Capture -> docs/v1.2-roads/.
Captures 4 targeted views with 0 JS/WebGL errors.
"""
from __future__ import annotations

import json
import socket
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "docs" / "v1.2-roads"
OUT_DIR.mkdir(parents=True, exist_ok=True)

VIEWS = [
    ("01-east-lawn-lake.png", [195, 130, 85, 240, -45]),
    ("02-west-north-roads.png", [-180, 145, 5, -185, -125]),
    ("03-west-south-xiangzhang.png", [-260, 135, 290, -270, 155]),
    ("04-campus-overview-roads.png", [-10, 710, 685, -10, 20]),
]


def wait_port(host: str, port: int, timeout: float = 15.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.5):
                return
        except OSError:
            time.sleep(0.2)
    raise RuntimeError(f"Server {host}:{port} not ready")


def main() -> None:
    srv = subprocess.Popen(
        [sys.executable, "-m", "http.server", "4183", "--bind", "127.0.0.1", "-d", str(ROOT / "dist")],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    wait_port("127.0.0.1", 4183)
    errors: list[str] = []
    results = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--enable-unsafe-swiftshader"])
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda e: (errors.append(f"pageerror: {e}"), print(f"PAGEERROR: {e}", flush=True)))
            page.on("console", lambda m: (errors.append(f"console.{m.type}: {m.text}"), print(f"CONSOLE.{m.type}: {m.text}", flush=True)) if m.type == "error" else None)

            page.goto("http://127.0.0.1:4183/?view=-10,710,685,-10,20&quality=high", wait_until="domcontentloaded", timeout=30000)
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
    finally:
        srv.terminate()
        srv.wait(timeout=5)


if __name__ == "__main__":
    main()
