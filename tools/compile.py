"""把 raw/ 里的原站数据和中文翻译编译成 docs/data/map.json。

名称、提示、描述的取法与原站一致（见 GTAVIMap 的 getFullMarkerName /
getMarkerLocationHint / getLocalizedDescription），先查中文，再回退英文。
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
ZH_DIR = ROOT.parent / "gtavimap-zh"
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
    ("收集品", ["collectible_cards", "waink_locations", "exploration"]),
    ("地点", ["points_of_interest", "robberies", "vehicles", "locations", "style", "food_drink"]),
    ("活动", ["sports", "activities", "stunts", "racing", "illegal_operations"]),
    ("彩蛋", ["easter_eggs"]),
    ("特殊载具", None),
]
# 需要置顶的分类（按分组 key），其余保持原顺序
PINNED_FIRST_CATS = {"collectible_cards": ["native_cards_nine1nine"]}
GROUP_NAME_OVERRIDE = {"locations": "商店", "vehicles": "交通与服务", "activities": "支线活动"}
# 上游有两个分类共用「纪念品与泳装」这个名字（品牌目录 / 实际门店），菜单里需区分
CATEGORY_NAME_OVERRIDE = {
    "native_classified_souvenir_swimwear": "纪念品与泳装（品牌）",
    "native_region_souvenir_swimwear": "纪念品与泳装（店铺）",
}


def load_i18n():
    en = json.loads((RAW / "locales" / "en.json").read_text(encoding="utf-8"))
    zh = {}
    for name, prefix in [("zh-ui.json", "ui."), ("zh-categories.json", "base."), ("zh-markers.json", "base.")]:
        p = ZH_DIR / name
        if p.exists():
            zh.update({prefix + k: v for k, v in json.loads(p.read_text(encoding="utf-8")).items()})
    return {**en, **zh}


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
    """Translate display fields only. Keep source keys, geometry and media paths intact."""
    terms = json.loads(Path(__file__).with_name('map-terms.zh.json').read_text(encoding='utf-8'))
    strings = data['strings']
    indices = {value: i for i, value in enumerate(strings)}
    for label in data['labels']:
        label['t'] = terms.get(label['t'], label['t'])
    for c in data['cats']:
        if c['key'] in CATEGORY_NAME_OVERRIDE:
            c['name'] = CATEGORY_NAME_OVERRIDE[c['key']]
        if c['name'] in terms:
            c.setdefault('originalName', c['name'])
            c['name'] = terms[c['name']]
        for m in c['markers']:
            for i in (2, 3, 4):  # title, hint, description; -1 means absent
                if m[i] < 0:
                    continue
                translated = terms.get(strings[m[i]])
                if translated is None:
                    continue
                if i == 2 and len(m) == 7:
                    m.append(m[2])  # keep the original title searchable
                if translated not in indices:
                    indices[translated] = len(strings)
                    strings.append(translated)
                m[i] = indices[translated]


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
    T = load_i18n()
    t = lambda k: T.get(k) or None  # noqa: E731

    datasets = json.loads((RAW / "datasets.json").read_text(encoding="utf-8"))["datasets"]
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
        for c in json.loads((RAW / d["path"]).read_text(encoding="utf-8")):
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
                rows.append([lng, lat, s(name), s(hint), s(desc), s(m.get("screenshot")), mkey])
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

    sections, used = [], set()
    for title, gs in SECTIONS:
        if gs is None:
            gs = [g for g in groups if g.startswith("native_vehicle_")]
        items = []
        for g in gs:
            if g not in groups:
                continue
            used.add(g)
            items.append({"key": g, "name": GROUP_NAME_OVERRIDE.get(g) or t(f"base.{g}.name") or g,
                          "cats": groups[g]})
        if items:
            sections.append({"title": title, "groups": items})
    left = [g for g in groups if g not in used]
    if left:
        sections.append({"title": "其他", "groups": [
            {"key": g, "name": t(f"base.{g}.name") or g, "cats": groups[g]} for g in left]})

    regions = json.loads((RAW / "data/gtavi/regions.json").read_text(encoding="utf-8"))
    labels = [{"t": m["title"], **dict(zip(("lng", "lat"), to_lnglat(m["x"], m["y"]))),
               "min": m.get("minZoom", 8), "max": m.get("maxZoom", 18), "imp": m.get("importance", "local")}
              for r in regions for m in r["markers"]]

    out = {"version": 1, "updated": __import__("datetime").date.today().isoformat(), "strings": strings, "cats": cats, "sections": sections, "labels": labels}
    merge_duplicate_categories(out)
    apply_display_order(out)
    localize_cards(out)
    localize_map(out)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(cats)} 个分类，{total} 个标记，{len(strings)} 条文本，"
          f"{OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
