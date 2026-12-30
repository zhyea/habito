import { computed, ref } from 'vue'
import { activeHabits, state } from '../store/habito'

export interface TipAnchor {
  key: string
  left: number
  top: number
  below: boolean
}

export interface TipRow {
  id: string
  name: string
  color: string
  count: number
}

/** 热力图 / 月历共用的悬浮详情定位与内容 */
export function useHeatTip() {
  const tip = ref<TipAnchor | null>(null)

  const rows = computed<TipRow[]>(() => {
    if (!tip.value) return []
    const record = state.records[tip.value.key]
    if (!record) return []
    // 与格子颜色、日合计保持同一筛选口径：只看单个习惯时，悬浮详情也只列它
    return activeHabits.value
      .map(habit => ({
        id: habit.id,
        name: habit.name,
        color: habit.color,
        count: record[habit.id] ?? 0,
      }))
      .filter(row => row.count > 0)
      .sort((a, b) => b.count - a.count)
  })

  function show(key: string, event: Event): void {
    const target = event.currentTarget as HTMLElement | null
    if (!target) return
    const rect = target.getBoundingClientRect()
    const width = 200
    const below = rect.top < 170
    tip.value = {
      key,
      left: Math.min(Math.max(rect.left + rect.width / 2, width / 2 + 10), window.innerWidth - width / 2 - 10),
      top: below ? rect.bottom + 9 : rect.top - 9,
      below,
    }
  }

  function hide(): void {
    tip.value = null
  }

  return { tip, rows, show, hide }
}
