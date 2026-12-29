import json
import math
import os
import shutil

SRC_OSM = r"C:\Users\Administrator\.gemini\antigravity\brain\945345dd-40ae-410b-80ac-5be91484b535\scratch\shnu_xuhui_osm.json"
BACKUP_OSM = os.path.join(os.path.dirname(__file__), "shnu_xuhui_osm.json")
OUT_JSON = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "src", "data", "osmCampus.json"))

LAT0 = 31.1631
LON0 = 121.4140
M_PER_LAT = 111320.0
M_PER_LON = 111320.0 * math.cos(math.radians(LAT0))


def to_xz(lat: float, lon: float) -> list[float]:
    return [round((lon - LON0) * M_PER_LON, 2), round(-(lat - LAT0) * M_PER_LAT, 2)]


def pip(x: float, z: float, poly: list[list[float]]) -> bool:
    inside = False
    n = len(poly)
    for i in range(n):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % n]
        if ((z1 > z) != (z2 > z)) and (x < (x2 - x1) * (z - z1) / (z2 - z1 + 1e-12) + x1):
            inside = not inside
    return inside


def clean_ring(pts: list[list[float]]) -> list[list[float]]:
    if len(pts) >= 2 and abs(pts[0][0] - pts[-1][0]) < 0.05 and abs(pts[0][1] - pts[-1][1]) < 0.05:
        pts = pts[:-1]
    dedup: list[list[float]] = []
    for p in pts:
        if not dedup or math.hypot(p[0] - dedup[-1][0], p[1] - dedup[-1][1]) > 0.2:
            dedup.append(p)
    return dedup


def clip_polyline(pts: list[list[float]], xmin=-580, xmax=560, zmin=-360, zmax=360) -> list[list[float]]:
    out = []
    for x, z in pts:
        cx = max(xmin, min(xmax, x))
        cz = max(zmin, min(zmax, z))
        if not out or math.hypot(cx - out[-1][0], cz - out[-1][1]) > 0.5:
            out.append([cx, cz])
    return out


