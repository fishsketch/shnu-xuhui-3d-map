"""Run the actual Three.js scene with Playwright. Nothing is added to the app bundle."""
import json
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BUILD_TEST = r"""
import fs from 'node:fs';
import { build } from 'esbuild';
const main = fs.readFileSync('src/main.ts','utf8').replace(/import '[^']+\.css';/g,'');
const anchor='debug.frame = render;';
if (!main.includes(anchor)) throw Error('找不到场景初始化位置，请同步更新测试入口');
const contents = [
  "import { getRoadNetwork } from './data/roadNetwork';",
  "import { LAKE_BRIDGE } from './data/lakeBridge';",
  main.replace(anchor,anchor+' window.testScene={roamCtrl,terrain,net:getRoadNetwork(),built,pathfinder,hud,minimap,environment,osm:OSM_CAMPUS,renderer,scene,deck:LAKE_BRIDGE};'),
].join('\n');
const r=await build({stdin:{contents,resolveDir:process.cwd()+'/src',loader:'ts'},bundle:true,write:false,format:'iife'});
process.stdout.write(r.outputFiles[0].text);
"""
bundle = subprocess.check_output(
    ["node", "--input-type=module", "-e", BUILD_TEST], cwd=ROOT, encoding="utf-8"
)
errors = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True, args=["--enable-unsafe-swiftshader"])
    page = browser.new_page(viewport={"width": 880, "height": 560})
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.goto("about:blank?quality=low")
    page.set_content('<div id="app"></div>')
    page.add_script_tag(content=bundle)
    page.wait_for_function("window.testScene !== undefined", timeout=45000)
    stats = page.evaluate((ROOT / "scripts" / "scene-check.js").read_text(encoding="utf-8"))
    browser.close()

print(json.dumps(stats, ensure_ascii=False, indent=2))
if errors or stats["failures"]:
    raise SystemExit("场景回归失败 " + str(errors[:5]))
print("场景回归通过")
