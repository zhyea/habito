export interface SearchEngine {
  id: string
  name: string
  /** 搜索地址：内置引擎以参数开头，自定义引擎用 %s 标记关键词位置 */
  url: string
  /** 品牌色：图标加载失败时才用，只用于引擎图标底色，不参与主题变量 */
  color: string
  /** 图标内的单字标记：没有随包/本地图标时兜底 */
  glyph: string
  /** 显式图标：内置填随包资源路径（icons/engines/…），自定义存本地图片 data URL */
  icon?: string
  /** 用户自定义引擎标记 */
  custom?: boolean
  /** 手动图标文字（1~2 字）；设置后优先于兜底字形 */
  iconText?: string
  /** 手动图标字号，编辑值 12~48，默认 30 */
  iconFontSize?: number
  /** 手动图标背景色 #rrggbb */
  iconColor?: string
}

export interface CustomEngineInput {
  name?: unknown
  url?: unknown
  icon?: unknown
  iconText?: unknown
  iconFontSize?: unknown
  iconColor?: unknown
}

export const ICON_FONT_MIN = 12
export const ICON_FONT_MAX = 48
export const DEFAULT_ICON_FONT = 30
/** 自定义引擎本地图标 data URL 上限，超出的不写进设置存档 */
export const MAX_ICON_DATA_URL = 512 * 1024

/**
 * 内置引擎目录（照 Infinity 截图：百度、必应、雅虎、Yandex、DuckDuckGo、360搜索、搜狗、YandexRU）。
 * 只有加进 settings.addedEngines 的才出现在引擎条与设置栅格里。
 */
