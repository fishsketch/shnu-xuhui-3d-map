"""
Capture live WebGL pilot screenshots & __campusStats from Vite preview server.
Asserts 0 JS/WebGL console errors and waits for __campusDebug.glbReady.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "docs" / "pilot"
OUT_DIR.mkdir(parents=True, exist_ok=True)

VIEWS = [
    ("web-yijiao-front.png", "view=-112,22,34,-150,-30&quality=high"),
    ("web-yijiao-aerial.png", "view=-140,120,95,-165,-30&quality=high"),
    ("web-overview.png", "view=-10,710,685,-10,20&quality=mid"),
]


def wait_for_server(url: str, timeout: float = 20.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(0.3)
    raise RuntimeError(f"Server did not become ready at {url}")


def main() -> None:
    proc = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", "4173", "--strictPort"],
        cwd=str(ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        shell=True,
    )
    base_url = "http://127.0.0.1:4173/"
    try:
        wait_for_server(base_url, 20.0)
        results = []
        errors: list[str] = []

        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--enable-unsafe-swiftshader"])
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda exc: errors.append(f"pageerror: {exc}"))
            page.on("console", lambda msg: errors.append(f"console.{msg.type}: {msg.text}") if msg.type == "error" else None)

            for fname, query in VIEWS:
                url = f"{base_url}?{query}"
                page.goto(url, wait_until="domcontentloaded", timeout=30000)
                page.wait_for_function("window.__campusDebug && window.__campusDebug.glbReady", timeout=30000)
                page.evaluate("() => window.__campusDebug.glbReady")
                page.evaluate("() => { window.__campusDebug.frame(); window.__campusDebug.frame(); }")
                time.sleep(0.25)
                page.evaluate("() => { window.__campusDebug.frame(); }")
                stats = page.evaluate("() => window.__campusStats")
                out_png = OUT_DIR / fname
                page.screenshot(path=str(out_png))
                results.append({
                    "file": fname,
                    "query": query,
                    "stats": stats,
                    "pngBytes": out_png.stat().st_size,
                })
                print(f"Captured {fname}: calls={stats['calls']}, tris={stats['triangles']}, frameMs={stats['frameMs']}")

            browser.close()

        summary = {"errors": errors, "views": results}
        (OUT_DIR / "stats.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
        if errors:
            print("ERRORS DETECTED:", errors)
            sys.exit(1)
        print("All live pilot captures succeeded with 0 errors!")
    finally:
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


if __name__ == "__main__":
    main()
