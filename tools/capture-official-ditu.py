"""
Optional helper to capture zoomed 2.5D screenshots from SHNU's official map (ditu.shnu.edu.cn).
Requires campus network or SHNU VPN; skips cleanly if blocked by off-campus prompt.
"""
from __future__ import annotations

import sys
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "art" / "refs" / "official-ditu"
URL = "https://ditu.shnu.edu.cn/"


def main() -> None:
    try:
        with urllib.request.urlopen(URL, timeout=6) as resp:
            html = resp.read().decode("utf-8", errors="ignore")
        if "访问提示" in html:
            print("ditu.shnu.edu.cn blocked (off-campus / VPN required). Connect SHNU VPN and retry.")
            sys.exit(2)
    except Exception as exc:
        print(f"Cannot reach {URL}: {exc}")
        sys.exit(2)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1600, "height": 1000})
        page.goto(URL, wait_until="networkidle", timeout=30000)
        time.sleep(2.5)
        page.screenshot(path=str(OUT_DIR / "xuhui-overview.png"))
        browser.close()
    print(f"Captured official 2.5D map overview to {OUT_DIR}")


if __name__ == "__main__":
    main()
