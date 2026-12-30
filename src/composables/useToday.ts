import { ref } from 'vue'
import { toKey } from '../lib/date'

/**
 * 共享的本地日期（YYYY-MM-DD）。
 *
 * 以前 HabitChips 在 setup 时取一次日期常量，页面过夜后「今日 +1」会记到昨天；
 * 热力图 / 月历各自维护定时器也不更新已挂载的子组件。这里只保留一份响应式日期：
 * 午夜定时、页面重新可见、窗口重新获得焦点时刷新。
 */
export const todayKey = ref(toKey(new Date()))

let midnightTimer: ReturnType<typeof setTimeout> | null = null
let started = false

function msUntilNextMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 250)
  return Math.max(250, next.getTime() - now.getTime())
}

function scheduleMidnight(): void {
  if (typeof setTimeout !== 'function') return
  if (midnightTimer !== null && typeof clearTimeout === 'function') clearTimeout(midnightTimer)
  midnightTimer = setTimeout(() => {
    refreshToday()
    scheduleMidnight()
  }, msUntilNextMidnight(new Date()))
}

/** 重新读取当前本地日期；跨日时更新共享 ref */
export function refreshToday(now: Date = new Date()): void {
  const next = toKey(now)
  if (todayKey.value !== next) todayKey.value = next
}

/** 在应用入口调用一次；重复调用无副作用 */
export function startTodayClock(): void {
  if (started) return
  started = true
  refreshToday()
  scheduleMidnight()
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refreshToday()
    })
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('focus', () => refreshToday())
  }
}
