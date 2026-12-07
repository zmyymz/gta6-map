# 数据、素材与授权边界

本仓库不是 Rockstar Games 或 Take-Two Interactive 的官方项目，也不对游戏美术、截图、游戏名称或商标授予许可。

- 上游应用与离线工程：[aillyzeux-ui/gta6-map](https://github.com/aillyzeux-ui/gta6-map)。本 fork 没有为上游代码追加 MIT 等授权。
- 地图点位、底图、图标与截图来自 [Jean Ropke / GTAVIMap](https://jeanropke.github.io/GTAVIMap/)，离线发布方式沿用上游。原作者声明不替代游戏权利人的权利。`sources/snapshot.json.gz` 保留本次构建所用 JSON 输入，不是额外的素材授权。
- 社区补充点位：**Map data from [Open GTA 6 Map (fbritoferreira)](https://github.com/fbritoferreira/gta6)**，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。本版仅选择部分类别，转换坐标、去除部分重复车库并添加中文显示，保留源标识；攻略坐标可能为近似位置。本次未引入该项目的截图或 Lucide 图标。
- [MapLibre GL JS](https://maplibre.org/) 的 BSD-3-Clause 许可随库附在 [`docs/vendor/MAPLIBRE-LICENSE.txt`](docs/vendor/MAPLIBRE-LICENSE.txt)。
- 简中名称参照 [GTA6MAP.IO](https://gta6map.io/zh-CN)，另有本地参考译法。收藏目标与易错过提示参考 [GTA 6 Collectibles Tracker](https://github.com/Bigo47025/gta6-collectibles-tracker)，不是对游戏内奖杯条件的保证。
- 本 fork 新写的独立构建校验工具的授权见 [LICENSE](LICENSE)。未明确授予的第三方权利不包含在内。
