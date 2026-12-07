# Reborn · 人生 RPG 打卡练级器

把日常习惯变成角色练级：打卡攒 XP、六大属性升级、金币兑换心愿。单页网页，数据只存在你自己的浏览器里。

- 实现计划：[docs/PLAN.md](docs/PLAN.md)
- 在线版：部署后为 `https://alienwarewu-max.github.io/Reborn/`（P8 阶段开启）

## 当前进度

| 阶段 | 内容 | 状态 |
|---|---|---|
| P0 | 规则定稿（等级/金币/连击/循环/冲刺） | ✅ |
| P1 | 数据地基（rules / store / seed + 79 项测试） | ✅ |
| P2 | 仪表盘 UI | 待做 |

P1 阶段的 `index.html` 是**自检页**，不是最终界面，用来验证数据层在浏览器里跑得通。

## 本地打开

直接双击 `index.html` 即可（无构建、无依赖）。

> 注意：`file://` 打开和 GitHub Pages 打开是**两套独立存储**，数据不互通。日常使用请固定用一个入口。

## 跑测试

需要 Node（无第三方依赖）：

```bash
node tests/rules.test.js
```

覆盖：04:00 业务日边界、ISO 周跨年（2026-W53）、等级公式（145 XP → Lv2 45/150）、连击加成、周期键幂等、折叠区分组、冲刺分母（154）、金币结算与撤销、导入导出。

## 目录

```
index.html            入口（P1 自检页）
assets/rules.js       纯函数：业务日、周期键、等级、连击、今日列表、冲刺
assets/store.js       状态与持久化：打卡/撤销/兑换/任务管理/导入导出
assets/seed.js        初始六大属性 + 7 个示例任务
assets/app.js         界面逻辑（P2 重做）
assets/styles.css     样式
tests/rules.test.js   零依赖断言脚本
docs/PLAN.md          实现计划
```

## 仓库约定

- 主分支 `main`，提交信息用中文，写清「做了什么 + 为什么」
- `.workbuddy/` 已在 `.gitignore` 中排除（本地记忆，不入库）
- 仓库为 Public（GitHub Free 的 Pages 只支持公开仓库），页面不含任何个人数据
