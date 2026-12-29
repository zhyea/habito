import { computed } from 'vue'
import type { Locale } from '../types'
import { state } from '../store/habito'
import { fromKey } from '../lib/date'
import { MESSAGES, SUPPORTED_LOCALES, translate, type MessageKey } from './messages'
import { detectLocale } from './detect'

export const browserLocale = detectLocale()

/** 实际生效的语言：设置里选 auto 时跟随浏览器 */
export const locale = computed<Locale>(() => {
  const pref = state.settings.locale
  if (pref === 'auto') return browserLocale
  return SUPPORTED_LOCALES.includes(pref) ? pref : browserLocale
})

export const isRtl = computed(() => locale.value === 'ar')

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  return translate(locale.value, key, params)
}

/** 引擎显示名：内置引擎跟随界面语言，自定义引擎用自己存的名字 */
export function engineLabel(engine: { id: string; name: string; custom?: boolean }): string {
  if (engine.custom) return engine.name
  return t(`search.engine.${engine.id}` as MessageKey)
}

/** 内置引擎简介（添加面板的默认列表用） */
export function engineDescription(engine: { id: string }): string {
  return t(`search.engine.desc.${engine.id}` as MessageKey)
}

export { MESSAGES, translate }

/* ---------------- 数字 ---------------- */

const NUMBER_FORMATS: Record<Locale, Intl.NumberFormat> = {
  'zh-CN': new Intl.NumberFormat('zh-CN', { useGrouping: false }),
  en: new Intl.NumberFormat('en'),
  es: new Intl.NumberFormat('es'),
  'pt-BR': new Intl.NumberFormat('pt-BR'),
  de: new Intl.NumberFormat('de'),
  fr: new Intl.NumberFormat('fr'),
  ja: new Intl.NumberFormat('ja'),
  ru: new Intl.NumberFormat('ru'),
  ar: new Intl.NumberFormat('ar', { useGrouping: false }),
  ko: new Intl.NumberFormat('ko'),
}

export function formatNumber(value: number): string {
  return NUMBER_FORMATS[locale.value].format(value)
}

/* ---------------- 日期（交给 Intl，10 种语言都不用手写月份/星期表）---------------- */

const DATE_CACHE = new Map<string, Intl.DateTimeFormat>()

function dateFormat(options: Intl.DateTimeFormatOptions, cacheKey: string): Intl.DateTimeFormat {
  const key = `${locale.value}|${cacheKey}`
  const cached = DATE_CACHE.get(key)
  if (cached) return cached
  const created = new Intl.DateTimeFormat(locale.value, options)
  DATE_CACHE.set(key, created)
  return created
}

const WEEKDAY_CACHE = new Map<string, string[]>()

function weekdayNames(style: 'narrow' | 'short'): string[] {
  const key = `${locale.value}|${style}`
  const cached = WEEKDAY_CACHE.get(key)
  if (cached) return cached
  // 2024-01-07 是周日，用它做基准取一周的显示名
  const format = dateFormat({ weekday: style }, `weekday-${style}`)
  const names = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(2024, 0, 7 + index)
    return format.format(day)
  })
  WEEKDAY_CACHE.set(key, names)
  return names
}

export function weekdayTiny(weekday: number): string {
  return weekdayNames('narrow')[((weekday % 7) + 7) % 7]
}

export function weekdayShort(weekday: number): string {
  return weekdayNames('short')[((weekday % 7) + 7) % 7]
}

/** 热力图月份轴：1月 / Jan / 1月 / янв. */
export function formatMonthShort(month: number): string {
  return dateFormat({ month: 'short' }, 'month-short').format(new Date(2024, month - 1, 15))
}

/** 月历标题：2026年1月 / January 2026 */
export function formatMonthTitle(year: number, month: number): string {
  return dateFormat({ year: 'numeric', month: 'long' }, 'month-long').format(
    new Date(year, month - 1, 15),
  )
}

/** 时钟下方日期：12月8日 / Dec 8 / 12월 8일 */
export function formatShortDate(date: Date): string {
  return dateFormat({ month: 'short', day: 'numeric' }, 'short-date').format(date)
}

/** 完整日期标签：12月8日 周二 / 12月8日(火) / Tue, Dec 8 */
export function formatDayWithWeekday(date: Date): string {
  if (locale.value === 'zh-CN') return `${formatShortDate(date)} ${weekdayShort(date.getDay())}`
  if (locale.value === 'ja') return `${formatShortDate(date)}(${weekdayShort(date.getDay())})`
  return dateFormat({ weekday: 'short', month: 'short', day: 'numeric' }, 'full-date').format(date)
}

export function formatDateLabel(key: string): string {
  return formatDayWithWeekday(fromKey(key))
}
