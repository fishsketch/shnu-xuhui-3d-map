"""
Original seamless procedural PBR texture generator for SHNU Xuhui 3D Campus Map.
Reads art/palette.json and writes 1024x1024 seamless albedo, roughness, and normal maps
into assets-src/textures/, plus crisp local signage textures.
Zero external assets downloaded.
"""
from __future__ import annotations

import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
PALETTE_PATH = ROOT / "art" / "palette.json"
OUT_DIR = ROOT / "assets-src" / "textures"
PUB_TEX_DIR = ROOT / "public" / "assets" / "textures"
SIZE = 512


def load_palette() -> dict[str, tuple[int, int, int]]:
    data = json.loads(PALETTE_PATH.read_text(encoding="utf-8"))
    colors: dict[str, tuple[int, int, int]] = {}
    for entry in data.get("palette", []):
        hx = entry["hex"].lstrip("#")
        colors[entry["id"]] = (int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16))
    for k, entry in data.get("groundAndContext", {}).items():
        hx = entry["hex"].lstrip("#")
        colors[k] = (int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16))
    return colors


def tileable_noise(size: int, grid: int, seed: int) -> np.ndarray:
    """Periodic bilinear value noise in [0, 1] for seamless tiling."""
    rng = np.random.default_rng(seed)
    coarse = rng.random((grid, grid), dtype=np.float32)
    y = np.linspace(0, grid, size, endpoint=False, dtype=np.float32)
    x = np.linspace(0, grid, size, endpoint=False, dtype=np.float32)
    yi = np.floor(y).astype(np.int32)
    xi = np.floor(x).astype(np.int32)
    yf = (y - yi)[:, None]
    xf = (x - xi)[None, :]
    y0 = yi % grid
    y1 = (yi + 1) % grid
    x0 = xi % grid
    x1 = (xi + 1) % grid
    c00 = coarse[np.ix_(y0, x0)]
    c10 = coarse[np.ix_(y0, x1)]
    c01 = coarse[np.ix_(y1, x0)]
    c11 = coarse[np.ix_(y1, x1)]
    top = c00 * (1.0 - xf) + c10 * xf
    bot = c01 * (1.0 - xf) + c11 * xf
    return top * (1.0 - yf) + bot * yf


def fbm_tileable(size: int, octaves: tuple[int, ...], seed: int) -> np.ndarray:
    acc = np.zeros((size, size), dtype=np.float32)
    w_sum = 0.0
    w = 1.0
    for idx, g in enumerate(octaves):
        acc += tileable_noise(size, g, seed + idx * 97) * w
        w_sum += w
        w *= 0.5
    return acc / w_sum


