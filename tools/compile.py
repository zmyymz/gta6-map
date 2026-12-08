"""从固定上游快照和仓库内简中词表编译 docs/data/map.json。

名称、提示、描述的取法与原站一致（见 GTAVIMap 的 getFullMarkerName /
getMarkerLocationHint / getLocalizedDescription），先查中文，再回退英文。
"""
import collections
import gzip
from snapshot import LOCK
from districts import assign_districts
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "data" / "map.json"

# 游戏坐标 -> 地图经纬度（原站 O5()：以 z8 瓦片 127,127 为原点的墨卡托换算）
import math

ORIGIN, LEFT, TOP, SIZE, BASE_N = (127, 127), -15872, 13312, 24576, 2 ** 8


def to_lnglat(x, y):
    r = (ORIGIN[0] + (x - LEFT) / SIZE) / BASE_N
    i = (ORIGIN[1] + (TOP - y) / SIZE) / BASE_N
    lng = r * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * i))))
    return round(lng, 6), round(lat, 6)

# 菜单分区：(标题, [分组...])；native_vehicle_* 统一归入“特殊载具”
SECTIONS = [
    ("收集品", ["collectible_cards", "waink_locations", "exploration", "missions"]),
    ("地点", ["openmap_weapons", "openmap_crime", "openmap_places", "points_of_interest", "robberies", "vehicles", "locations", "style", "food_drink"]),
    ("活动", ["sports", "activities", "stunts", "racing", "illegal_operations", "random_encounters"]),
    ("彩蛋", ["easter_eggs"]),
    ("特殊载具", None),
]
# 同类型相邻；上游新增的汽车仍排在其他载具之前，未识别的载具排在「其他」前。
VEHICLE_ORDER = """
    cars_sedan cars_compact cars_luxury cars_electric cars_suv cars_pickup cars_off_road
    cars_coupe cars_convertible cars_muscle cars_classic cars_sport_classic cars_sport cars_super cars_hyper cars_custom
    motorbikes quadbikes bicycles vans bus trucks trailers utility industrial law
    boats planes helicopters drones unique
""".split()
VEHICLE_RANK = {key: i for i, key in enumerate(VEHICLE_ORDER)}


def vehicle_sort_key(group):
    key = group.removeprefix('native_vehicle_')
    return (not key.startswith('cars_'), key == 'other', VEHICLE_RANK.get(key, len(VEHICLE_ORDER)))


# 需要置顶的分类（按分组 key），其余保持原顺序
PINNED_FIRST_CATS = {"collectible_cards": ["native_cards_nine1nine"]}
GROUP_NAME_OVERRIDE = {
    "locations": "商店", "vehicles": "交通与服务", "activities": "支线活动", "missions": "任务线索",
    "random_encounters": "随机遭遇", "openmap_weapons": "武器（社区整理）",
    "openmap_crime": "店铺洗劫（社区整理）", "openmap_places": "藏身处（社区整理）",
}
# 分类显示名按分类 key 覆盖，不受上游改名影响（包含两个同名的「纪念品与泳装」）
CATEGORY_NAMES_FILE = Path(__file__).with_name("category-names.zh.json")
CHECKLIST_LABELS_FILE = Path(__file__).with_name("checklist.zh.json")
# Open GTA 6 Map 导入的分类：key -> (菜单分组, 图标)
OPENMAP_CATEGORIES = {
    "openmap_unique_weapons": ("openmap_weapons", "ammu_nations_blip"),
    "openmap_smash_grabs": ("openmap_crime", "low_end_jewelry_stores_blip"),
    "openmap_safehouses": ("openmap_places", "garages_blip"),
    "openmap_safehouse_garages": ("openmap_places", "garages_blip"),
    "openmap_bottles": ("exploration", "blip_ambient_treasure_chest"),
}
OPENMAP_SOURCE_KEYS = {
    ("weapon", "Unique Weapon"): "openmap_unique_weapons",
    ("smash", "Smash 'n' Grab"): "openmap_smash_grabs",
    ("safehouse", "Safehouse"): "openmap_safehouses",
    ("safehouse", "Garage"): "openmap_safehouse_garages",
    ("bottle", "Message in a bottle"): "openmap_bottles",
}
# 社区数据的常见句型，仅在实体译名明确时生成提示
OPENMAP_HINT_PATTERNS = [
    (re.compile(r"^Unique weapon, sold only at (.+?)\.?$"), "仅在{}出售"),
    (re.compile(r"^Unique weapon, looted during the (.+?) Illegal Operation(?:, in (.+?))?\.?$"), "在{}非法行动中获取"),
    (re.compile(r"^Unique weapon, found at (.+?)\.?$"), "在{}发现"),
    (re.compile(r"^Unique weapon, for sale only at (.+?)\.?$"), "仅在{}出售"),
    (re.compile(r"^Purchasable garage\.?$"), "可购买车库"),
]


