export interface SearchEngine {
  id: string
  name: string
  /** 搜索地址：内置引擎以参数开头，自定义引擎用 %s 标记关键词位置 */
  url: string
  /** 品牌色：图标加载失败时才用，只用于引擎图标底色，不参与主题变量 */
  color: string
  /** 图标内的单字标记，favicon 抓不到时兜底 */
  glyph: string
  /** 显式图标地址；缺省时按 url 的 origin 自动拼 /favicon.ico */
  icon?: string
  /** 用户自定义引擎标记 */
  custom?: boolean
  /** 手动图标文字（1~2 字）；设置后优先于自动获取的 favicon */
  iconText?: string
  /** 手动图标字号，编辑值 12~48，默认 30 */
  iconFontSize?: number
  /** 手动图标背景色 #rrggbb */
  iconColor?: string
}

export interface CustomEngineInput {
  name?: unknown
  url?: unknown
  iconText?: unknown
  iconFontSize?: unknown
  iconColor?: unknown
}

export const ICON_FONT_MIN = 12
export const ICON_FONT_MAX = 48
export const DEFAULT_ICON_FONT = 30

export const SEARCH_ENGINES: SearchEngine[] = [
  { id: 'bing', name: '必应', url: 'https://www.bing.com/search?q=', color: '#0f7fa8', glyph: 'B' },
  { id: 'baidu', name: '百度', url: 'https://www.baidu.com/s?wd=', color: '#2b35dd', glyph: '百' },
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=', color: '#4285f4', glyph: 'G' },
  { id: 'ddg', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=', color: '#de5833', glyph: 'D' },
]

export const MAX_CUSTOM_ENGINES = 12

/** 自定义引擎兜底色，按地址稳定取色，避免每次刷新颜色都变 */
const CUSTOM_COLORS = ['#4f7cff', '#12b886', '#8b5cf6', '#f59e0b', '#ec4899', '#0ea5e9', '#ef4444']

/** 内置 + 自定义，所有需要展示/选择引擎的地方共用这一份顺序 */
export function allEngines(customEngines: SearchEngine[] = []): SearchEngine[] {
  return [...SEARCH_ENGINES, ...customEngines]
}

/**
 * 自动取图标：优先显式 icon，否则取引擎域名下的 /favicon.ico。
 * 不依赖第三方图标服务；抓不到由 EngineIcon 回退到品牌色 + glyph。
 */
export function faviconFor(engine: SearchEngine): string {
  if (engine.icon) return engine.icon
  try {
    const url = new URL(engine.url)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return `${url.origin}/favicon.ico`
  } catch {
    return ''
  }
}

/** 手动图标是否生效：设了文字或颜色就算手动，没设则走自动 favicon */
export function hasManualIcon(engine: SearchEngine): boolean {
  return !!engine.iconText?.trim() || isHexColor(engine.iconColor)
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

  const iconText = normalizeIconText(input.iconText)
  return {
    id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    url,
    color: stableColor(url),
    glyph: Array.from(name)[0]?.toUpperCase() ?? '?',
    custom: true,
    iconText: iconText || undefined,
    iconFontSize: normalizeIconFontSize(input.iconFontSize),
    iconColor: isHexColor(input.iconColor) ? input.iconColor : undefined,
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
    result.push({
      ...normalized,
      id,
      color: typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : normalized.color,
      glyph: typeof raw.glyph === 'string' && raw.glyph.length > 0 && raw.glyph.length <= 2
        ? raw.glyph
        : normalized.glyph,
      iconText: normalizeIconText(raw.iconText) || undefined,
      iconFontSize: normalizeIconFontSize(raw.iconFontSize),
      iconColor: isHexColor(raw.iconColor) ? raw.iconColor : undefined,
    })
  }
  return result
}

/**
 * 解析搜索框输入：完整 URL / 域名直接跳转，其余交给选择的搜索引擎。
 * 自定义引擎的 %s 会被关键词替换；内置引擎继续用参数拼接。
 */
export function buildTarget(query: string, engineId: string, customEngines: SearchEngine[] = []): string {
  const text = query.trim()
  if (!text) return ''
  if (/^(https?:|file:|chrome:|extension:|about:)/i.test(text)) return text
  if (!/\s/.test(text) && /^[\w-]+(\.[\w-]+)+(\/[^\s]*)?$/.test(text)) return `https://${text}`
  const engine = allEngines(customEngines).find(item => item.id === engineId) ?? SEARCH_ENGINES[0]
  const encoded = encodeURIComponent(text)
  return engine.url.includes('%s') ? engine.url.replace(/%s/g, encoded) : engine.url + encoded
}
