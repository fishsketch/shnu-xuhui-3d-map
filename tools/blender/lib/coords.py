"""Coordinate & polygon geometry helpers (Three.js metric [x, z] <-> Blender [X, Y, Z])."""
from __future__ import annotations

import math
from typing import Sequence

Pt2 = tuple[float, float]


def three_to_blender_poly(poly: Sequence[Sequence[float]], center: Sequence[float]) -> list[Pt2]:
    """Convert Three.js [x, z] (+X East, +Z South) to Blender [X, Y] (+X East, +Y North) around center."""
    cx, cz = float(center[0]), float(center[1])
    pts = [(float(p[0]) - cx, -(float(p[1]) - cz)) for p in poly]
    # Remove duplicate closing point if present
    if len(pts) > 2 and math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 1e-4:
        pts.pop()
    return ensure_ccw(pts)


def signed_area(poly: Sequence[Pt2]) -> float:
    area = 0.0
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        area += x1 * y2 - x2 * y1
    return 0.5 * area


def ensure_ccw(poly: Sequence[Pt2]) -> list[Pt2]:
    pts = list(poly)
    if signed_area(pts) < 0:
        pts.reverse()
    return pts


def compute_obb_frame(poly: Sequence[Pt2]) -> tuple[float, float, float, float, float]:
    """
    Compute dominant orientation angle (radians in Blender XY), center (cx, cy),
    and extent (width_along_dir, depth_perp) using the longest edge as primary axis.
    """
    best_len = -1.0
    best_ang = 0.0
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        L = math.hypot(x2 - x1, y2 - y1)
        if L > best_len:
            best_len = L
            best_ang = math.atan2(y2 - y1, x2 - x1)

    ca, sa = math.cos(-best_ang), math.sin(-best_ang)
    us = [p[0] * ca - p[1] * sa for p in poly]
    vs = [p[0] * sa + p[1] * ca for p in poly]
    umin, umax = min(us), max(us)
    vmin, vmax = min(vs), max(vs)
    uc, vc = 0.5 * (umin + umax), 0.5 * (vmin + vmax)
    ca2, sa2 = math.cos(best_ang), math.sin(best_ang)
    cx = uc * ca2 - vc * sa2
    cy = uc * sa2 + vc * ca2
    return best_ang, cx, cy, (umax - umin), (vmax - vmin)


def frame_point(cx: float, cy: float, angle: float, u: float, v: float) -> Pt2:
    """Transform local (u along facade, v outward/inward) into Blender XY."""
    ca, sa = math.cos(angle), math.sin(angle)
    return (cx + u * ca - v * sa, cy + u * sa + v * ca)