def localize_cards(data):
    """只替换展示名称；保留原名作搜索别名、保留标记 ID 以兼容收集进度。"""
    terms = json.loads(Path(__file__).with_name('card-names.zh.json').read_text(encoding='utf-8'))
    strings = data['strings']
    indices = {value: i for i, value in enumerate(strings)}
    for section in data['sections']:
        for group in section['groups']:
            if group['key'] != 'collectible_cards':
                continue
            group['name'] = '收藏卡'
            for ci in group['cats']:
                c = data['cats'][ci]
                c.setdefault('originalName', c['name'])
                c['name'] = terms['categories'].get(c['key'], c['name'])
                for m in c['markers']:
                    title = terms['markers'].get(m[6])
                    if not title:
                        continue
                    if len(m) == 7:
                        m.append(m[2])  # m[7]：原始名称索引
                    if title not in indices:
                        indices[title] = len(strings)
                        strings.append(title)
                    m[2] = indices[title]


def localize_map(data):
    """只翻译展示字段；分类 key、坐标、标记 ID 与图片路径保持不变。"""
    terms = json.loads(Path(__file__).with_name('map-terms.zh.json').read_text(encoding='utf-8'))
    cat_names = json.loads(CATEGORY_NAMES_FILE.read_text(encoding='utf-8'))
    strings = data['strings']
    indices = {value: i for i, value in enumerate(strings)}
    for label in data['labels']:
        label['t'] = terms.get(label['t'], label['t'])
    for c in data['cats']:
        name = cat_names.get(c['key']) or terms.get(c['name'], c['name'])
        if name != c['name']:
            c.setdefault('originalName', c['name'])
            c['name'] = name
        for m in c['markers']:
            for i in (2, 3, 4):  # title, hint, description; -1 means absent
                if m[i] < 0:
                    continue
                translated = terms.get(strings[m[i]])
                if translated is None:
                    continue
                if translated not in indices:
                    indices[translated] = len(strings)
                    strings.append(translated)
                m[i] = indices[translated]


MAP_TERMS = {}
GROUP_NAMES = {}
CHECKLIST_LABELS = {}


def load_overrides():
    """简中词表与特技文案，先于其他步骤加载。"""
    global MAP_TERMS, GROUP_NAMES, CHECKLIST_LABELS
    MAP_TERMS = json.loads(Path(__file__).with_name('map-terms.zh.json').read_text(encoding='utf-8'))
    GROUP_NAMES = json.loads(Path(__file__).with_name('group-names.zh.json').read_text(encoding='utf-8'))
    CHECKLIST_LABELS = json.loads(CHECKLIST_LABELS_FILE.read_text(encoding="utf-8"))


def openmap_hint(desc, terms):
    """只把模板句译成中文，且要求句中实体已在词表里，否则不生成提示。"""
    if not desc:
        return None
    for rx, fmt in OPENMAP_HINT_PATTERNS:
        m = rx.match(desc.strip())
        if not m:
            continue
        parts = [g for g in m.groups() if g]
        slots = fmt.count("{}")
        if not slots:
            return fmt
        zh = [terms.get(x.strip()) for x in parts[:slots]]
        if all(zh):
            return fmt.format(*zh)
    return None