export const SEARCH_ENGINES: SearchEngine[] = [
  { id: 'baidu', name: '百度', url: 'https://www.baidu.com/s?wd=', color: '#2b35dd', glyph: '百', icon: 'icons/engines/baidu.ico' },
  { id: 'bing', name: '必应', url: 'https://www.bing.com/search?q=', color: '#0f7fa8', glyph: 'B', icon: 'icons/engines/bing.ico' },
  { id: 'yahoo', name: '雅虎', url: 'https://search.yahoo.com/search?p=', color: '#5f01d1', glyph: 'Y' },
  { id: 'yandex', name: 'Yandex', url: 'https://yandex.com/search/?text=', color: '#fc3f1d', glyph: 'Y', icon: 'icons/engines/yandex.ico' },
  { id: 'ddg', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=', color: '#de5833', glyph: 'D' },
  { id: 'so360', name: '360搜索', url: 'https://www.so.com/s?q=', color: '#16a34a', glyph: '3', icon: 'icons/engines/so360.png' },
  { id: 'sogou', name: '搜狗', url: 'https://www.sogou.com/web?query=', color: '#ff6a00', glyph: '搜', icon: 'icons/engines/sogou.png' },
  { id: 'yandexru', name: 'YandexRU', url: 'https://yandex.ru/search/?text=', color: '#fc3f1d', glyph: 'Y', icon: 'icons/engines/yandexru.ico' },
]

/** 默认已添加的内置引擎：截图里只有百度、必应是已添加状态 */
export const DEFAULT_ADDED_ENGINES = ['baidu', 'bing']
/** 默认选中 / 无效 id 回落用的引擎 */
export const DEFAULT_ENGINE_ID = 'bing'

export const MAX_CUSTOM_ENGINES = 12

/** 自定义引擎兜底色，按地址稳定取色，避免每次刷新颜色都变 */
const CUSTOM_COLORS = ['#4f7cff', '#12b886', '#8b5cf6', '#f59e0b', '#ec4899', '#0ea5e9', '#ef4444']

/** 已添加的内置引擎（按目录顺序）+ 自定义引擎，所有需要展示/选择引擎的地方共用这一份顺序 */
export function allEngines(
  customEngines: SearchEngine[] = [],
  addedEngines: string[] = DEFAULT_ADDED_ENGINES,
): SearchEngine[] {
  const added = new Set(addedEngines)
  return [...SEARCH_ENGINES.filter(engine => added.has(engine.id)), ...customEngines]
}

/** 清理存档里的已添加引擎：只保留目录内 id、去重，并恢复目录顺序 */
export function normalizeAddedEngines(input: unknown): string[] {
  if (!Array.isArray(input)) return [...DEFAULT_ADDED_ENGINES]
  const wanted = new Set(input.filter((id): id is string => typeof id === 'string'))
  return SEARCH_ENGINES.filter(engine => wanted.has(engine.id)).map(engine => engine.id)
}

/**
 * 随包图标路径（如 `icons/engines/bing.ico`）：既不是远程 URL 也不是本地 data URL。
 * 图标全部随扩展打包，不再为 favicon 申请 <all_urls> 或访问未添加的站点。
 */
export function isBundledIcon(icon: unknown): icon is string {
  return typeof icon === 'string' && icon.length > 0 && !/^(https?:|data:|\/\/)/i.test(icon)
}

/** 本地图标 data URL 校验：只收 base64 的 image/*，并限制体积 */
export function isLocalIcon(icon: unknown): icon is string {
  return (
    typeof icon === 'string' &&
    icon.length <= MAX_ICON_DATA_URL &&
    /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(icon)
  )
}

/** 手动图标是否生效：本地图片、文字或颜色任一存在就走手动分支 */
export function hasManualIcon(engine: SearchEngine): boolean {
  return isLocalIcon(engine.icon) || !!engine.iconText?.trim() || isHexColor(engine.iconColor)
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

function normalizeIconText(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 2) : ''
}

function normalizeIconFontSize(value: unknown): number {
  const size = Math.round(Number(value))
  return Number.isFinite(size) && size > 0
    ? Math.min(ICON_FONT_MAX, Math.max(ICON_FONT_MIN, size))
    : DEFAULT_ICON_FONT
}

/** 去掉 %s 后比较，用于识别同一个搜索地址的不同写法 */
function engineKey(engine: SearchEngine): string {
  return engine.url.toLowerCase().replace(/%s/g, '__q__')
}

function stableColor(text: string): string {
  let hash = 0
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0
  return CUSTOM_COLORS[Math.abs(hash) % CUSTOM_COLORS.length]
}

/**
 * 校验并构造一个自定义引擎。名称或地址非法、与现有引擎重复时返回 null。
 * 地址必须是 http(s)，且用 %s 标记关键词插入位置（如 https://example.com/q?q=%s）。
 */
export function normalizeCustomEngine(
  input: CustomEngineInput,
  existing: SearchEngine[] = [],
): SearchEngine | null {
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 16) : ''
  const url = typeof input.url === 'string' ? input.url.trim() : ''
  if (!name || !url || !url.includes('%s')) return null

  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  } catch {
    return null
  }

  const key = url.toLowerCase().replace(/%s/g, '__q__')
  if (existing.some(engine =>
    engine.name.toLowerCase() === name.toLowerCase() || engineKey(engine) === key,
  )) return null

  // 本地图标独占图标位：选了图片就不再叠文字/纯色底
  const icon = isLocalIcon(input.icon) ? input.icon : undefined
  const iconText = normalizeIconText(input.iconText)
  const iconColor = isHexColor(input.iconColor) ? input.iconColor : undefined
  return {
    id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    url,
    color: stableColor(url),
    glyph: Array.from(name)[0]?.toUpperCase() ?? '?',
    custom: true,
    icon,
    iconText: icon ? undefined : (iconText || undefined),
    iconFontSize: normalizeIconFontSize(input.iconFontSize),
    iconColor: icon ? undefined : iconColor,
  }
}

