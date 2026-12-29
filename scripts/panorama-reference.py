"""读取校方徐汇全景页面明示的静态图片，仅供离线实景对照，不运行 Flash，不进入前端构建。"""
import argparse
import json
import re
import struct
import zlib
from pathlib import Path
from urllib.parse import urljoin
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1] / "official-data"
OUT = ROOT / "panorama-reference"
SITE = "https://ditu.shnu.edu.cn"
FACES = ("front", "right", "back", "left", "up", "down")


def get_faces(content):
    # SWF 标准容器。只取 DefineBinaryData 里按文件名存储的六张 JPEG。
    if content[:3] not in (b"CWS", b"FWS") or len(content) < 9:
        raise ValueError("不是校方页面中的 CWS/FWS 资源，请检查校园网连接")
    body = zlib.decompress(content[8:]) if content[:3] == b"CWS" else content[8:]
    if len(body) + 8 != int.from_bytes(content[4:8], "little"):
        raise ValueError("文件长度不符")
    offset = ((body[0] >> 3) * 4 + 5 + 7) // 8 + 4
    faces = {}
    while offset + 2 <= len(body):
        header, = struct.unpack_from("<H", body, offset)
        offset += 2
        size = header & 63
        if size == 63:
            size, = struct.unpack_from("<I", body, offset)
            offset += 4
        if header >> 6 == 87 and size >= 20:
            length, = struct.unpack_from("<H", body, offset + 6)
            start = offset + 8 + length
            path = body[offset + 8:start]
            found = re.search(rb"/([0-5])\.jpg$", path)
            if found:
                count, = struct.unpack_from("<I", body, start)
                picture = body[start + 12:start + 12 + count]
                if picture.startswith(b"\xff\xd8\xff") and picture.endswith(b"\xff\xd9"):
                    faces[FACES[int(found[1])]] = picture
        offset += size
    if set(faces) != set(FACES):
        raise ValueError(f"缺少 {set(FACES) - set(faces)}")
    return faces


def reference(item, offline):
    page = Path(item["viewerUrl"]).name
    text = (ROOT / "panoramas" / page).read_text("utf-8", errors="replace")
    link = re.search(r'embedpano\(\{swf:"([0-9_]+\.swf)"', text)
    if not link:
        raise ValueError("页面中无静态全景链接")
    url = urljoin(SITE + item["viewerUrl"], link[1])
    dest = OUT / str(int(item["id"]))
    if not all((dest / f"{face}.jpg").is_file() for face in FACES):
        if offline:
            raise ValueError("本地六面图不完整")
        with urlopen(url, timeout=22) as reply:
            faces = get_faces(reply.read())
        dest.mkdir(parents=True, exist_ok=True)
        for face, data in faces.items():
            (dest / f"{face}.jpg").write_bytes(data)
    sizes = {}
    for face in FACES:
        img = (dest / f"{face}.jpg").read_bytes()
        if not (img.startswith(b"\xff\xd8\xff") and img.endswith(b"\xff\xd9")):
            raise ValueError(f"{face} 图片损坏")
        sizes[face] = len(img)
    return {**item, "source": url, "jpegBytes": sizes}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="只核验本地文件")
    args = parser.parse_args()
    items = json.loads((ROOT / "xuhui-panoramas.json").read_text("utf-8"))["items"]
    manifest = []
    for item in sorted(items, key=lambda x: (x["id"] not in (64280, 64284, 64281, 64285), -x["id"])):
        try:
            manifest.append(reference(item, args.offline))
            print(item["id"], item["name"], "OK", flush=True)
        except (OSError, ValueError, zlib.error, struct.error) as err:
            print(item["id"], item["name"], err, flush=True)
    if len(manifest) != len(items):
        raise SystemExit("未取得全部全景。已缓存完整点位，重试将跳过这些点位。")
    report = {"source": SITE, "note": "上海师范大学校园实景，仅供本地核对。文件名标注 2013 年。方向相对于原始全景，不指示地理北方。", "items": manifest}
    (OUT / "index.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(f"已核验 {len(manifest)} 个点位，共 {len(manifest)*6} 张静态图。")