def merge_openmap(cats, groups, s):
    """并入 Open GTA 6 Map（CC BY 4.0）的社区数据，仅取本地缺失的分类。

    坐标换算见 raw/openmap 说明：x = (gx + 16384) / 32, y = (16384 - gy) / 32。
    这些点位是攻略近似值，分类带上 source=community，界面不混同于游戏数据。
    """
    rows_in = INPUTS['openmap/locations.json']
    by_cat = collections.defaultdict(list)
    for o in rows_in:
        key = OPENMAP_SOURCE_KEYS.get((o.get("kind"), o.get("type")))
        if key:
            by_cat[key].append(o)
    garages = [(m[0], m[1]) for c in cats if c['key'] in ('garages', 'purchasable_garages') for m in c['markers']]
    for key, items in by_cat.items():
        group, icon = OPENMAP_CATEGORIES[key]
        rows = []
        for o in sorted(items, key=lambda x: x["id"]):
            lng, lat = to_lnglat(32 * o["x"] - 16384, 16384 - 32 * o["y"])
            if key == 'openmap_safehouse_garages' and any(abs(lng-a)<0.0006 and abs(lat-b)<0.0006 for a,b in garages):
                continue
            title = o["name"]
            name_idx = s(title)
            hint = openmap_hint(o.get("description"), terms=MAP_TERMS)
            row = [lng, lat, name_idx, s(hint), -1, -1, f"openmap:{o['id']}", name_idx]
            extra = {}
            if o.get("description"):
                extra["e"] = s(o["description"])
            if o.get("source_urls"):
                extra["u"] = o["source_urls"][0]
            if extra:
                row.append(extra)
            rows.append(row)
        if not rows:
            continue
        groups.setdefault(group, [])
        groups[group].append(len(cats))
        cats.append({"key": key, "name": key, "group": group, "icon": icon,
                     "scale": 0.5, "collectible": True, "source": "community",
                     "sourceUrl": "https://github.com/fbritoferreira/gta6", "markers": rows})


def merge_duplicate_categories(data):
    """同一 key 会出现在多个数据集中（如世界实体与目录条目）。

    菜单里只保留一行，点位合并；标记 ID 不变，已有收集进度仍有效。
    """
    merged, position, remap = [], {}, []
    for c in data['cats']:
        if c['key'] in position:
            target = merged[position[c['key']]]
            if target['group'] != c['group']:
                raise SystemExit(f"分类 {c['key']} 同时属于 {target['group']} 与 {c['group']}")
            target['markers'].extend(c['markers'])
            target['collectible'] = bool(target['collectible'] or c['collectible'])
            remap.append(position[c['key']])
        else:
            position[c['key']] = len(merged)
            remap.append(len(merged))
            merged.append(c)
    data['cats'] = merged
    for section in data['sections']:
        for group in section['groups']:
            seen, cats = set(), []
            for i in group['cats']:
                j = remap[i]
                if j not in seen:
                    seen.add(j)
                    cats.append(j)
            group['cats'] = cats


def apply_display_order(data):
    """菜单展示顺序：收集品置顶，其中收藏卡置顶，收藏卡内九幺九卡置顶。"""
    sections = data['sections']
    first = next((s for s in sections if s['title'] == '收集品'), None)
    if first:
        sections.remove(first)
        sections.insert(0, first)
    for section in sections:
        listed = next((gs for title, gs in SECTIONS if title == section['title'] and gs), None)
        if listed:
            position = {key: i for i, key in enumerate(listed)}
            section['groups'].sort(key=lambda g: position.get(g['key'], len(listed)))
        for group in section['groups']:
            pinned = PINNED_FIRST_CATS.get(group['key'])
            if not pinned:
                continue
            index = {data['cats'][i]['key']: i for i in group['cats']}
            head = [index[k] for k in pinned if k in index]
            group['cats'] = head + [i for i in group['cats'] if i not in head]


