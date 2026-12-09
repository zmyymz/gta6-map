# GTA6 离线地图 · 简体中文版

雷奥奈达州的中文互动地图。可按中英文地名、载具名或卡名搜索，标记已收集、记录笔记，或把点位链接发给朋友。无需账号，个人记录保存在本机。

- **16,582 个点位、576 个分类**：其中 16,418 个来自 GTAVIMap，164 个来自 Open GTA 6 Map。社区整理点位在详情里单独标明，位置可能为近似值。
- **收藏卡优先**：18 个卡组、480 张不同的卡。有两张卡各有两个候选位置，因此地图上有 482 个卡片标记；同一张卡只计算一次进度。支持组内前后切换、最近未收集和附近路线。路线连接同类点位，最多 10 个目的地，**不是道路导航**。
- **地区与路线**：可按 10 个有社区边界的地区筛选，查看视野内点位和该地区的标记进度；未匹配点位单列，不凭最近地名猜归属。
- 默认亮色，支持深色。可按 `/` 搜索，在点位弹窗内用左右方向键切换。原日间底图保持不变。

## 离线与备份

iPhone 建议用 Safari 添加到主屏幕，再从主屏幕图标下载离线内容。**轻量版约 2.5 MiB**，含 8–12 级概览底图，不含截图；**完整版约 314 MiB**，含全部底图和截图。中断可续传，从轻量版升级不会重复下载已有分包。

进度、私人标记与笔记不跨设备同步。换手机、换网址或清理存储前，请在「进度备份」中导出 JSON。旧版备份也可导入；能可靠对应的旧 ID 自动迁移，无法判定的记录保留，不会随意配到另一个点位。

## 运行与部署

需要 Python 3.10 或以上版本，无需 npm、API 密钥或数据库。

```sh
git clone https://github.com/zmyymz/gta6-map.git
cd gta6-map
python3 tools/build.py
python3 tools/validate.py
python3 -m http.server 5180 --bind 127.0.0.1 --directory docs
```

构建从仓库内固定快照读取数据，**不联网，不依赖外部翻译目录**；`docs/pack/` 在构建时生成，不随新版本提交。向静态服务器上传**构建后完整的 `docs/`**，并启用 HTTPS。GitHub Pages 请将 Source 选为 **GitHub Actions**，再手动运行 **Publish offline map to Pages**，不要直接部署未经构建的分支目录。

## 维护

每周的 **Upstream data report** 只生成变更报告，不自动覆盖数据。需要更新时：

```sh
python3 tools/fetch.py data    # 刷新 GTAVIMap 数据，补全图片
python3 tools/openmap.py       # 更新选定的社区点位
python3 tools/snapshot.py      # 固定本次经过检查的原始 JSON
python3 tools/build.py && python3 tools/validate.py
```

翻译词表在 `tools/*.zh.json`。上游改 ID 时，发布前核对 `docs/data/key-migration.json`；不要按行号迁移。更新不会重绘底图。验收通过后，发布生成的整个 `docs/`。

基于 [aillyzeux-ui/gta6-map](https://github.com/aillyzeux-ui/gta6-map)。源数据、游戏素材归属与许可范围详见 [NOTICE.md](NOTICE.md)。

分类图标由 `tools/icon_atlas.py` 预合成为一张无损 WebP，地图、搜索和菜单共用。常规构建无需额外依赖；修改分类图标、配色或加入新图标后，先更新 `docs/data/map.json`（`python3 tools/compile.py`），在装有 Pillow 的环境运行 `python3 tools/icon_atlas.py`，再按上面的步骤构建、校验并保留生成的图集和索引。