/** 读存档时逐个过校验；保留已存的 id / color / glyph，避免图标颜色跳变 */
export function normalizeCustomEngines(input: unknown): SearchEngine[] {
  if (!Array.isArray(input)) return []
  const result: SearchEngine[] = []
  for (const item of input.slice(0, MAX_CUSTOM_ENGINES)) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const normalized = normalizeCustomEngine({ name: raw.name, url: raw.url }, result)
    if (!normalized) continue
    const id = typeof raw.id === 'string' && raw.id.startsWith('custom-') ? raw.id : normalized.id
    if (result.some(engine => engine.id === id)) continue
    const icon = isLocalIcon(raw.icon) ? raw.icon : undefined
    result.push({
      ...normalized,
      id,
      color: typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : normalized.color,
      glyph: typeof raw.glyph === 'string' && raw.glyph.length > 0 && raw.glyph.length <= 2
        ? raw.glyph
        : normalized.glyph,
      icon,
      iconText: icon ? undefined : (normalizeIconText(raw.iconText) || undefined),
      iconFontSize: normalizeIconFontSize(raw.iconFontSize),
      iconColor: icon ? undefined : (isHexColor(raw.iconColor) ? raw.iconColor : undefined),
    })
  }
  return result
}

/** 搜索框外观改版版本号：旧存档的默认值按版本一次性升级 */
export const SEARCH_STYLE_REVISION = 2

/**
 * 旧版搜索框默认值 → 新版默认值（胶囊 100%、纯白、显示按钮、显示引擎条）。
 * 只改仍精确等于旧默认值的字段，避免覆盖用户手动调过的值；迁移幂等，靠 revision 只跑一次。
 * 返回需要写入的新 revision；已是最新或无需改动时返回 null。
 */
export function migrateSearchDefaults(
  search: { radius: number; opacity: number; hideSubmit: boolean; hideCategories: boolean },
  revision: number | undefined,
): number | null {
  if ((revision ?? 0) >= SEARCH_STYLE_REVISION) return null
  if (search.radius === 50) search.radius = 100
  if (search.opacity === 0.64) search.opacity = 1
  if (search.hideSubmit) search.hideSubmit = false
  if (search.hideCategories) search.hideCategories = false
  return SEARCH_STYLE_REVISION
}

/** 从无协议输入里取出主机部分（去掉 userinfo / 端口 / 路径 / 查询 / 片段） */
function bareHost(text: string): string {
  const authority = text.replace(/^\/\//, '').split(/[/?#]/)[0]
  return authority.replace(/^.*@/, '').replace(/:\d{1,5}$/, '')
}

/**
 * 判断无协议输入的主机是否像真实站点。
 * - localhost / 4 段 IPv4 可以；
 * - 纯数字点分且不是 4 段（3.14、1.2.3）是小数 / 版本号，当关键词；
 * - TLD 必须含字母且至少 2 位（排除 v1.2.3、foo.1 这类）。
 */
export function looksLikeHost(host: string): boolean {
  if (!host) return false
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (!host.includes('.')) return false
  const labels = host.split('.').filter(Boolean)
  if (!labels.length) return false
  if (labels.every(label => /^\d+$/.test(label))) {
    return labels.length === 4 && labels.every(label => label.length <= 3 && Number(label) <= 255)
  }
  const tld = labels[labels.length - 1]
  return tld.length >= 2 && /[a-z]/i.test(tld)
}

/**
 * 解析搜索框输入：完整 URL / 域名（可带端口、路径、查询、片段）直接跳转，其余交给搜索引擎。
 * 原样保留查询与片段，不能把它们编码进搜索词泄漏给搜索引擎。
 */
export function buildTarget(
  query: string,
  engineId: string,
  customEngines: SearchEngine[] = [],
  addedEngines: string[] = DEFAULT_ADDED_ENGINES,
): string {
  const text = query.trim()
  if (!text) return ''
  if (/^(https?:|file:|chrome:|extension:|about:)/i.test(text)) return text
  if (!/\s/.test(text)) {
    const host = bareHost(text)
    if (looksLikeHost(host)) {
      const candidate = text.startsWith('//') ? `https:${text}` : `https://${text}`
      try {
        const parsed = new URL(candidate)
        if (parsed.hostname) return candidate
      } catch {
        /* 解析失败按关键词处理 */
      }
    }
  }
  const engine = allEngines(customEngines, addedEngines).find(item => item.id === engineId)
    ?? SEARCH_ENGINES.find(item => item.id === DEFAULT_ENGINE_ID)
    ?? SEARCH_ENGINES[0]
  const encoded = encodeURIComponent(text)
  return engine.url.includes('%s') ? engine.url.replace(/%s/g, encoded) : engine.url + encoded
}