# 真实核对过的重点地标元数据（按 OSM wayId 精确匹配）
NAMED_LANDMARKS = {
    863132721: {
        "id": "yijiao",
        "name": "第一教学大楼（一教 / 西部6号楼）",
        "shortName": "第一教学楼 (一教)",
        "englishName": "No.1 Teaching Building",
        "aliases": ["第一教学大楼", "一教", "西部6号楼", "生命科学学院", "生科院", "红砖大屋顶"],
        "category": "landmark",
        "style": "yijiao",
        "height": 21.0,
        "isPrimaryLabel": True,
        "description": "建于1955年的徐汇校区精神地标，坐落于西部校园中东部、西部大操场正北侧。红黄相间清水砖墙、底层拱形连廊与中央重檐大屋顶极具辨识度，南侧面向升旗广场与大操场。",
        "highlights": ["1955年历史建筑", "红砖拱廊", "古典歇山大屋顶"],
    },
    863132719: {
        "id": "liujiao",
        "name": "第六教学大楼（商学院）",
        "shortName": "六教 · 商学院",
        "englishName": "No.6 Teaching Building (Business School)",
        "aliases": ["六教", "第六教学楼", "商学院"],
        "category": "academic",
        "style": "modern-academic",
        "height": 22.0,
        "isPrimaryLabel": True,
        "description": "紧邻桂林路100号正门北侧，为商学院所在地，内含阶梯教室、文印中心及校园咖啡空间。",
        "highlights": ["紧邻100号正门", "商学院"],
    },
    863132726: {
        "id": "no5",
        "name": "西部5号楼（对外汉语学院小红楼）",
        "shortName": "5号楼 · 小红楼",
        "englishName": "Building 5 (ICCS)",
        "aliases": ["小红楼", "5号楼", "对外汉语学院", "ICCS"],
        "category": "landmark",
        "style": "classic-brick",
        "height": 13.5,
        "isPrimaryLabel": True,
        "description": "一教正北侧的苏式红砖坡顶小楼，现为对外汉语学院（ICCS）所在地，国际中文教育核心阵地。",
        "highlights": ["苏式小红楼", "对外汉语学院"],
    },
    863132727: {
        "id": "math-building",
        "name": "化学楼（8号楼）",
        "shortName": "化学楼",
        "englishName": "Chemistry Building (Bldg 8)",
        "aliases": ["化学楼", "8号楼", "数学楼", "3号楼", "数学科学研究所"],
        "category": "academic",
        "style": "classic-brick",
        "height": 16.0,
        "isPrimaryLabel": False,
        "description": "平面图标注为化学楼（8号楼），也承担过数学学科教学科研，位于5号楼北侧、六教西北侧。",
        "highlights": ["化学学科", "经典红砖"],
    },
    863132738: {
        "id": "erjiao",
        "name": "第二教学楼（数理学院 / 10号楼）",
        "shortName": "二教 · 数理学院",
        "englishName": "No.2 Teaching Building (Building 10)",
        "aliases": ["二教", "10号楼", "数理学院", "第二教学楼"],
        "category": "academic",
        "style": "modern-academic",
        "height": 20.0,
        "isPrimaryLabel": True,
        "description": "位于西部中北部、一教西北方向与新图书馆东侧，为数理学院及公共教学核心大楼。",
        "highlights": ["数理学院", "公共教学楼"],
    },
    863132735: {
        "id": "no13",
        "name": "13号楼（旅游学院 / 化工研究基地）",
        "shortName": "13号楼 · 旅游学院",
        "englishName": "Building 13 (Tourism & ChemEng)",
        "aliases": ["13号楼", "旅游学院", "智汇楼", "化工"],
        "category": "academic",
        "style": "modern-academic",
        "height": 20.0,
        "isPrimaryLabel": False,
        "description": "位于二教北侧、五教南侧，集旅游学院与化学工程研究基地于一体。",
        "highlights": ["旅游学院", "化工研究基地"],
    },
    863132742: {
        "id": "env-geo",
        "name": "环境与地理科学学院",
        "shortName": "环地学院",
        "englishName": "School of Environmental & Geographical Sciences",
        "aliases": ["环地学院", "地理楼", "环境学院"],
        "category": "academic",
        "style": "modern-academic",
        "height": 22.0,
        "isPrimaryLabel": False,
        "description": "位于西部北缘近漕河泾港处，环境与地理科学教学科研大楼。",
        "highlights": ["6层科研楼", "近北门"],
    },
    863132734: {
        "id": "wujiao",
        "name": "第五教学楼（五教）",
        "shortName": "五教",
        "englishName": "No.5 Teaching Building",
        "aliases": ["五教", "第五教学楼"],
        "category": "academic",
        "style": "modern-academic",
        "height": 18.0,
        "isPrimaryLabel": False,
        "description": "坐落于西部校区最北端边界，紧邻漕河泾港南岸。",
        "highlights": ["北区教学楼", "近漕河泾港"],
    },
    863132752: {
        "id": "west-lib-main",
        "name": "西部图书馆（徐汇主馆）",
        "shortName": "徐汇图书馆主馆",
        "englishName": "Xuhui Main Library",
        "aliases": ["图书馆", "新图书馆", "主馆", "新图", "自习"],
        "category": "academic",
        "style": "library-main",
        "height": 24.0,
        "isPrimaryLabel": True,
        "description": "位于西部校区西北部、二教西侧，经过大修改造焕新重启，内设理工书房、文史书房与丰富研讨空间。",
        "highlights": ["徐汇主馆", "现代采光中庭", "6层书院"],
    },
    863132754: {
        "id": "west-lib-old",
        "name": "西部老图书馆（零点书房）",
        "shortName": "西部老图书馆",
        "englishName": "Old Library (Zero-Hour Study)",
        "aliases": ["老图", "老图书馆", "零点书房"],
        "category": "landmark",
        "style": "library-old",
        "height": 14.0,
        "isPrimaryLabel": False,
        "description": "紧邻新图书馆正南侧，建于1960年，副楼一楼设有深受学子喜爱的“零点书房”。",
        "highlights": ["1960年老馆", "零点书房"],
    },
    863132757: {
        "id": "no9",
        "name": "西部9号楼（生环学院 / 化学系）",
        "shortName": "9号楼 · 生环学院",
        "englishName": "Building 9 (Life Sciences)",
        "aliases": ["9号楼", "生命科学学院", "化学系", "生环"],
        "category": "academic",
        "style": "classic-brick",
        "height": 17.5,
        "isPrimaryLabel": False,
        "description": "位于新图书馆东侧、二教南侧，涵盖生命科学实验室与化学系教学空间。",
        "highlights": ["生命科学", "化学实验"],
    },
    863132715: {
        "id": "ball-gym",
        "name": "西部球类馆 / 校史馆",
        "shortName": "西部球类馆",
        "englishName": "West Gymnasium & History Hall",
        "aliases": ["球类馆", "体育馆", "校史馆", "毕业典礼"],
        "category": "culture",
        "style": "ball-gym",
        "height": 16.0,
        "isPrimaryLabel": True,
        "description": "位于桂林路100号正门南侧、西部操场东侧，大跨度体育场馆，日常开展球类运动并承办大型典礼与招聘会。",
        "highlights": ["大跨度拱顶", "近100号正门"],
    },
    863132713: {
        "id": "west-conference",
        "name": "西部会议中心",
        "shortName": "西部会议中心",
        "englishName": "West Conference Center",
        "aliases": ["会议中心", "报告厅"],
        "category": "culture",
        "style": "modern-academic",
        "height": 14.0,
        "isPrimaryLabel": False,
        "description": "紧邻西部球类馆与西部操场东侧，承担学校重要学术报告会与会议接待。",
        "highlights": ["学术报告厅", "近球类馆"],
    },
    863132710: {
        "id": "admin",
        "name": "西部行政楼",
        "shortName": "西部行政楼",
        "englishName": "Administration Building",
        "aliases": ["行政楼", "校办", "校友会"],
        "category": "academic",
        "style": "modern-academic",
        "height": 19.0,
        "isPrimaryLabel": True,
        "description": "位于西部校区东南角、桂林路西侧，球类馆正南，学校主要党政管理与行政服务机构所在地。",
        "highlights": ["行政办公中枢", "近桂林路"],
    },
    863132771: {
        "id": "xiangzhang",
        "name": "香樟苑食堂",
        "shortName": "香樟苑",
        "englishName": "Camphor Court Canteen",
        "aliases": ["香樟苑", "西部食堂", "教育超市", "食堂"],
        "category": "life",
        "style": "canteen",
        "height": 15.0,
        "isPrimaryLabel": True,
        "description": "西部校区最核心的综合性学生食堂与生活中心，位于西部操场与篮球场西侧，内含风味窗口、烘焙与超市。",
        "highlights": ["西部主食堂", "风味窗口", "教育超市"],
    },
    863132772: {
        "id": "taoliju",
        "name": "桃李居食堂",
        "shortName": "桃李居",
        "englishName": "Taoliju Dining Hall",
        "aliases": ["桃李居", "食堂", "餐厅"],
        "category": "life",
        "style": "canteen",
        "height": 10.0,
        "isPrimaryLabel": False,
        "description": "位于香樟苑正西侧、西八宿舍楼南侧的特色餐饮楼。",
        "highlights": ["近西区宿舍", "特色餐饮"],
    },
    863132776: {
        "id": "danguiyuan",
        "name": "丹桂苑食堂",
        "shortName": "丹桂苑",
        "englishName": "Danguiyuan Canteen",
        "aliases": ["丹桂苑", "食堂"],
        "category": "life",
        "style": "canteen",
        "height": 9.0,
        "isPrimaryLabel": False,
        "description": "位于西部校区西南部、第四学生宿舍正西侧的宽敞食堂。",
        "highlights": ["西南生活区", "美食广场"],
    },
    863132755: {
        "id": "west-art",
        "name": "美术学院设计楼（西部）",
        "shortName": "美院设计楼",
        "englishName": "Fine Arts & Design Building",
        "aliases": ["美术学院", "设计楼"],
        "category": "culture",
        "style": "modern-academic",
        "height": 13.0,
        "isPrimaryLabel": False,
        "description": "位于西部操场与排球场正南侧，承担美术与设计类专业教学创作。",
        "highlights": ["艺术设计工坊", "近操场南侧"],
    },
    863132756: {
        "id": "hospital",
        "name": "上海师范大学校医院",
        "shortName": "校医院",
        "englishName": "University Hospital",
        "aliases": ["校医院", "医务室"],
        "category": "life",
        "style": "modern-academic",
        "height": 12.0,
        "isPrimaryLabel": False,
        "description": "位于西部校区南部宿舍组团中心，为全校师生提供日常医疗保健服务。",
        "highlights": ["师生医疗保障", "近南区宿舍"],
    },

    # ---------- 据官方地图（ditu.shnu.edu.cn）与手绘平面图双重核实的具名楼 ----------
    863132728: {
        "id": "archive", "name": "档案馆", "shortName": "档案馆",
        "englishName": "University Archives", "aliases": ["档案馆", "校史档案"],
        "category": "academic", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "学校档案存放与查询机构，位于西部校区中轴北侧。", "highlights": ["档案查询"],
    },
    863132767: {
        "id": "houqin-center", "name": "后勤实业中心", "shortName": "后勤实业中心",
        "englishName": "Logistics Center", "aliases": ["后勤实业中心楼", "后勤"],
        "category": "academic", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "后勤保障与实业管理中心，位于西部校区西北角。", "highlights": ["后勤服务"],
    },
    863132714: {
        "id": "waibinlou", "name": "外宾楼", "shortName": "外宾楼",
        "englishName": "Foreign Guests Building", "aliases": ["外宾楼", "外宾楼北楼"],
        "category": "life", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "接待来访外宾与专家学者的住宿楼，紧邻西部会议中心。", "highlights": ["外宾接待"],
    },
    863132762: {
        "id": "west-dorm-10", "name": "西十学生宿舍", "shortName": "西十宿舍",
        "englishName": "West Dormitory No.10", "aliases": ["西十", "西十宿舍"],
        "category": "life", "style": "dorm", "height": 18.0, "isPrimaryLabel": False,
        "description": "西部校区学生宿舍。", "highlights": ["学生宿舍"],
    },
    863132650: {
        "id": "east-dorm-4", "name": "东四学生宿舍", "shortName": "东四宿舍",
        "englishName": "East Dormitory No.4", "aliases": ["东四", "东四宿舍"],
        "category": "life", "style": "dorm", "height": 18.0, "isPrimaryLabel": False,
        "description": "东部校区学生宿舍。", "highlights": ["学生宿舍"],
    },
    863132779: {
        "id": "west-dorm-2s", "name": "西二南学生宿舍", "shortName": "西二南宿舍",
        "englishName": "West Dormitory No.2 South", "aliases": ["西二南", "西二南宿舍"],
        "category": "life", "style": "dorm", "height": 15.0, "isPrimaryLabel": False,
        "description": "西部校区学生宿舍。", "highlights": ["学生宿舍"],
    },
    863132656: {
        "id": "intl-teacher-edu", "name": "国际教师教育中心", "shortName": "教师教育中心",
        "englishName": "International Teacher Education Center", "aliases": ["教师教育中心", "国际教师教育中心"],
        "category": "academic", "style": "modern-academic", "height": 15.0, "isPrimaryLabel": False,
        "description": "教师教育与培训的国际交流中心，位于东部校区南部。", "highlights": ["教师培训"],
    },
    863132765: {
        "id": "badminton-hall", "name": "羽毛球馆", "shortName": "羽毛球馆",
        "englishName": "Badminton Hall", "aliases": ["羽毛球馆", "羽毛球"],
        "category": "culture", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "西部校区西北角的羽毛球运动场馆。", "highlights": ["羽毛球运动"],
    },
    863132744: {
        "id": "exp-center", "name": "实验中心楼", "shortName": "实验中心",
        "englishName": "Experiment Center", "aliases": ["实验中心楼", "实验中心"],
        "category": "academic", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "公共实验教学平台，位于西部校区南部。", "highlights": ["公共实验平台"],
    },
    863132740: {
        "id": "av-center", "name": "电教中心", "shortName": "电教中心",
        "englishName": "Audio-Visual Education Center", "aliases": ["电教中心", "教育技术中心"],
        "category": "academic", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "电化教育与教学录制中心，位于西部校区南部。", "highlights": ["教学录制"],
    },
    863132743: {
        "id": "comp-center", "name": "计算中心楼", "shortName": "计算中心",
        "englishName": "Computing Center", "aliases": ["计算中心楼", "计算中心"],
        "category": "academic", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "公共计算机教学与机房，位于西部校区最南端。", "highlights": ["公共机房"],
    },
    863132722: {
        "id": "east-class-12", "name": "东一东二教室", "shortName": "东一东二教室",
        "englishName": "East Classrooms 1-2", "aliases": ["东一东二教室", "东一教室"],
        "category": "academic", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "东部小教室组团，位于一教正门对面。", "highlights": ["公共教室"],
    },
    863132725: {
        "id": "west-class-12", "name": "西一西二教室", "shortName": "西一西二教室",
        "englishName": "West Classrooms 1-2", "aliases": ["西一西二教室", "西一教室"],
        "category": "academic", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "西部小教室组团，位于学思西路旁。", "highlights": ["公共教室"],
    },
    863132720: {
        "id": "math-east", "name": "数学楼（东部）", "shortName": "东部数学楼",
        "englishName": "Mathematics Building (East)", "aliases": ["东部数学楼"],
        "category": "academic", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "紧邻六教的教学科研楼，曾为数学系办公旧址。", "highlights": ["教学科研"],
    },
    863132701: {
        "id": "liberal-arts-lab", "name": "文科实验楼", "shortName": "文科实验楼",
        "englishName": "Liberal Arts Lab Building", "aliases": ["文科实验楼"],
        "category": "academic", "style": "modern-academic", "height": 15.0, "isPrimaryLabel": False,
        "description": "文科类实验室与实训空间，位于东部校区西北。", "highlights": ["文科实训"],
    },
    863132699: {
        "id": "city-research", "name": "全球城市研究院", "shortName": "城市研究院",
        "englishName": "Global Cities Institute", "aliases": ["全球城市研究院", "城市研究院"],
        "category": "academic", "style": "wenyuan", "height": 9.9, "isPrimaryLabel": False,
        "description": "文苑楼建筑群的西翼裙楼，城市研究科研机构。", "highlights": ["科研机构"],
    },
    863132753: {
        "id": "old-lib-annex", "name": "老图书馆附属楼", "shortName": "老图书馆附楼",
        "englishName": "Old Library Annex", "aliases": ["老图书馆附属楼"],
        "category": "academic", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "紧邻西部老图书馆的附属办公用房。", "highlights": ["办公用房"],
    },
    863132739: {
        "id": "zhihui-hall", "name": "智汇楼", "shortName": "智汇楼",
        "englishName": "Zhihui Hall", "aliases": ["智汇楼", "智慧楼"],
        "category": "academic", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "西部校区南部的教学科研楼（平面图亦标注为智慧楼/高数研究所）。", "highlights": ["教学科研"],
    },
    863132737: {
        "id": "tihua-hall", "name": "体化楼（9号楼）", "shortName": "体化楼",
        "englishName": "Ti-Hua Hall (No.9)", "aliases": ["体化楼", "9号楼", "体化楼9号"],
        "category": "academic", "style": "classic-brick", "height": 15.0, "isPrimaryLabel": False,
        "description": "平面图标注的体化楼（9号楼），位于二教与档案馆之间。", "highlights": ["教学科研"],
    },
    863132718: {
        "id": "liujiao-c", "name": "六教C座", "shortName": "六教C座",
        "englishName": "No.6 Teaching Building Wing C", "aliases": ["六教C座", "商学院C座"],
        "category": "academic", "style": "classic-brick", "height": 12.0, "isPrimaryLabel": False,
        "description": "第六教学大楼的C座翼楼。", "highlights": ["教学"],
    },
    # ================= 东部校区 =================
    # 据学校官方地图（ditu.shnu.edu.cn，GCJ-02 修正后）核实：此楼实为外语北大楼，
    # 真正的文苑楼是西侧建筑群（863132698 为主楼）。官方全景“博物馆”拍摄点位于 (238,-156)。
    863132697: {
        "id": "foreign-lang-north",
        "name": "外语北大楼（外国语学院）",
        "shortName": "外语北大楼",
        "englishName": "Foreign Languages North Building",
        "aliases": ["外语北大楼", "外国语学院", "外语楼", "北大楼"],
        "category": "academic",
        "style": "modern-academic",
        "height": 21.0,
        "isPrimaryLabel": True,
        "description": "外国语学院所在地，与外语新大楼、外语南大楼共同组成东部外语学科建筑组团。",
        "highlights": ["外国语学院", "外语学科组团"],
    },
    863132698: {
        "id": "wenyuan",
        "name": "文苑楼（上海师范大学博物馆）",
        "shortName": "文苑楼 · 博物馆",
        "englishName": "Wenyuan Building & SHNU Museum",
        "aliases": ["文苑楼", "博物馆", "人文学院", "木槿影城", "4楼博物馆"],
        "category": "landmark",
        "style": "wenyuan",
        "height": 48.0,
        "isPrimaryLabel": True,
        "description": "荣获上海市建筑最高质量奖“白玉兰奖”的东部地标，由14层砖红塔楼与多栋裙楼组成的建筑群，人文学院所在，四楼设上海师范大学博物馆。",
        "highlights": ["14层砖红地标", "上师大博物馆", "白玉兰奖建筑", "塔楼+裙楼建筑群"],
    },
    863132644: {
        "id": "concert-hall",
        "name": "音乐厅与音乐学院楼",
        "shortName": "音乐厅 · 音乐学院",
        "englishName": "Concert Hall & Conservatory",
        "aliases": ["音乐厅", "音乐学院", "东部礼堂"],
        "category": "culture",
        "style": "music-hall",
        "height": 16.0,
        "isPrimaryLabel": True,
        "description": "位于桂林路81号东门过桥东侧、学思湖西北岸，由东部老礼堂改造而来，琴声悠扬，声学效果出众。",
        "highlights": ["经典音乐厅", "近81号东门", "学思湖畔"],
    },
    863132646: {
        "id": "jiaoyuan",
        "name": "教苑楼（田家炳教育书院 / 心理学院）",
        "shortName": "教苑楼",
        "englishName": "Jiaoyuan Building (School of Education)",
        "aliases": ["教苑楼", "田家炳", "教育学院", "心理学院"],
        "category": "academic",
        "style": "jiaoyuan",
        "height": 24.0,
        "isPrimaryLabel": True,
        "description": "位于音乐厅正南侧、学思湖西岸，高低错落、色彩鲜明的现代建筑群，为教育学院与心理学院所在。",
        "highlights": ["田家炳教育书院", "错落建筑群", "紧邻学思湖"],
    },
    863132653: {
        "id": "xiafei-theater",
        "name": "霞棐剧院 / 艺苑楼 / 文科实训楼",
        "shortName": "霞棐剧院 · 艺苑楼",
        "englishName": "Xiafei Theater & Arts Center",
        "aliases": ["霞棐剧院", "剧院", "艺苑楼", "文科实训楼", "艺术中心"],
        "category": "culture",
        "style": "xiafei",
        "height": 19.0,
        "isPrimaryLabel": True,
        "description": "位于教苑楼南侧、学思湖西南岸的现代化专业艺术剧场与实训大楼，延续师大红砖主调，常年上演原创歌舞剧与高雅艺术展演。",
        "highlights": ["504座专业剧场", "师大红立面", "高雅艺术殿堂"],
    },
    863132640: {
        "id": "sanjiao",
        "name": "第三教学楼（三教）",
        "shortName": "第三教学楼 (三教)",
        "englishName": "No.3 Teaching Building",
        "aliases": ["三教", "第三教学楼", "传统文化中心"],
        "category": "academic",
        "style": "modern-academic",
        "height": 19.0,
        "isPrimaryLabel": True,
        "description": "位于学思湖东北侧，装修改造后成为中华优秀传统文化教育中心区的重要组成部分。",
        "highlights": ["中华优秀传统文化中心", "学思湖东北"],
    },
    863132693: {
        "id": "foreign-lang",
        "name": "外语新大楼",
        "shortName": "外语新大楼",
        "englishName": "Foreign Languages New Building",
        "aliases": ["外语新大楼", "新外语楼"],
        "category": "academic",
        "style": "modern-academic",
        "height": 22.0,
        "isPrimaryLabel": False,
        "description": "位于外语北大楼东侧的外国语学院新楼，与南北两栋外语楼组成学科组团。",
        "highlights": ["外国语学院", "外语学科组团"],
    },
    863132652: {
        "id": "east-art",
        "name": "东部美术学院 / 设计教学中心",
        "shortName": "东部美院",
        "englishName": "East Fine Arts & Design Center",
        "aliases": ["设计教学中心", "东部美术学院"],
        "category": "culture",
        "style": "modern-academic",
        "height": 16.0,
        "isPrimaryLabel": False,
        "description": "位于学思湖南侧、霞棐剧院东侧的美术与设计教学空间。",
        "highlights": ["设计工作室", "学思湖南岸"],
    },
    863132655: {
        "id": "sijiao",
        "name": "第四教学楼（四教 / 文馨楼）",
        "shortName": "四教 · 文馨楼",
        "englishName": "No.4 Teaching Building (Wenxin)",
        "aliases": ["四教", "第四教学楼", "文馨楼"],
        "category": "academic",
        "style": "modern-academic",
        "height": 18.0,
        "isPrimaryLabel": True,
        "description": "位于东部校区西南角、霞棐剧院正南侧，为四教与文馨楼教学建筑群。",
        "highlights": ["东部西南角", "高职所"],
    },
    929693665: {
        "id": "ziweiyuan",
        "name": "紫薇苑食堂",
        "shortName": "紫薇苑食堂",
        "englishName": "Ziweiyuan Canteen",
        "aliases": ["紫薇苑", "东部食堂", "蜜雪冰城", "瑞幸"],
        "category": "life",
        "style": "canteen",
        "height": 11.0,
        "isPrimaryLabel": True,
        "description": "位于东部校区东缘、东部操场正北侧的核心生活餐厅，汇聚餐饮窗口、咖啡茶饮与校园卡服务点。",
        "highlights": ["东部主食堂", "近东部操场"],
    },
}


