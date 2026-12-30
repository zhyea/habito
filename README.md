# Habito · 习惯新标签页

把 Chrome 新标签页变成一张习惯热力图：搜索、打卡、可视化一步到位。
TypeScript + Vue 3 + Vite，Manifest V3，无后端；内置引擎图标随扩展打包，不联网抓取任何站点，数据只存在本机。

![紧凑热力图](docs/preview-compact.png)

## 能力

| 能力 | 说明 |
| --- | --- |
| 独占新标签页 | `chrome_url_overrides.newtab` 接管 `Ctrl/Cmd + T` |
| 右侧配置抽屉 | 背景、卡片外观、搜索、语言、习惯、数据，一屏可调（界面固定浅色） |
| 顶部搜索框 | 可切换已添加的内置引擎（默认百度 / 必应）与自定义引擎；「+ 添加」打开面板，默认页可添加雅虎 / Yandex / DuckDuckGo / 360搜索 / 搜狗 / YandexRU，自定义页可填名称与地址并选纯色图标（文字 / 字号 / 颜色）或本地图标；图标优先级为本地图标 → 手动文字/纯色 → 随包内置图标（无图标时用名称首字） |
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
- 短时延迟可补发：后台记录上次 tick 时间，**15 分钟容忍窗口**内错过的提醒会补发；休眠超过窗口时只补窗口内最近一个，不会集中轰炸。
- 通知带「完成 +1」按钮，点一下直接记一次，不用切标签页；点通知本体打开 Habito 新标签页。
- 提醒期间没确认也没关系：下一个计划时刻到点会再提醒一次，不叠加轰炸。
- 设置里的预览与后台共用同一套判定（提前量、生效时段、跨日丢弃），会被跳过的点标注「超出时段 / 跨日无效 / 生效时段不完整」。

实现要点：

- **每分钟一次 `alarm`**（不是每个时刻注册一个），命中判定交给纯函数 `lib/reminder.ts`（`dueReminders` / `dueRemindersSince`），下游好测。
- **统一写入者**：后台通知按钮的 +1 不再写独立增量桶，而是作为带唯一 id 的幂等 op 交给 `lib/writer.ts`，在 `navigator.locks` 锁内读最新存档 → 应用 op → 连同 `appliedOps` 去重表一次写入 `habito:state:v1`；只有确认持久化成功才清掉通知。旧版 `habito:bumps:v1` 仅在启动时做一次迁移读取。
- **service worker 单文件**：MV3 里 SW 动态 import 相对 chunk 会失败，所以后台用 `vite.background.config.ts` 单独构建并 `inlineDynamicImports`，`npm run verify` 会检查产物里没有相对/动态 import。

> 系统通知只在装成扩展后可用；`npm run dev` / `preview` 里抽屉会显示「预览环境没有系统通知能力」。

## 开发与构建

```bash
npm install
npm run dev        # 浏览器预览（chrome.storage 不可用，自动回落到 localStorage）
npm run preview    # 预览构建产物 dist/（http://localhost:5199）
npm run typecheck  # vue-tsc --noEmit
npm run build      # 类型检查 + 界面构建 + 后台构建 → dist/
npm run verify     # 250 项契约与行为断言：产物契约 39 + 提醒逻辑 44 + 后台冒烟 18 + 存储 33 + 分享统计 34 + 搜索引擎 82；另有 scripts/verify-regressions.mjs（37 项跨页/恢复/口径回归）
npm run icons      # 重新生成 public/icons 下的 PNG 图标
```

## 装进 Chrome

1. `npm run build`、`npm run verify`
2. 打开 `chrome://extensions`，开启右上角「开发者模式」
3. 点「加载已解压的扩展程序」，选择项目下的 `dist/` 目录
4. 新建标签页即可看到 Habito

> 更新代码后重新 `npm run build`，在扩展页点一次刷新按钮。
> 注意：Chrome 137+ 已不再支持命令行 `--load-extension`，只能通过扩展页手动加载。
> 安装时不再申请读取所有网站数据的权限（无 `host_permissions`），内置引擎图标随包提供。

## 自定义搜索引擎

引擎条末尾的「+ 添加」（或抽屉「通用 · 搜索引擎」里的同名按钮）打开添加面板，分「默认 / 自定义」两栏：

- **默认**：内置引擎目录（百度、必应、雅虎、Yandex、DuckDuckGo、360搜索、搜狗、YandexRU），带简介与「添加 / 已添加」按钮；初始只有百度、必应已添加，其余点「添加」后才进入引擎列表（齿轮抽屉里可删除，至少保留一个引擎）。
- **自定义**：填名称与搜索地址（用 `%s` 标记关键词位置，例如 `https://example.com/search?q=%s`），图标可选「纯色图标」（图标文字、字体大小 12~48、颜色预设或自定义取色）或「本地图标」（选本地图片自动缩到 128px PNG 后以 data URL 存入本地设置），最多 12 个。

图标优先级：本地图标 → 手动文字 / 纯色 → 随包内置图标（`public/icons/engines/`）→ 名称首字。

内置引擎图标（百度 / 必应 / Yandex / YandexRU / 360搜索 / 搜狗）随扩展打包；雅虎与 DuckDuckGo 无随包图标，回退为名称首字。扩展不联网抓取 favicon，也不会向未添加的站点发请求（页面加载零外站请求由回归脚本断言）。