def main():
    load_overrides()
    global INPUTS
    snapshot = json.loads(gzip.decompress(LOCK.read_bytes()))
    INPUTS = snapshot['files']
    T = INPUTS['locales/en.json']
    t = lambda k: T.get(k) or None  # noqa: E731
    datasets = INPUTS['datasets.json']['datasets']
    strings, sidx = [], {}

    def s(v):
        """字符串表去重，返回下标；空串返回 -1。"""
        if not v:
            return -1
        if v not in sidx:
            sidx[v] = len(strings)
            strings.append(v)
        return sidx[v]

    groups, cats, total = {}, [], 0
    for d in datasets:
        for c in INPUTS[d['path']]:
            ckey = c.get("i18nKey", c["key"])
            cat_name = t(f"base.{ckey}.name") or c["key"]
            cat_desc_key = c.get("markerDescriptionI18nKey")
            rows = []
            for m in c["markers"]:
                if m.get("hidden"):
                    continue
                mkey, mi18n = m["key"], m.get("i18nKey", m["key"])
                name = t(f"base.{mi18n}.name") or t(f"base.{ckey}.marker_name") or cat_name
                collectible = m.get("collectible", c.get("collectible", False))
                hint = t(f"base.{mkey}.hint") if collectible else None
                dk = m.get("descriptionI18nKey") or cat_desc_key
                if dk:
                    dkey = f"base.{dk}.desc"
                elif t(f"base.{mkey}.desc"):
                    dkey = f"base.{mkey}.desc"
                else:
                    dkey = f"base.{mi18n}.desc"
                if m.get("screenshot") and dkey == "base.native_card_fixture.desc":
                    desc = None
                else:
                    desc = t(dkey) or " ".join(filter(None, [t(f"base.{ckey}.desc"), t(f"base.{mi18n}.detail")]))
                if desc and desc.strip() in (cat_name, c["key"], t(f"base.{ckey}.name")):
                    desc = None  # 描述只是分类名（如帮派名），与分类行重复
                pos = m.get("mapAnchor") or m
                lng, lat = to_lnglat(pos["x"], pos["y"])
                # 上游已把 screenshot 扩展为数组；首张作为主图，其余进 extras
                shots = m.get("screenshot")
                shots = [shots] if isinstance(shots, str) else (shots or [])
                name_idx = s(name)
                row = [lng, lat, name_idx, s(hint), s(desc), s(shots[0] if shots else None), mkey, name_idx]
                extra = {}
                if m.get("doorCode"):
                    extra["d"] = str(m["doorCode"])
                if shots[1:]:
                    extra["s"] = [s(x) for x in shots[1:]]
                if m.get("checklist"):
                    items = [it for ch in m["checklist"] for it in ch.get("items") or []]
                    if items:
                        extra["c"] = [s(CHECKLIST_LABELS.get(
                            (T.get(it["labelI18nKey"]) or it["label"]).strip(),
                            T.get(it["labelI18nKey"]) or it["label"]) or it["label"]) for it in items]
                if extra:
                    row.append(extra)
                rows.append(row)
            if not rows and not c.get("showWhenEmpty"):
                continue
            total += len(rows)
            g = c["group"]
            groups.setdefault(g, [])
            groups[g].append(len(cats))
            cats.append({
                "key": c["key"], "name": cat_name, "group": g,
                "icon": c.get("icon") or "districts", "scale": c.get("scale", 0.5),
                "collectible": bool(c.get("collectible")), "markers": rows,
            })

    merge_openmap(cats, groups, s)
    sections, used = [], set()
    for title, gs in SECTIONS:
        if gs is None:
            gs = sorted((g for g in groups if g.startswith("native_vehicle_")), key=vehicle_sort_key)
        items = []
        for g in gs:
            if g not in groups:
                continue
            used.add(g)
            items.append({"key": g, "name": GROUP_NAME_OVERRIDE.get(g) or GROUP_NAMES.get(g)
                          or t(f"base.{g}.name") or g, "cats": groups[g]})
        if items:
            sections.append({"title": title, "groups": items})
    left = [g for g in groups if g not in used]
    if left:
        sections.append({"title": "其他", "groups": [
            {"key": g, "name": t(f"base.{g}.name") or g, "cats": groups[g]} for g in left]})

    regions = INPUTS['data/gtavi/regions.json']
    labels = [{"t": m["title"], **dict(zip(("lng", "lat"), to_lnglat(m["x"], m["y"]))),
               "min": m.get("minZoom", 8), "max": m.get("maxZoom", 18), "imp": m.get("importance", "local")}
              for r in regions for m in r["markers"]]

    out = {"version": 1, "updated": snapshot['updated'], "strings": strings, "cats": cats, "sections": sections, "labels": labels}
    merge_duplicate_categories(out)
    apply_display_order(out)
    localize_cards(out)
    localize_map(out)
    assign_districts(out, INPUTS['openmap/districts.json'], MAP_TERMS)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(out['cats'])} 个分类，{sum(len(c['markers']) for c in out['cats'])} 个标记，{len(strings)} 条文本，"
          f"{OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