def main():
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    if os.path.exists(SRC_OSM) and not os.path.exists(BACKUP_OSM):
        shutil.copy2(SRC_OSM, BACKUP_OSM)
    src_file = SRC_OSM if os.path.exists(SRC_OSM) else BACKUP_OSM
    with open(src_file, encoding="utf-8") as f:
        data = json.load(f)

    nodes = {e["id"]: (e["lat"], e["lon"]) for e in data["elements"] if e["type"] == "node"}
    ways_by_id = {e["id"]: e for e in data["elements"] if e["type"] == "way"}
    rels = {e["id"]: e for e in data["elements"] if e["type"] == "relation"}

    rel = rels[14243939]
    west_poly = []
    east_poly = []
    for m in rel["members"]:
        if m["type"] == "way" and m["role"] == "outer" and m["ref"] in ways_by_id:
            pts = clean_ring([to_xz(*nodes[n]) for n in ways_by_id[m["ref"]]["nodes"] if n in nodes])
            cx = sum(p[0] for p in pts) / len(pts)
            if cx < 88:
                west_poly = pts
            else:
                east_poly = pts

    # 1. Buildings inside campus
    buildings = []
    for w in ways_by_id.values():
        t = w.get("tags", {})
        if "building" not in t:
            continue
        pts = clean_ring([to_xz(*nodes[n]) for n in w["nodes"] if n in nodes])
        if len(pts) < 3:
            continue
        cx = round(sum(p[0] for p in pts) / len(pts), 2)
        cz = round(sum(p[1] for p in pts) / len(pts), 2)
        in_w = pip(cx, cz, west_poly)
        in_e = pip(cx, cz, east_poly)
        if not (in_w or in_e):
            continue

        xs = [p[0] for p in pts]
        zs = [p[1] for p in pts]
        bw = round(max(xs) - min(xs), 1)
        bd = round(max(zs) - min(zs), 1)
        zone = "west" if in_w else "east"
        wid = w["id"]
        osm_name = t.get("name", "")
        levels_str = t.get("building:levels", "")
        levels = int(levels_str) if levels_str.isdigit() else 0

        meta = NAMED_LANDMARKS.get(wid)
        if meta:
            b_obj = {
                "wayId": wid,
                "id": meta["id"],
                "name": meta["name"],
                "shortName": meta["shortName"],
                "englishName": meta["englishName"],
                "aliases": meta["aliases"],
                "zone": zone,
                "category": meta["category"],
                "style": meta["style"],
                "height": meta["height"],
                "levels": levels or max(2, round(meta["height"] / 3.5)),
                "center": [cx, cz],
                "bbox": [bw, bd],
                "polygon": pts,
                "isPrimaryLabel": meta["isPrimaryLabel"],
                "description": meta["description"],
                "highlights": meta["highlights"],
                "named": True,
            }
        else:
            # 普通未标或宿舍/辅助楼
            is_dorm = ("宿舍" in osm_name) or (cz > 175 and zone == "west") or (cx > 260 and cz > 100 and zone == "east")
            if wid in (863132699, 863132700):
                # 文苑楼建筑群裙楼：与主楼同款砖红立面（官方轮廓覆盖这几栋）
                style = "wenyuan"
                lvl = 3
                osm_name = "文苑楼裙楼"
            else:
                style = "dorm" if is_dorm else ("canteen" if "食堂" in osm_name else "classic-brick" if zone == "west" and cz < 60 else "modern-academic")
                lvl = levels if levels > 0 else (6 if is_dorm else 4)
            h = round(lvl * 3.3, 1)
            b_obj = {
                "wayId": wid,
                "id": f"osm-{wid}",
                "name": osm_name if osm_name else f"{'西部' if zone == 'west' else '东部'}教学与生活楼",
                "shortName": osm_name if osm_name else "",
                "englishName": "Campus Building",
                "aliases": [osm_name] if osm_name else [],
                "zone": zone,
                "category": "life" if (is_dorm or "食堂" in osm_name) else "academic",
                "style": style,
                "height": h,
                "levels": lvl,
                "center": [cx, cz],
                "bbox": [bw, bd],
                "polygon": pts,
                "isPrimaryLabel": False,
                "description": f"位于上海师范大学徐汇{'西部' if zone == 'west' else '东部'}校区的校园建筑。",
                "highlights": [f"{lvl}层建筑"],
                "named": bool(osm_name) and wid not in (863132699, 863132700),
            }
        buildings.append(b_obj)

    # 1b. OSM 缺失但官方地图（ditu.shnu.edu.cn）确认存在的建筑：
    #     用官方轮廓生成轴对齐多边形补建（坐标已换算到本项目局部米制）
    OFFICIAL_EXTRA = [
        {
            "id": "qinfang",
            "name": "音乐学院第一琴房", "shortName": "琴房",
            "englishName": "Conservatory Practice Rooms",
            "aliases": ["琴房", "第一琴房", "音乐学院琴房"],
            "category": "culture", "style": "modern-academic", "height": 10.0, "levels": 3,
            "rect": [276.0, 47.0, 324.0, 35.0],  # 北移避让 lake-south(路面z=52) 与 art-east(x=272)
            "isPrimaryLabel": False,
            "description": "音乐学院师生的练琴房，位于学思湖西北侧绿地。",
            "highlights": ["练琴房", "近学思湖"],
        },
        {
            "id": "post-office",
            "name": "校园邮局", "shortName": "邮局",
            "englishName": "Campus Post Office",
            "aliases": ["邮局", "中国邮政", "文印中心"],
            "category": "life", "style": "classic-brick", "height": 4.0, "levels": 1,
            "rect": [54.0, -26.0, 74.0, -3.0],
            "isPrimaryLabel": False,
            "description": "中国邮政校园服务点，含文印服务，位于正门内侧。",
            "highlights": ["邮政服务", "文印"],
        },
        {
            "id": "stadium-stand-w",
            "name": "体育场司令台", "shortName": "司令台",
            "englishName": "Stadium Grandstand",
            "aliases": ["司令台", "主席台", "看台"],
            "category": "culture", "style": "modern-academic", "height": 7.0, "levels": 2,
            "rect": [-99.0, 69.0, -75.0, 99.0],
            "isPrimaryLabel": False,
            "description": "西部大操场北侧的司令台（主席台）。", "highlights": ["操场看台"],
        },
        {
            "id": "east-guard",
            "name": "东部门卫室", "shortName": "东门卫室",
            "englishName": "East Gate Guard House",
            "aliases": ["东门卫室", "门卫室"],
            "category": "life", "style": "classic-brick", "height": 4.0, "levels": 1,
            "rect": [134.5, -45.0, 140.5, -39.5],  # gate-avenue 与 yanhe 之间的夹角地
            "isPrimaryLabel": False,
            "description": "81号东门的门卫值班室。", "highlights": ["门卫"],
        },
        {
            "id": "west-dorm-16",
            "name": "西十六学生宿舍", "shortName": "西十六宿舍",
            "englishName": "West Dormitory No.16",
            "aliases": ["西十六", "西十六宿舍"],
            "category": "life", "style": "dorm", "height": 20.0, "levels": 6,
            "rect": [-484.0, 152.0, -430.0, 190.0],  # 避让丹桂苑真实轮廓（其东翼延伸至 -347）
            "isPrimaryLabel": False,
            "description": "西部校区西南角的学生宿舍。", "highlights": ["学生宿舍"],
        },
        {
            "id": "xueren-apartment",
            "name": "学人路公寓（含教育超市）", "shortName": "学人路公寓",
            "englishName": "Xueren Road Apartments",
            "aliases": ["学人路公寓", "教育超市", "留学生公寓"],
            "category": "life", "style": "dorm", "height": 13.0, "levels": 4,
            "rect": [-340.0, 132.0, -300.0, 140.0],
            "isPrimaryLabel": False,
            "description": "学人路旁的学生公寓与教育超市，位于桃李居南侧。", "highlights": ["公寓", "超市"],
        },
    ]
    for spec in OFFICIAL_EXTRA:
        x0, z0, x1, z1 = spec["rect"]
        pts = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]
        cx = round((x0 + x1) / 2, 2)
        cz = round((z0 + z1) / 2, 2)
        b_obj = {
            "wayId": None,
            "id": spec["id"],
            "name": spec["name"],
            "shortName": spec["shortName"],
            "englishName": spec["englishName"],
            "aliases": spec["aliases"],
            "zone": "east" if cx > 88 else "west",
            "category": spec["category"],
            "style": spec["style"],
            "height": spec["height"],
            "levels": spec["levels"],
            "center": [cx, cz],
            "bbox": [round(x1 - x0, 1), round(z1 - z0, 1)],
            "polygon": pts,
            "isPrimaryLabel": spec["isPrimaryLabel"],
            "description": spec["description"],
            "highlights": spec["highlights"],
            "named": True,
        }
        buildings.append(b_obj)

    # 2. Roads
    roads = []
    for w in ways_by_id.values():
        t = w.get("tags", {})
        hw = t.get("highway")
        if not hw:
            continue
        pts = [to_xz(*nodes[n]) for n in w["nodes"] if n in nodes]
        if len(pts) < 2:
            continue
        # Only keep segments intersecting campus viewport [-580, 560] x [-360, 360]
        if not any(-580 <= p[0] <= 560 and -360 <= p[1] <= 360 for p in pts):
            continue
        clipped = clip_polyline(pts)
        if len(clipped) < 2:
            continue
        name = t.get("name", "")
        if hw in ("primary", "secondary", "tertiary"):
            kind = "major"
        elif hw in ("living_street", "service", "residential"):
            kind = "campus"
        else:
            kind = "footway"
        roads.append({"id": w["id"], "name": name, "kind": kind, "points": clipped})

    # 3. Waters
    xuesi_pts = clean_ring([to_xz(*nodes[n]) for n in ways_by_id[637808223]["nodes"] if n in nodes])
    canal_pts = clip_polyline([to_xz(*nodes[n]) for n in ways_by_id[543906273]["nodes"] if n in nodes])
    chj_pts = clip_polyline([to_xz(*nodes[n]) for n in ways_by_id[935179830]["nodes"] if n in nodes])

    # 4. Pitches (West Stadium, East Stadium, West Basketball)
    pitches = []
    for wid, pid, pname in [
        (100323304, "west-stadium", "西部大操场"),
        (637808221, "east-stadium", "东部大操场"),
        (1071346827, "west-basketball", "西部篮球场"),
    ]:
        pts = clean_ring([to_xz(*nodes[n]) for n in ways_by_id[wid]["nodes"] if n in nodes])
        cx = round(sum(p[0] for p in pts) / len(pts), 2)
        cz = round(sum(p[1] for p in pts) / len(pts), 2)
        xs = [p[0] for p in pts]
        zs = [p[1] for p in pts]
        pitches.append({
            "wayId": wid,
            "id": pid,
            "name": pname,
            "center": [cx, cz],
            "bbox": [round(max(xs) - min(xs), 1), round(max(zs) - min(zs), 1)],
            "polygon": pts,
        })

    out = {
        "meta": {"lat0": LAT0, "lon0": LON0, "buildingCount": len(buildings)},
        "campusPolygons": {"west": west_poly, "east": east_poly},
        "buildings": buildings,
        "roads": roads,
        "waters": {
            "xuesiLake": xuesi_pts,
            "eastCanal": canal_pts,
            "northRiver": chj_pts,
        },
        "pitches": pitches,
    }

    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))

    named_count = sum(1 for b in buildings if b["named"])
    print(f"Generated {OUT_JSON}: buildings={len(buildings)} (named={named_count}), roads={len(roads)}, pitches={len(pitches)}")


if __name__ == "__main__":
    main()
