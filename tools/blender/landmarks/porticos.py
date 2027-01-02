"""Porticos with the same local frame, column spacing and stair runs as the walk mesh."""
import json
from pathlib import Path

PORTICOS = json.loads((Path(__file__).resolve().parents[3] / "assets-src/landmarks/porticos.json").read_text())


def build_portico(wall, building):
    spec = PORTICOS[building]
    width, door, depth = spec["canopyW"], spec["doorW"], spec["depth"]
    h, t = spec["canopyY"], spec["canopyThick"]
    count, pier = spec["columns"], spec["pillarW"]
    for k in range(4):
        sh = 0.75 * (1 - k / 4)
        wall.box("plinth", 0, (k+0.5)*2.15/4, sh/2, door+1+k*0.22, 2.15/4, sh)
    wall.box("trim", 0, depth/2-0.15, h+t/2, width, depth, t)
    wall.box("roof_flat", 0, depth/2-0.15, h+t+0.025, width-0.36, depth-0.35, 0.05)
    wall.box("wall", 0, depth/2-0.15, h+t-0.06, width+0.21, depth+0.22, 0.13)
    for k in range(count):
        u = (k/(count-1)-0.5)*(width-1.6)
        wall.box("wall", u, depth-0.7, h/2, pier, pier, h)
        if wall.detail != "lod2":
            wall.box("plinth", u, depth-0.7, 0.21, pier+0.07, pier+0.07, 0.42)
            wall.box("trim", u, depth-0.7, h-0.11, pier+0.13, pier+0.13, 0.22)
    wall.ribbon(0, 2.19, door, 2.84, pitch=1.12, frame="mullion", v=0.16)
    wall.ribbon(0, (3.8+h)/2, door, h-3.8, pitch=2.2, glass="frost", v=0.17)
    if wall.detail != "lod0":
        return
    for side in (-1, 1):
        wall.box("trim", side*(door/2+0.14), 0.19, h/2, 0.28, 0.41, h)
        for u in (0.1, door/3-0.1, door/3+0.1):
            wall.box("trim", side*u, 0.37, 1.8, 0.035, 0.075, 0.62)
    for i in range(4):
        wall.box("frost", (i-1.5)*3.1, depth*0.49, h-0.028, 1.05, 0.28, 0.06)
