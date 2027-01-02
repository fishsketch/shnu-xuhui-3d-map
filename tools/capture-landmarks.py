"""Capture matched street and roof views of the built scene. Run after npm run build."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/playwright/east-west'
# name: (required detailed asset, eye XYZ, target XYZ)
VIEWS = {
    'cycles': ('jiaoyuan', [162, 1.55, 33], [167, 1.35, 39]),
    'bench': ('xuesi-pavilion', [350, 1.6, 44.6], [352, .68, 48.6]),
    'seating': ('xuesi-pavilion', [349.4, 1.36, 47.42], [352, .58, 48.6]),
    'trees': ('gate-west', [56, 1.72, -39.7], [40, 1.12, -34.8]),
    'shore': ('xuesi-pavilion', [293.3, 1.6, -54.2], [296, .84, -58.3]),
    'guilin': ('gate-west', [74, 1.7, -49], [80, 1.4, -36]),
    'gate': ('gate-west', [97, 1.85, -42.3], [69.8, 4.35, -38.8]),
    'screen': ('gate-west', [82, 2.3, -49.3], [68.5, 3.25, -48]),
    'library': ('west-lib-main', [-275.5, 2.2, -135.7], [-299, 6.7, -149]),
    'library-court': ('west-lib-main', [-281.5, 2.6, -121.5], [-308, 8.6, -136]),
    'stacks': ('west-lib-main', [-268, 51, -75], [-333, 11, -135]),
    'tower': ('jiaoyuan', [194, 3, 43], [212, 19.8, 5]),
    'court': ('jiaoyuan', [191, 1.8, 32], [223.6, 7.3, 28]),
    'garden': ('jiaoyuan', [188, 2.1, 21.6], [223.6, 7.3, 24]),
    'inscription': ('west-lib-main', [-288.8, 1.9, -126.2], [-296, 1.65, -131.2]),
    'canal': ('jiaoyuan', [125, 6, 81], [182, 14, 27]),
    'college': ('jiaoyuan', [134, 66, 98], [205, 12, 29]),
    'avenue': ('gate-west', [55, 2.4, -36.6], [-42, 5, -24]),
    'reading': ('west-lib-main', [-278, 1.75, -111], [-305, 11.2, -143]),
}
class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

def capture(dest, names):
    dest.mkdir(parents=True, exist_ok=True)
    errors, result = [], {}
    with ThreadingHTTPServer(('127.0.0.1',0), partial(Handler, directory=str(ROOT/'dist'))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser = pw.chromium.launch(args=['--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width':1280,'height':720})
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text[:200]) if m.type=='error' else None)
        page.on('response',lambda r:errors.append(f'{r.status} {r.url}') if r.status>=400 else None)
        # Manually advance the scene for repeatable stills without saturating software WebGL.
        page.add_init_script("""const raf=window.requestAnimationFrame.bind(window),timer=window.setInterval.bind(window);
          window.requestAnimationFrame=cb=>window.__campusDebug?.frame?0:raf(cb);
          window.setInterval=(fn,ms,...a)=>ms===150?0:timer(fn,ms,...a);""")
        time = 'night' if dest.name=='night' else 'day'
        page.goto(f'http://127.0.0.1:{server.server_port}/?quality=high&time={time}',wait_until='domcontentloaded')
        page.wait_for_function("!!window.__campusDebug?.frame",polling=200,timeout=90000)
        page.evaluate("()=>window.__campusDebug.glbReady")
        page.evaluate("""()=>{const d=window.__campusDebug; d.orbit.setEnabled(false);
          const e=d.renderer.domElement;document.body.appendChild(e);e.style='position:fixed;inset:0;z-index:9999999;display:block';}""")
        for name in names:
            landmark, eye, target = VIEWS[name]
            page.evaluate("""([eye,target])=>{const d=window.__campusDebug;d.camera.position.set(...eye);
              d.orbit.controls.target.set(...target);d.camera.lookAt(d.orbit.controls.target);d.frame()}""",[eye,target])
            page.wait_for_function("""id=>window.__campusDebug.scene.getObjectByName('glb-'+id)?.children.some(
                c=>c.visible&&c.children[0].name.includes('lod0'))""",arg=landmark,polling=200,timeout=90000)
            page.wait_for_timeout(2200)
            result[name] = page.evaluate("""()=>{const d=window.__campusDebug;d.frame();
              const gl=d.renderer.getContext(), {calls,triangles}=window.__campusStats;
              return {calls,triangles,glError:gl.getError(),models:d.scene.getObjectByName('campus-glb-buildings')
                .children.filter(g=>g.children.filter(m=>m.visible).length===1).length}}""")
            page.screenshot(path=str(dest/(name+'.png')),timeout=90000)
            print(name, result[name], flush=True)
            if result[name]['glError'] or result[name]['models']!=45:
                errors.append('WebGL or incomplete assets: '+name)
        browser.close()
        server.shutdown()
    (dest/'stats.json').write_text(json.dumps(dict(views=result,errors=errors),indent=2),encoding='utf-8')
    if errors:
        raise RuntimeError(errors)

if __name__=='__main__':
    capture(OUT / sys.argv[1], sys.argv[2:] or VIEWS.keys())