def height_to_normal(height: np.ndarray, strength: float = 3.0) -> Image.Image:
    """Convert periodic heightmap in [0, 1] to OpenGL tangent-space normal map."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = dy  # OpenGL +Y up
    nz = np.ones_like(height)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-8
    rgb = np.stack([(nx / norm) * 0.5 + 0.5, (ny / norm) * 0.5 + 0.5, (nz / norm) * 0.5 + 0.5], axis=-1)
    return Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB")


def save_pbr(name: str, albedo: np.ndarray, rough: np.ndarray, height: np.ndarray, normal_strength: float = 2.5) -> None:
    albedo_img = Image.fromarray(np.clip(albedo, 0, 255).astype(np.uint8), mode="RGB")
    rough_img = Image.fromarray(np.clip(rough * 255.0, 0, 255).astype(np.uint8), mode="L")
    normal_img = height_to_normal(height, normal_strength)
    albedo_img.save(OUT_DIR / f"{name}_albedo.png")
    rough_img.save(OUT_DIR / f"{name}_roughness.png")
    normal_img.save(OUT_DIR / f"{name}_normal.png")
    PUB_TEX_DIR.mkdir(parents=True, exist_ok=True)
    albedo_img.save(PUB_TEX_DIR / f"{name}_albedo.webp", format="WEBP", quality=82)
    normal_img.save(PUB_TEX_DIR / f"{name}_normal.webp", format="WEBP", quality=82)


def gen_red_brick(base_rgb: tuple[int, int, int]) -> None:
    # 16 rows x 8 cols of running-bond bricks per 1024x1024 tile (represents ~2.4m x 2.4m)
    rows, cols = 24, 10
    rng = np.random.default_rng(101)
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    row_f = (yy / SIZE) * rows
    row_i = np.floor(row_f).astype(np.int32)
    row_local = row_f - row_i
    col_f = (xx / SIZE) * cols + 0.5 * (row_i % 2)
    col_i = np.floor(col_f).astype(np.int32) % cols
    col_local = col_f - np.floor(col_f)

    # Mortar mask
    mortar_y = (row_local < 0.13) | (row_local > 0.95)
    mortar_x = (col_local < 0.05) | (col_local > 0.97)
    mortar = mortar_y | mortar_x

    # Per-brick color variation
    brick_var = rng.normal(0.0, 0.075, size=(rows, cols, 3)).astype(np.float32)
    brick_var[:, :, 1] *= 0.8
    brick_var[:, :, 2] *= 0.7
    per_px_var = brick_var[row_i % rows, col_i]

    grain = fbm_tileable(SIZE, (16, 48, 128), 202) - 0.5
    weather = fbm_tileable(SIZE, (6, 16), 303) - 0.5

    base = np.array(base_rgb, dtype=np.float32)[None, None, :]
    brick_col = base * (1.0 + per_px_var + grain[:, :, None] * 0.14 + weather[:, :, None] * 0.08)
    mortar_col = np.array([168.0, 160.0, 148.0], dtype=np.float32)[None, None, :] * (1.0 + grain[:, :, None] * 0.08)

    albedo = np.where(mortar[:, :, None], mortar_col, brick_col)
    rough = np.where(mortar, 0.94, 0.82 + grain * 0.08)
    height = np.where(mortar, 0.25 + grain * 0.05, 0.80 + grain * 0.12 + per_px_var[:, :, 0] * 0.15)
    save_pbr("red_brick", albedo, rough, height, normal_strength=4.0)


def gen_slate_tile(base_rgb: tuple[int, int, int]) -> None:
    """Traditional Chinese dark-slate curved roof tiles (high aerial visibility)."""
    cols = 20  # vertical tile ribs
    rows = 16  # horizontal lap courses
    rng = np.random.default_rng(404)
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    u = (xx / SIZE) * cols
    v = (yy / SIZE) * rows
    col_i = np.floor(u).astype(np.int32) % cols
    row_i = np.floor(v).astype(np.int32) % rows
    uf = u - np.floor(u)
    vf = v - np.floor(v)

    # Curved barrel/pan profile across each tile column + stepped lap at vf
    rib = 0.5 + 0.5 * np.cos((uf - 0.5) * 2.0 * np.pi)
    lap = np.clip(1.0 - vf * 0.65, 0.35, 1.0)
    lap_edge = (vf < 0.09).astype(np.float32)

    tile_var = rng.normal(0.0, 0.06, size=(rows, cols)).astype(np.float32)[row_i, col_i]
    moss = np.clip(fbm_tileable(SIZE, (8, 24, 64), 505) - 0.55, 0.0, 0.45)

    base = np.array(base_rgb, dtype=np.float32)[None, None, :]
    shade = (0.76 + 0.28 * rib + 0.12 * (1.0 - vf) - 0.24 * lap_edge + tile_var)[:, :, None]
    albedo = base * shade
    # Subtle warm/olive dust in tile valleys
    albedo[:, :, 0] += moss * 14.0
    albedo[:, :, 1] += moss * 18.0
    albedo[:, :, 2] += moss * 10.0

    height = np.clip(0.35 + 0.42 * rib + 0.22 * (1.0 - vf) - 0.20 * lap_edge, 0.0, 1.0)
    rough = np.clip(0.68 + 0.14 * (1.0 - rib) + moss * 0.2, 0.45, 0.92)
    save_pbr("slate_tile", albedo, rough, height, normal_strength=5.5)


def gen_plaster(name: str, base_rgb: tuple[int, int, int], rough_base: float, seed: int, panel_grid: int = 0) -> None:
    noise = fbm_tileable(SIZE, (6, 20, 64), seed) - 0.5
    fine = fbm_tileable(SIZE, (64, 160), seed + 17) - 0.5
    base = np.array(base_rgb, dtype=np.float32)[None, None, :]
    albedo = base * (1.0 + noise[:, :, None] * 0.08 + fine[:, :, None] * 0.04)
    height = 0.65 + noise * 0.12 + fine * 0.06
    rough = np.full((SIZE, SIZE), rough_base, dtype=np.float32) + noise * 0.08

    if panel_grid > 0:
        yy, xx = np.mgrid[0:SIZE, 0:SIZE]
        step = SIZE // panel_grid
        seam = ((xx % step) < 3) | ((yy % step) < 3)
        albedo = np.where(seam[:, :, None], albedo * 0.86, albedo)
        height = np.where(seam, height - 0.18, height)
        rough = np.where(seam, np.minimum(0.95, rough + 0.08), rough)

    save_pbr(name, albedo, rough, height, normal_strength=1.8)


def gen_plinth_stone(base_rgb: tuple[int, int, int]) -> None:
    rows, cols = 6, 4
    rng = np.random.default_rng(707)
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    rf = (yy / SIZE) * rows
    ri = np.floor(rf).astype(np.int32)
    cf = (xx / SIZE) * cols + 0.5 * (ri % 2)
    ci = np.floor(cf).astype(np.int32) % cols
    seam = ((rf - ri) < 0.04) | ((cf - np.floor(cf)) < 0.025)
    speckle = fbm_tileable(SIZE, (32, 96, 192), 708) - 0.5
    block_var = rng.normal(0.0, 0.04, size=(rows, cols)).astype(np.float32)[ri % rows, ci]
    base = np.array(base_rgb, dtype=np.float32)[None, None, :]
    albedo = base * (1.0 + block_var[:, :, None] + speckle[:, :, None] * 0.16)
    albedo = np.where(seam[:, :, None], albedo * 0.72, albedo)
    height = np.where(seam, 0.3, 0.75 + speckle * 0.12)
    rough = np.where(seam, 0.90, 0.74 + speckle * 0.10)
    save_pbr("plinth_stone", albedo, rough, height, normal_strength=2.5)


def gen_window_glass(base_rgb: tuple[int, int, int]) -> None:
    yy, _ = np.mgrid[0:SIZE, 0:SIZE]
    v = yy / float(SIZE)
    grad = (0.85 + 0.25 * (1.0 - v))[:, :, None]
    subtle = (fbm_tileable(SIZE, (4, 12), 808) - 0.5)[:, :, None] * 0.18
    base = np.array(base_rgb, dtype=np.float32)[None, None, :]
    albedo = base * (grad + subtle)
    rough = np.full((SIZE, SIZE), 0.12, dtype=np.float32) + np.abs(subtle[:, :, 0]) * 0.15
    height = np.full((SIZE, SIZE), 0.5, dtype=np.float32)
    save_pbr("window_glass", albedo, rough, height, normal_strength=0.4)


def gen_dark_wood(base_rgb: tuple[int, int, int]) -> None:
    grain = fbm_tileable(SIZE, (4, 32, 96), 909) - 0.5
    base = np.array(base_rgb, dtype=np.float32)[None, None, :]
    albedo = base * (1.0 + grain[:, :, None] * 0.14)
    rough = np.full((SIZE, SIZE), 0.48, dtype=np.float32) + grain * 0.08
    height = 0.6 + grain * 0.1
    save_pbr("dark_wood", albedo, rough, height, normal_strength=1.2)


def gen_dark_brown_granite() -> None:
    """Large-format coursed dark-brown granite cladding for Conference Center & Admin podium."""
    rows, cols = 8, 4
    rng = np.random.default_rng(931)
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    row_f = (yy / SIZE) * rows
    row_i = np.floor(row_f).astype(np.int32)
    row_local = row_f - row_i
    col_f = (xx / SIZE) * cols
    col_i = np.floor(col_f).astype(np.int32) % cols
    col_local = col_f - np.floor(col_f)

    seam = (row_local < 0.04) | (row_local > 0.96) | (col_local < 0.025) | (col_local > 0.975)
    tile_var = rng.normal(0.0, 0.045, size=(rows, cols, 3)).astype(np.float32)
    per_px = tile_var[row_i % rows, col_i]
    grain = fbm_tileable(SIZE, (16, 64), 932) - 0.5
    base = np.array([87.0, 74.0, 69.0], dtype=np.float32)[None, None, :]
    stone = base * (1.0 + per_px + grain[:, :, None] * 0.10)
    seam_col = np.array([48.0, 40.0, 38.0], dtype=np.float32)[None, None, :]
    albedo = np.where(seam[:, :, None], seam_col, stone)
    rough = np.where(seam, 0.85, 0.52 + grain * 0.08)
    height = np.where(seam, 0.35, 0.78 + grain * 0.08)
    save_pbr("dark_brown_granite", albedo, rough, height, normal_strength=2.4)


def gen_frosted_glass() -> None:
    """Milky-mint frosted glass curtain wall with subtle vertical mullion seams."""
    cols = 4
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    col_f = (xx / SIZE) * cols
    col_local = col_f - np.floor(col_f)
    seam = (col_local < 0.025) | (col_local > 0.975)
    grad = 0.93 + 0.10 * (1.0 - yy / SIZE)
    fine = fbm_tileable(SIZE, (24, 96), 945) - 0.5
    base = np.array([216.0, 230.0, 224.0], dtype=np.float32)[None, None, :]
    glass = base * (grad[:, :, None] + fine[:, :, None] * 0.04)
    seam_col = np.array([62.0, 66.0, 70.0], dtype=np.float32)[None, None, :]
    albedo = np.where(seam[:, :, None], seam_col, glass)
    rough = np.where(seam, 0.55, 0.28 + np.abs(fine) * 0.06)
    height = np.where(seam, 0.35, 0.65)
    save_pbr("frosted_glass", albedo, rough, height, normal_strength=1.0)


def gen_sign_plaque(filename: str, text: str, bg_hex: str, fg_hex: str) -> None:
    w, h = 512, 128
    img = Image.new("RGB", (w, h), bg_hex)
    draw = ImageDraw.Draw(img)
    font_size = min(58, max(28, int((w - 56) / max(1, len(text)) * 0.95)))
    font = None
    for candidate in [
        r"C:\Windows\Fonts\simhei.ttf",
        r"C:\Windows\Fonts\msyhbd.ttc",
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\simsun.ttc",
    ]:
        if Path(candidate).exists():
            try:
                font = ImageFont.truetype(candidate, font_size)
                break
            except Exception:
                pass
    if font is None:
        font = ImageFont.load_default()
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.rectangle([8, 8, w - 8, h - 8], outline=fg_hex, width=4)
    draw.text(((w - tw) / 2 - bbox[0], (h - th) / 2 - bbox[1]), text, fill=fg_hex, font=font)
    img.save(OUT_DIR / filename)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pal = load_palette()
    gen_red_brick(pal["shnu_red_brick"])
    gen_slate_tile(pal["slate_roof_tile"])
    gen_plaster("ochre_stucco", pal["yijiao_ochre_stucco"], 0.84, 111)
    gen_plaster("cream_plaster", pal["warm_cream_plaster"], 0.78, 222)
    gen_plaster("concrete_canopy", pal["concrete_canopy"], 0.82, 333, panel_grid=4)
    gen_plaster("red_gable", pal["chinese_red_gable"], 0.82, 444)
    gen_plaster("wenyuan_terracotta", pal["wenyuan_terracotta"], 0.76, 451, panel_grid=8)
    gen_plaster("xiafei_rust_clad", pal["xiafei_rust_clad"], 0.68, 452, panel_grid=6)
    gen_plaster("sandstone_tower", pal["sandstone_tower"], 0.76, 453, panel_grid=8)
    gen_plaster("travertine_stone", pal["travertine_stone"], 0.74, 454, panel_grid=4)
    gen_plaster("dark_concrete", (94, 97, 102), 0.82, 455, panel_grid=4)
    gen_plaster("dorm_plaster", (229, 219, 201), 0.80, 456, panel_grid=6)
    gen_plaster("city_wall_cool", (212, 215, 218), 0.84, 457, panel_grid=4)
    gen_plaster("ground_asphalt", pal["asphalt_road"], 0.88, 555)
    gen_plaster("ground_grass", pal["campus_lawn"], 0.92, 666)
    gen_plaster("ground_track_red", pal["track_terracotta"], 0.84, 777)
    gen_plinth_stone(pal["granite_plinth"])
    gen_window_glass(pal["glass_day_slate"])
    gen_dark_wood(pal["window_mullion_dark"])
    gen_dark_brown_granite()
    gen_frosted_glass()
    gen_sign_plaque("sign_yijiao.png", "第一教学大楼", "#4A3E38", "#E6C165")
    gen_sign_plaque("sign_wenyuan.png", "文 苑 楼", "#8F3F34", "#F2CE72")
    gen_sign_plaque("sign_xiafei.png", "霞 棐 剧 院", "#7A2D23", "#F2CE72")
    gen_sign_plaque("sign_concert.png", "音 乐 厅", "#3E3632", "#F2CE72")
    gen_sign_plaque("sign_jiaoyuan.png", "教 苑 楼", "#E9E3D5", "#6E3427")
    gen_sign_plaque("sign_lib_main.png", "上海师范大学图书馆", "#D2CDC2", "#7C342B")
    gen_sign_plaque("sign_lib_old.png", "零 点 书 房", "#3B3F45", "#EBC978")
    gen_sign_plaque("sign_no5.png", "对外汉语学院 ICCS", "#8F3F34", "#F0CE74")
    gen_sign_plaque("sign_ball_gym.png", "球 类 馆", "#E8E3D8", "#9A7428")
    gen_sign_plaque("sign_west_conf.png", "会议中心 · 校史馆", "#4A3F3B", "#E8C97E")
    gen_sign_plaque("sign_admin.png", "综 合 办 公 楼", "#4A3F3B", "#EED082")
    gen_sign_plaque("sign_gate_west.png", "上 海 师 范 大 学", "#2A2826", "#E8C266")
    gen_sign_plaque("sign_gate_east.png", "上海师范大学", "#EFE8DA", "#9B1B1B")
    gen_sign_plaque("sign_erjiao.png", "第二教学大楼", "#7A2D24", "#F4D480")
    gen_sign_plaque("sign_wujiao.png", "第五教学大楼", "#3A3430", "#F2D482")
    gen_sign_plaque("sign_liujiao.png", "第六教学大楼 · 商学院", "#802E24", "#F4D684")
    gen_sign_plaque("sign_math_east.png", "数 学 楼", "#7A2D24", "#F4D684")
    gen_sign_plaque("sign_math_bldg.png", "化学实验楼", "#7A2D24", "#F4D684")
    gen_sign_plaque("sign_tihua.png", "体 化 楼", "#383A40", "#F4DA92")
    gen_sign_plaque("sign_xiangzhang.png", "香 樟 苑", "#8E3628", "#F8E098")
    gen_sign_plaque("sign_badminton.png", "羽 毛 球 馆", "#2E3844", "#F4E0A0")
    gen_sign_plaque("sign_sanjiao.png", "第三教学大楼", "#843026", "#F6DA8A")
    gen_sign_plaque("sign_sijiao.png", "文 馨 楼 · 四教", "#3A3632", "#F4D88A")
    gen_sign_plaque("sign_ziweiyuan.png", "紫 薇 苑", "#8A2E26", "#F8E298")
    gen_sign_plaque("sign_foreign_n.png", "外语北大楼", "#7A2D24", "#F4D684")
    gen_sign_plaque("sign_foreign_s.png", "外语南大楼", "#7A2D24", "#F4D684")
    gen_sign_plaque("sign_lib_arts.png", "文科实验楼", "#7E2E26", "#F6DC8E")
    gen_sign_plaque("sign_gate_life.png", "西部学生生活区 · 学人路门", "#2B3038", "#F0CE74")
    gen_sign_plaque("sign_gate_east_south.png", "上海师范大学 · 钦州南路门", "#8B2D24", "#F5D684")
    gen_sign_plaque("sign_gate_east_n.png", "东区北桥门", "#2B3038", "#EFE4C4")
    gen_sign_plaque("sign_gate_east_s.png", "东区南桥门", "#2B3038", "#EFE4C4")
    gen_sign_plaque("sign_gate_west_ne.png", "桂林路东北门", "#2B3038", "#EFE4C4")
    gen_sign_plaque("sign_gate_hospital.png", "师大新村家属门", "#2B3038", "#EFE4C4")
    print(f"Generated PBR textures in {OUT_DIR} and WebP shared bank in {PUB_TEX_DIR}")


if __name__ == "__main__":
    main()
