# Reborn · 人生 RPG 打卡练级器

把日常习惯变成角色练级：打卡攒 XP、六大属性升级、金币兑换心愿。单页网页，数据只存在你自己的浏览器里。

- 实现计划：[docs/PLAN.md](docs/PLAN.md)
- 在线版：部署后为 `https://alienwarewu-max.github.io/Reborn/`（P8 阶段开启）

## 当前进度

| 阶段 | 内容 | 状态 |
|---|---|---|
| P0 | 规则定稿（等级/金币/连击/循环/冲刺） | ✅ |
| P1 | 数据地基（rules / store / seed + 测试） | ✅ |
| P1.5 | 后台管理页：任务 / 属性 / 分类 CRUD | ✅ |
| P1.6 | Lv.0 起步、未到期锁、任务生效区间、顶栏时钟 | ✅ |
| P1.7 | 区间最优先、角色牌（头像/名称）、emoji 图标选择器、统计格对齐 | ✅ |
| P1.8 | 跨设备同步（GitHub 私有仓库当数据中转） | ✅ |
| P2 | 仪表盘 UI | 待做 |

规则要点：六大属性 **Lv.0** 起步，总等级 = 六属性等级之和；门槛 `100 + 50 × n`。周期任务**未到建议日淡显且不能打卡**，到建议日当天起可打（错过还能补）。任务可设**生效日期区间**，区间外完全不出现；**设了区间的任务区间最优先**，本周期任意一天都能打，建议日只作高亮。

- `index.html`：打卡页（当前是 P1 自检界面，P2 会做成正式仪表盘）
- `admin.html`：后台管理页，建任务、改分类、调属性、导入导出

两页共用同一份 `localStorage`，一处保存、另一处刷新即生效。

## 本地打开

双击 `index.html` 或 `admin.html` 都行（无构建、无依赖）。用本地服务器更稳：

```bash
python -m http.server 8765
# http://127.0.0.1:8765/index.html  打卡页
# http://127.0.0.1:8765/admin.html  后台
```

> 注意：`file://` 打开和 GitHub Pages 打开是**两套独立存储**，数据不互通。日常使用请固定用一个入口。

## 跨设备同步（手机 ↔ 电脑）

数据不经过任何第三方服务，存成你自己 **GitHub 私有仓库**里的一个 `data.json`，两端共用同一个 token 读写。

顶栏点「同步」按钮 → 填仓库与 token → 启用。之后：

- 打卡、改任务、兑换心愿后约 2 秒自动上传
- 切回页面（`focus` / 可见性变化）自动拉取一次
- 手机和电脑各自刷新，看到的是同一份数据

**合并规则**（`store.mergeStates`）：

- 打卡记录（`events`）是 append-only 事实源，按 `id` 取并集 → 两端打卡都不丢
- 任务 / 分类 / 属性 / 心愿 / 设置整块取 `configUpdatedAt` 较新的一侧
- 出厂示例数据 `configUpdatedAt = 0`，所以新设备首次同步一定服从云端，不会被默认任务覆盖

**安全边界**：token 只存在该设备的 `localStorage`（`reborn.sync.v1`），不进 state、不进导出备份、不进仓库；页面代码公开，但没有 token 读不到私有仓库。断网时照常打卡，联网后自动补推。

## 跑测试

需要 Node（无第三方依赖）：

```bash
node tests/rules.test.js
node tests/admin.test.js
node tests/sync.test.js
```

覆盖：04:00 业务日边界、ISO 周跨年（2026-W53）、等级公式（Lv.0 起步）、连击加成、周期键幂等、未到期锁定、区间最优先（含建议日落区间外的死锁）、折叠区分组、冲刺分母（154 与区间截断）、金币结算与撤销、玩家头像与名称校验、导入导出，后台的任务/分类/属性增改删与校验，以及跨设备合并（事件并集、配置取新、新设备不被默认数据覆盖）与 GitHub 通道（空仓库首传、远端新增并入、409 冲突重试、鉴权失败翻译）。

## 目录

```
index.html            打卡页入口
admin.html            后台管理页入口
assets/rules.js       纯函数：业务日、周期键、等级、连击、今日列表、冲刺
assets/store.js       状态与持久化：打卡/撤销/兑换/任务/分类/属性/导入导出
assets/seed.js        初始六大属性 + 7 个示例任务
assets/sync.js        跨设备同步：GitHub 私有仓库读写、合并、防抖推送
assets/sync-ui.js     顶栏同步按钮与配置面板（两页共用）
assets/app.js         打卡页界面逻辑（P2 重做）
assets/admin.js       后台页界面逻辑
assets/styles.css     公共样式
assets/admin.css      后台页样式
tests/rules.test.js   规则与数据层断言（122 项）
tests/admin.test.js   后台 CRUD 断言（47 项）
tests/sync.test.js    同步与合并断言（41 项）
docs/PLAN.md          实现计划
```

## 仓库约定

- 主分支 `main`，提交信息用中文，写清「做了什么 + 为什么」
- `.workbuddy/` 已在 `.gitignore` 中排除（本地记忆，不入库）
- 仓库为 Public（GitHub Free 的 Pages 只支持公开仓库），页面不含任何个人数据
