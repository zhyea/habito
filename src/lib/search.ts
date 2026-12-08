export interface SearchEngine {
  id: string
  name: string
  url: string
}

export const SEARCH_ENGINES: SearchEngine[] = [
  { id: 'bing', name: '必应', url: 'https://www.bing.com/search?q=' },
  { id: 'baidu', name: '百度', url: 'https://www.baidu.com/s?wd=' },
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=' },
  { id: 'ddg', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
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