搜索框默认是纯白胶囊 + 左侧引擎图标 + 右侧深色搜索按钮，可在抽屉「外观 · 搜索框」调圆角、大小、不透明度与各开关。旧版本存档升级时会把仍精确等于旧默认值的字段（圆角 50%、不透明度 0.64、隐藏按钮、隐藏引擎条）一次性迁到新默认，手动调过的值不受影响。

## 交互速查

- `Ctrl/Cmd + K` 或 `/`：聚焦搜索框（弹窗打开时不触发；弹窗内 Tab 焦点限定在最上层浮层，关闭后还原）
- 点击任意日期格：打开当日打卡面板，`−/+` 调整各习惯次数；筛选单习惯时只列该习惯，并另列全部合计
- 习惯胶囊上的 `+`：为「今天」快速 +1（跨过午夜会记到新的一天）
- 点习惯胶囊：只看该习惯的热力图（再点一次回到全部）；悬浮详情、弹窗、分享图跟随同一筛选
- `Esc`：依次关闭添加引擎面板、打卡面板、设置抽屉、分享菜单、整页模式；搜索框内 Esc 先收起引擎条
- 系统通知上的「完成 +1」：直接为对应习惯记一次，通知随即消失
- 工具栏「分享」按钮：生成 2160×1080 的卡片图，支持系统分享或下载 PNG；区间跟随当前视图（紧凑 53 周 / 整页 12 个自然月），统一截至今天，未来记录不参与统计

## 数据

- 存储位置：`chrome.storage.local`，主键 `habito:state:v1`（含 `appliedOps` 去重表）；开发环境回落 `localStorage`
- 写入模型：页面修改先本地乐观更新，再折成幂等 op（`habito:outbox:v1` 持久化未确认队列）交给 service worker 唯一的写入者在锁内落盘；多标签页、后台通知并发不再互相覆盖，读取失败或存档损坏时停写并提示重试/导出原始存档
- 本地背景图 data URL 单独存 `habito:asset:bg:v1`，主存档只留引用，打卡等高频写入不重复序列化大图
- 旧版 `habito:bumps:v1` 仅保留读取用于一次性迁移，迁移成功后清空
- 首次安装会生成 3 个习惯 + 近一年的示例数据，抽屉「数据」里可一键清空
- 支持导出 / 导入 JSON 备份（默认习惯与打卡记录，可勾选「备份包含设置」；导入前校验格式与数量上限并确认替换范围）
- 重置分两档：「恢复外观」只重置背景 / 卡片 / 搜索框；「重置全部设置」还会清掉自定义引擎、语言、提醒开关与时段等，确认框会列明影响范围；习惯与记录不受影响
- 分享卡片**不读取本地背景图**，只用浅色底与习惯色光晕：绘制要保持同步（`navigator.share` 依赖用户激活），也避免把私人图片顺手分享出去
- 习惯/设置的修改按 120ms 防抖折成字段级补丁 op；写入失败时界面提示「保存失败，稍后会自动重试」并在恢复后补上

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
    SearchBar.vue           顶部搜索（引擎可选，图标随包/本地）
    EngineIcon.vue          引擎图标：本地图标 → 文字/纯色 → 随包内置 → 名称首字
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
  composables/
    useHeatTip.ts           悬浮定位与内容（两视图共用，跟随筛选口径）
    useToday.ts             共享响应式日期（午夜/重新可见时刷新）
  i18n/
    messages.ts             10 语言字典 + 语言清单
    index.ts                t() / 数字 / 日期（Intl 驱动）+ RTL 判定
  lib/
    date.ts                 周网格、月份标签、月历区块
    color.ts                深浅档位、混色、可读前景色
    heat.ts                 单日热力底色 / 当日总量
    reminder.ts             提醒判定纯函数（时刻表、提前量、作息时段、补发、预览）
    ops.ts                  幂等 op 定义与纯 reducer（bump/setCount/习惯/设置/导入）
    writer.ts               单一写入者：锁内读改写、appliedOps 去重、outbox 重试
    storage.ts              chrome.storage.local 读写（四态/五态结果、大图拆分、localStorage 回落）
    import.ts               备份 JSON 校验与迁移（习惯/记录/可选设置）
    bumps.ts                旧版增量桶（仅保留读取用于迁移）
    search.ts               搜索引擎、URL 识别、引擎配置归一化
    backgrounds.ts          8 套渐变预设（预设名走 i18n）
    image.ts                本地背景图缩放压缩（800KB 阈值）
    share.ts                分享统计口径（区间、活跃天数、最长连续）
    share-card.ts           2160×1080 卡片 Canvas 渲染与 PNG 导出
    backgrounds.ts          8 套渐变预设
  store/habito.ts           全局状态 + 持久化 + 示例数据
scripts/
  gen-icons.mjs             零依赖 PNG 图标生成
  verify-dist.mjs           构建产物契约校验（39 项）
  verify-reminder.mjs       提醒判定纯逻辑断言（44 项）
  verify-background.mjs     mock chrome 真跑 background.js 的冒烟（18 项，固定时钟）
  verify-share.mjs          分享统计 / 区间口径 / RTL 卡片排版断言（34 项）
  verify-search.mjs         搜索引擎目录 / 已添加引擎 / 本地图标 / 自定义引擎断言（82 项）
  verify-storage.mjs        存储层读写、失败分支与背景图拆分断言（33 项）
  verify-regressions.mjs    审查问题回归断言（37 项：跨页并发、恢复、导入、口径）
vite.background.config.ts   后台单文件构建（inlineDynamicImports）
public/manifest.json        MV3 清单
public/icons/engines/       随包内置引擎图标
```
