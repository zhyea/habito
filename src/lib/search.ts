export interface SearchEngine {
  id: string
  name: string
  url: string
  /** 品牌色：只用于引擎图标底色，不参与主题变量 */
  color: string
  /** 图标内的单字标记，避免引入外部 logo 资源 */
  glyph: string
}

export const SEARCH_ENGINES: SearchEngine[] = [
  { id: 'bing', name: '必应', url: 'https://www.bing.com/search?q=', color: '#0f7fa8', glyph: 'B' },
  { id: 'baidu', name: '百度', url: 'https://www.baidu.com/s?wd=', color: '#2b35dd', glyph: '百' },
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=', color: '#4285f4', glyph: 'G' },
  { id: 'ddg', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=', color: '#de5833', glyph: 'D' },
]

/**
 * 解析搜索框输入：完整 URL / 域名直接跳转，其余交给选择的搜索引擎。
 */
export function buildTarget(query: string, engineId: string): string {
  const text = query.trim()
  if (!text) return ''
  if (/^(https?:|file:|chrome:|extension:|about:)/i.test(text)) return text
  if (!/\s/.test(text) && /^[\w-]+(\.[\w-]+)+(\/[^\s]*)?$/.test(text)) return `https://${text}`
  const engine = SEARCH_ENGINES.find(item => item.id === engineId) ?? SEARCH_ENGINES[0]
  return engine.url + encodeURIComponent(text)
}
