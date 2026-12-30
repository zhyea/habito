# Habito · 习惯新标签页

把 Chrome 新标签页变成一张习惯热力图：搜索、打卡、可视化一步到位。
TypeScript + Vue 3 + Vite，Manifest V3，无后端；搜索引擎图标只在首次抓取时联网，之后读本地缓存，数据只存在本机。

![紧凑热力图](docs/preview-compact.png)

## 能力

| 能力 | 说明 |
| --- | --- |
| 独占新标签页 | `chrome_url_overrides.newtab` 接管 `Ctrl/Cmd + T` |
| 右侧配置抽屉 | 背景、卡片外观、搜索、语言、习惯、数据，一屏可调（界面固定浅色） |
| 顶部搜索框 | 可切换已添加的内置引擎（默认百度 / 必应）与自定义引擎；「+ 添加」打开面板，默认页可添加雅虎 / Yandex / DuckDuckGo / 360搜索 / 搜狗 / YandexRU，自定义页可填名称与地址并选纯色图标（文字 / 字号 / 颜色）或本地图标；图标优先级为本地图标 → 手动文字/纯色 → 已缓存的站点 favicon → 名称首字 |
| GitHub 风格热力图 | 最近 53 周 × 7 天，月份轴、星期轴、悬浮详情、点击补记 |
| 每习惯独立配色 | 颜色深浅表示当天迭代次数（以「次/天」目标归一化为 4 档），多习惯按次数权重混色 |
| 整页日历模式 | 近 12 个月月历铺满整页，日期数字 + 热力底色，6 列自适应 |
| 定时提醒通知 | 每个习惯配若干执行时刻 + 提前量（分钟级），限制作息时段；只在未达标时提醒，通知上带「完成 +1」按钮 |
| 时钟在右上角 | 工具栏内右对齐的紧凑时钟（时间 + 日期 + 问候语），可与两个圆钮并排、窄屏自动截断 |
| 10 种语言 | 简中 / English / Español / Português (BR) / Deutsch / Français / 日本語 / Русский / العربية / 한국어，可跟随浏览器 |
| TypeScript + Vue | `<script setup lang="ts">`，`vue-tsc` 严格类型检查 |
| 分享成图 | 工具栏一键把当前视图渲染成 2160×1080 的 PNG：热力图 + 总迭代 / 活跃天数 / 最长连续，可走系统分享面板或直接下载 |

## 国际化

界面语言默认跟随浏览器（`navigator.languages` 依次匹配），也可在抽屉「语言」里固定为某一种。

| 语言 | 日期与数字 | 布局方向 |
| --- | --- | --- |
| 简体中文 | `12月8日 周二` / `1月` | LTR |
| 日本語 | `12月8日(火)` / `1月` | LTR |
| English / Español / Português / Deutsch / Français / Русский / 한국어 | `Intl.DateTimeFormat`（`Tue, Dec 8` / `mar. 8 déc.` / `12월 8일`） | LTR |
| العربية | `8 ديسمبر الثلاثاء` | **RTL** |

阿拉伯语下整页 `dir=rtl`：抽屉从左滑入、滑块填充从右往左、开关开启态朝左、工具栏贴左边；日期与月份名一律走 `Intl`，不用手写 10 份月份/星期表。

| 整页日历 | 设置抽屉 |
| --- | --- |
| ![整页日历](docs/preview-calendar.png) | ![抽屉](docs/preview-drawer.png) |

## 定时提醒

提醒按「每个习惯自己的执行时刻表」走，不是每天一条汇总：

| 配置项 | 位置 | 说明 |
| --- | --- | --- |
| 启用提醒 | 抽屉 · 提醒 | 总开关，关掉后后台连 `alarm` 一起清掉，不空转 |
| 生效时段 | 抽屉 · 提醒 | 如 `08:00 — 22:30`，时段外不提醒；支持跨夜（`22:00 → 06:00`） |
| 提醒时刻表 | 抽屉 · 提醒 · 每个习惯 | 一天可加多个时刻，如喝水 `09:00 / 13:00 / 16:30` |
| 提前量 | 同上 | 0–120 分钟，`09:00` 提前 5 分钟 → 实际 `08:55` 提醒；UI 实时显示换算结果 |

触发规则：

- 只在**未达标**时提醒（当天次数 < 每日目标），达标即静默；同一时刻只提醒一次。
- 通知带「完成 +1」按钮，点一下直接记一次，不用切标签页；点通知本体打开 Habito 新标签页。
- 提醒期间没确认也没关系：下一个计划时刻到点会再提醒一次，不叠加轰炸。

