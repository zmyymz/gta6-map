"""把 Open GTA 6 Map（CC BY 4.0）的社区数据下载为 raw/openmap/locations.json。

只取当前 GTAVIMap 精确数据里没有、且命名可核对的几类：
独特武器、打砸抢、藏身处、漂流瓶。
其余 kind（随机事件、金币、火烈鸟等）上游已有精确数据；weapon pickup / hidden package
的名称是攻略式描述短句（如 "$330 cash in box south side..."），无法给出可靠中文，故不导入。
坐标换算见其 assets.json：x = (gx + 16384) / 32, y = (16384 - gy) / 32。
"""
import json
import urllib.request
from pathlib import Path

BASE = "https://fbritoferreira.github.io/gta6"
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "raw" / "openmap"
UA = {"User-Agent": "Mozilla/5.0 (offline-map-builder)"}

# 只导入这些 (kind, type) 组合；其余（随机事件、金币、火烈鸟等）上游 GTAVIMap 已有精确数据
WANTED = {
    ("weapon", "Unique Weapon"): "openmap_unique_weapons",
    ("smash", "Smash 'n' Grab"): "openmap_smash_grabs",
    ("safehouse", "Safehouse"): "openmap_safehouses",
    ("safehouse", "Garage"): "openmap_safehouse_garages",
    ("bottle", "Message in a bottle"): "openmap_bottles",
}


def fetch():
    req = urllib.request.Request(f"{BASE}/data/locations.json", headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        rows = json.load(r)
    keep = [x for x in rows if (x.get("kind"), x.get("type")) in WANTED]
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "locations.json").write_text(json.dumps(keep, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    req = urllib.request.Request(f"{BASE}/data/districts.json", headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        districts = json.load(r)
    (OUT / 'districts.json').write_text(json.dumps(districts, separators=(',', ':')), encoding='utf-8')
    print(f"Open GTA 6 Map：共 {len(rows)} 条，保留 {len(keep)} 条 -> raw/openmap/locations.json")


if __name__ == "__main__":
    fetch()
