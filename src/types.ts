import type { SearchEngine } from './lib/search'

/** 单个习惯的提醒配置：固定时刻表 + 提前量 */
export interface HabitReminder {
  enabled: boolean
  /** 每天的执行时刻表（HH:mm，升序），每个时刻提前 leadMinutes 分钟提醒 */
  times: string[]
  /** 提前多少分钟提醒，0 ~ 120 */
  leadMinutes: number
}

/** 全局提醒配置：总开关 + 作息时段 */
export interface ReminderSettings {
  enabled: boolean
  /** 作息时段起点（HH:mm），时段外不提醒 */
  windowStart: string
  /** 作息时段终点（HH:mm），支持跨夜（如 22:00 → 06:00） */
  windowEnd: string
}

export interface Habit {
  id: string
  name: string
  /** 该习惯在热力图上的主色（#rrggbb） */
  color: string
  /** 每日目标次数，用于把「次数」映射成颜色深浅 */
  goal: number
  createdAt: string
  reminder: HabitReminder
}

export type DayRecord = Record<string, number>
export type Records = Record<string, DayRecord>

export type BackgroundKind = 'preset' | 'image' | 'color'

/** 当前支持的界面语言（全球使用人数前 10 的自然语言） */
export type Locale = 'zh-CN' | 'en' | 'es' | 'pt-BR' | 'de' | 'fr' | 'ja' | 'ru' | 'ar' | 'ko'
/** 语言偏好：auto = 跟随浏览器 */
export type LocalePreference = Locale | 'auto'

export interface BackgroundSettings {
  kind: BackgroundKind
  presetId: string
  imageUrl: string
  color: string
  /** 背景模糊 px */
  blur: number
  /** 暗化遮罩 0 ~ 0.8 */
  dim: number
  /** 持久化标记：imageUrl 的 data URL 被单独存到资产键时，这里记 'bg'（内存态不保留） */
  imageAsset?: string
}

/** 搜索框样式：对应 Infinity 设置里的「搜索框」一节 */
export interface SearchBoxSettings {
  /** 圆角百分比 0 ~ 100，按 27px 上限换算（100% → 27px 胶囊） */
  radius: number
  /** 宽度比例 0.6 ~ 1，相对搜索区最大宽度 */
  width: number
  /** 搜索框自身不透明度 0.4 ~ 1，100% 时为纯白不透明 */
  opacity: number
  /** 是否投影 */
  shadow: boolean
  /** 隐藏整个搜索框（只能从设置抽屉恢复） */
  hidden: boolean
  /** 提交后保留输入内容 */
  keepQuery: boolean
  /** 隐藏引擎按钮与引擎选择条，只能用当前引擎 */
  hideCategories: boolean
  /** 隐藏右侧提交按钮，Enter 仍可提交 */
  hideSubmit: boolean
}

export interface Settings {
  background: BackgroundSettings
  /** 玻璃卡片不透明度 0.25 ~ 1 */
  surfaceOpacity: number
  /** 玻璃卡片模糊 px */
  surfaceBlur: number
  search: SearchBoxSettings
  /** 搜索框外观改版版本；旧存档缺省视为 0，由一次性迁移升级旧默认值 */
  searchStyleRevision?: number
  showClock: boolean
  weekStart: 0 | 1
  searchEngine: string
  /** 已添加的内置引擎 id（目录顺序）；未加入的内置引擎不出现在引擎条 */
  addedEngines: string[]
  /** 用户自定义的搜索引擎，按添加顺序展示；图标可用本地图片、文字/颜色或自动 favicon */
  customEngines: SearchEngine[]
  locale: LocalePreference
  reminder: ReminderSettings
  activeHabitId: string | null
  fullCalendar: boolean
  /** 是否仍在使用首次安装生成的示例数据 */
  demo: boolean
}

export interface HabitoState {
  habits: Habit[]
  records: Records
  settings: Settings
}