实现要点：

- **每分钟一次 `alarm`**（不是每个时刻注册一个），命中判定交给纯函数 `lib/reminder.ts`，下游好测。
- **后台绝不写主状态**：通知按钮的 +1 写进独立的增量桶 `habito:bumps:v1`，页面消费时只扣掉已消费的数量。页面每 350ms 防抖全量回写 `habito:state:v1`，两边共写一个键必然互相覆盖、丢打卡。
- **service worker 单文件**：MV3 里 SW 动态 import 相对 chunk 会失败，所以后台用 `vite.background.config.ts` 单独构建并 `inlineDynamicImports`，`npm run verify` 会检查产物里没有相对 import。

> 系统通知只在装成扩展后可用；`npm run dev` / `preview` 里抽屉会显示「预览环境没有系统通知能力」。

## 开发与构建

```bash
npm install
npm run dev        # 浏览器预览（chrome.storage 不可用，自动回落到 localStorage）
npm run preview    # 预览构建产物 dist/（http://localhost:5199）
npm run typecheck  # vue-tsc --noEmit
npm run build      # 类型检查 + 界面构建 + 后台构建 → dist/
npm run verify     # 199 项契约与行为断言：产物契约 29 + 提醒逻辑 26 + 后台冒烟 15 + 存储 22 + 分享统计 22 + 搜索引擎 74 + 图标缓存 11
npm run icons      # 重新生成 public/icons 下的 PNG 图标
```

## 装进 Chrome

1. `npm run build`、`npm run verify`
2. 打开 `chrome://extensions`，开启右上角「开发者模式」
3. 点「加载已解压的扩展程序」，选择项目下的 `dist/` 目录
4. 新建标签页即可看到 Habito

> 更新代码后重新 `npm run build`，在扩展页点一次刷新按钮。
> 注意：Chrome 137+ 已不再支持命令行 `--load-extension`，只能通过扩展页手动加载。
> 安装时会提示「读取所有网站数据」：manifest 声明了 `<all_urls>` host_permissions，仅用于首次抓取 favicon；抓到后存本地，后续不再联网。

## 自定义搜索引擎

引擎条末尾的「+ 添加」（或抽屉「通用 · 搜索引擎」里的同名按钮）打开添加面板，分「默认 / 自定义」两栏：

- **默认**：内置引擎目录（百度、必应、雅虎、Yandex、DuckDuckGo、360搜索、搜狗、YandexRU），带简介与「添加 / 已添加」按钮；初始只有百度、必应已添加，其余点「添加」后才进入引擎列表（齿轮抽屉里可删除，至少保留一个引擎）。
- **自定义**：填名称与搜索地址（用 `%s` 标记关键词位置，例如 `https://example.com/search?q=%s`），图标可选「纯色图标」（图标文字、字体大小 12~48、颜色预设或自定义取色）或「本地图标」（选本地图片自动缩到 128px PNG 后以 data URL 存入本地设置），最多 12 个。

图标优先级：本地图标 → 手动文字 / 纯色 → 已缓存的站点 favicon → 名称首字。

自动获取的 favicon 只抓一次：转成 data URL 写入 `chrome.storage.local`（键 `habito:engine-icons:v1`），之后所有引擎条、搜索框、设置抽屉都读这份缓存，不再发网络请求。同一 URL 的并发挂载共用一次抓取；抓失败的记录保留 24 小时，期间不会反复重试。

搜索框默认是纯白胶囊 + 左侧引擎图标 + 右侧深色搜索按钮，可在抽屉「外观 · 搜索框」调圆角、大小、不透明度与各开关。旧版本存档升级时会把仍精确等于旧默认值的字段（圆角 50%、不透明度 0.64、隐藏按钮、隐藏引擎条）一次性迁到新默认，手动调过的值不受影响。

## 交互速查

- `Ctrl/Cmd + K` 或 `/`：聚焦搜索框
- 点击任意日期格：打开当日打卡面板，`−/+` 调整各习惯次数
- 习惯胶囊上的 `+`：为「今天」快速 +1
- 点习惯胶囊：只看该习惯的热力图（再点一次回到全部）
- `Esc`：依次关闭打卡面板、设置抽屉、整页模式
- 系统通知上的「完成 +1」：直接为对应习惯记一次，通知随即消失
- 工具栏「分享」按钮：生成 2160×1080 的卡片图，支持系统分享或下载 PNG；筛选了单个习惯时，卡片只画它

## 数据

