# GTA6 离线地图 · 简体中文版

《侠盗猎车手 VI》雷奥奈达州的互动地图。按中文地名、载具或卡名搜索，点开标记看位置提示与截图，拿到物品后记录进度；下载离线包后，没有网络也能继续用。不需要账号。

基于 [aillyzeux-ui/gta6-map](https://github.com/aillyzeux-ui/gta6-map)，增加了亮色／深色切换，并补全地图地名、点位和收藏卡的简体中文名称。

- 15,085 个点位、541 个分类、96 个地区标签
- 18 个卡组、480 张收藏卡，标出卡名、卡面颜色与获取位置；多数附有位置截图
- 界面、分类和收集提示为简体中文；英文原名保留，可用来搜索
- 亮色／深色界面切换，选择会记住
- 收集进度保存在本机，可导出、导入

## 使用须知

iPhone 要先在 Safari 里「添加到主屏幕」，再从主屏幕图标进入下载离线包——Safari 标签页和主屏幕应用的存储互相独立，在其中一边下载的数据另一边用不到。离线包含底图与截图，约 127 MB，需要站点启用 HTTPS。

收集进度不会同步到其他设备。换手机、换网址或清理网站数据前，先用「进度备份 → 导出进度」保存 JSON，再在新设备上导入；导入会覆盖当前记录，不合并。

## 自行部署

`docs/` 是可发布的静态网站，不需要构建工具或后端。

```bash
git clone https://github.com/zmyymz/gta6-map.git
cd gta6-map
python3 -m http.server 5180 --directory docs
```

发布到 GitHub Pages：Settings → Pages → Source 选 `Deploy from a branch`，分支 `main`、目录 `/docs`。放到其他静态服务器时完整发布 `docs/` 并启用 HTTPS，离线功能依赖 Service Worker。

## 更新数据与中文词表

| 文件 | 用途 |
| --- | --- |
| [`tools/card-names.zh.json`](tools/card-names.zh.json) | 收藏卡组名与单卡标题，按标记 ID 对照 |
| [`tools/map-terms.zh.json`](tools/map-terms.zh.json) | 载具、地名、商店、活动与位置提示的简中词表 |
| [`tools/compile.py`](tools/compile.py) | 原始数据 + 词表 → `docs/data/map.json` |
| [`tools/build.py`](tools/build.py) | 重新编译、生成离线分包、更新 Service Worker 缓存版本 |

只部署时不需要重建。要更新数据，先用 `tools/fetch.py` 准备 `raw/`，并备齐上游的基础中文词表（同级目录 `../gtavimap-zh/` 下的 `zh-ui.json`、`zh-categories.json`、`zh-markers.json`），再运行 `python3 tools/build.py`；缺这部分词表时，重编译的内容可能回退成英文。

## 已知限制

- 点位位置来自社区整理与攻略描述，部分只精确到建筑或街区，并非官方坐标。
- 底图与游戏画面版权归 Rockstar Games；本项目不提供游戏本身，也不与其关联。
- 简中用词参考 [GTA6MAP.IO 中文版](https://gta6map.io/zh-CN)，未找到对应项时采用本地译名；品牌、车型代号和需要辨认的招牌可能保留英文。

## 来源

- 原始项目：[GTA6 中文离线地图](https://github.com/aillyzeux-ui/gta6-map)
- 点位数据与截图：[Jean Ropke 的 GTAVIMap](https://jeanropke.github.io/GTAVIMap/)
- 地图引擎：[MapLibre GL JS](https://maplibre.org/)

非官方玩家工具，与 Rockstar Games、Take-Two Interactive 无关联。游戏商标、地图画面及第三方素材归各自权利人所有。