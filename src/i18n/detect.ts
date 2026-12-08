import type { Locale } from '../types'
import { SUPPORTED_LOCALES } from './messages'

/**
 * 浏览器语言 → 支持的语言。
 * 单独成文件是为了让 MV3 后台（service worker）也能复用：
 * 它不能 import 任何依赖 Vue 的模块。
 */
function browserCandidates(): string[] {
  if (typeof navigator === 'undefined') return []
  return [navigator.language ?? '', ...(navigator.languages ?? [])]
}

export function detectLocale(candidates: readonly string[] = browserCandidates()): Locale {
  for (const raw of candidates) {
    const tag = String(raw ?? '').toLowerCase().replace('_', '-')
    if (!tag) continue
    if (tag.startsWith('zh')) return 'zh-CN'
    if (tag.startsWith('pt')) return 'pt-BR'

    const exact = SUPPORTED_LOCALES.find(item => item.toLowerCase() === tag)
    if (exact) return exact

    const base = tag.split('-')[0]
    const matched = SUPPORTED_LOCALES.find(item => item.split('-')[0].toLowerCase() === base)
    if (matched) return matched
  }
  return 'en'
}

/** 把设置里的语言偏好（含 'auto'）解析成实际语言，后台生成通知时用 */
export function resolveLocale(preference: string | undefined): Locale {
  if (!preference || preference === 'auto') return detectLocale()
  return SUPPORTED_LOCALES.find(item => item === preference) ?? detectLocale()
}