- 存储位置：`chrome.storage.local`，键 `habito:state:v1`；开发环境回落 `localStorage`
- 通知按钮产生的 +1 走独立增量桶 `habito:bumps:v1`，页面加载 / 运行时会合并并扣减，不会和主状态互相覆盖
- 首次安装会生成 3 个习惯 + 近一年的示例数据，抽屉「数据」里可一键清空
- 支持导出 / 导入 JSON 备份；本地背景图会压缩为 JPEG 后存入扩展存储
- 分享卡片**不读取本地背景图**，只用浅色底与习惯色光晕：绘制要保持同步（`navigator.share` 依赖用户激活），也避免把私人图片顺手分享出去
- 所有设置改动按 350ms 防抖落盘，刷新与重开标签页都能恢复

## 设计要点

- **单色热力填充**：一天的格子只用一个颜色——各习惯按「当天次数 / 每日目标」取深浅档位，再以次数为权重混合。既保留习惯配色，又不会在小格子里切出碎片。
- **两种视图分工**：紧凑视图看全年趋势（53 周），整页日历看具体日期与当月总量。
- **玻璃卡片**：透明度 / 磨砂 / 背景模糊 / 暗化都可调。
- **状态就地合并**：`state.settings` 与 `settings.background` 始终复用同一对象引用，避免子组件在 setup 期捕获到被替换的旧对象。
- **文案与日期分离**：`lib/date.ts` 只算周网格、月份槽位、月历区块，输出纯数字；所有文案与格式化集中在 `i18n/`，`MESSAGES` 以中文基准字典推导 `MessageKey`，其余 9 种语言用 `Record<MessageKey, string>` 强制 key 完整。

## 目录

```
src/
  App.vue                   页面骨架、背景层、快捷键、视图切换
  background.ts             MV3 后台：每分钟 tick、发通知、通知按钮 +1
  components/
    SearchBar.vue           顶部搜索（引擎可选，图标自动获取）
    EngineIcon.vue          引擎图标：本地图标 → 文字/纯色 → favicon → 名称首字
    AddEnginePanel.vue      添加搜索引擎面板（默认引擎目录 / 自定义引擎表单）
    ContributionGraph.vue   紧凑热力图（53 周，月份轴随宽度对齐）
    MonthCalendar.vue       整页月历（12 个月，6 列自适应）
    HabitChips.vue          习惯胶囊：筛选 + 今日 +1
    HeatTip.vue             悬浮详情（日期 + 各习惯次数）
    HeatLegend.vue          少 → 多 图例
    DayPopover.vue          单日打卡面板
    SettingsDrawer.vue      右侧配置抽屉
    ShareMenu.vue           工具栏分享菜单（系统分享 / 下载 PNG）
    ClockPanel.vue          右上角时钟与日期
  composables/useHeatTip.ts 悬浮定位与内容（两视图共用）
  i18n/
    messages.ts             10 语言字典 + 语言清单
    index.ts                t() / 数字 / 日期（Intl 驱动）+ RTL 判定
  lib/
    date.ts                 周网格、月份标签、月历区块
    color.ts                深浅档位、混色、可读前景色
    heat.ts                 单日热力底色 / 当日总量
    reminder.ts             提醒判定纯函数（时刻表、提前量、作息时段、未达标）
    bumps.ts                通知按钮 +1 的增量桶读写
    storage.ts              chrome.storage.local（含 localStorage 回落）
    search.ts               搜索引擎、favicon 地址推导、自定义引擎校验与 URL 识别
    engine-icons.ts         favicon 抓取转 data URL + 本地缓存（含失败负缓存）
    image.ts                本地背景图缩放压缩
    share.ts                分享统计口径（区间、活跃天数、最长连续）
    share-card.ts           2160×1080 卡片 Canvas 渲染与 PNG 导出
    backgrounds.ts          8 套渐变预设
  store/habito.ts           全局状态 + 持久化 + 示例数据
scripts/
  gen-icons.mjs             零依赖 PNG 图标生成
  verify-dist.mjs           构建产物契约校验（22 项）
  verify-reminder.mjs       提醒判定纯逻辑断言（26 项）
  verify-background.mjs     mock chrome 真跑 background.js 的冒烟（15 项）
  verify-share.mjs          分享统计纯逻辑断言（22 项）
  verify-search.mjs         搜索引擎目录 / 已添加引擎 / 本地图标 / 自定义引擎断言（69 项）
  verify-engine-icons.mjs   图标缓存行为断言（11 项：抓一次、不重复请求、落盘命中）
vite.background.config.ts   后台单文件构建（inlineDynamicImports）
public/manifest.json        MV3 清单
```
