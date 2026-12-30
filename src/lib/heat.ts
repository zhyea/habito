import type { Habit, Records } from '../types'
import { levelColor, levelOf, weightedHex } from './color'

/**
 * 某一天的热力底色：先按各习惯「当天次数 / 每日目标」取深浅档位，
 * 再以次数为权重把多个习惯的颜色混合。无记录返回 null。
 */
export function dayColor(
  dateKey: string,
  habits: Habit[],
  records: Records,
  surfaceBase: string,
): string | null {
  const record = records[dateKey]
  if (!record) return null

  const parts: Array<{ hex: string; weight: number }> = []
  habits.forEach(habit => {
    const count = record[habit.id] ?? 0
    if (count <= 0) return
    parts.push({ hex: levelColor(habit.color, levelOf(count, habit.goal), surfaceBase), weight: count })
  })

  return parts.length ? weightedHex(parts) : null
}

/** 某天的总次数（按给定习惯集合统计） */
export function sumOn(dateKey: string, habits: Habit[], records: Records): number {
  const record = records[dateKey]
  if (!record) return 0
  return habits.reduce((sum, habit) => sum + (record[habit.id] ?? 0), 0)
}

/** 区间 [startKey, endKey]（含首尾）内按给定习惯集合统计的总次数；倒置或非法区间返回 0 */
export function sumBetween(
  habits: Habit[],
  records: Records,
  startKey: string,
  endKey: string,
): number {
  if (!startKey || !endKey || startKey > endKey) return 0
  let sum = 0
  Object.keys(records).forEach(key => {
    if (key < startKey || key > endKey) return
    const record = records[key]
    if (!record) return
    habits.forEach(habit => {
      sum += record[habit.id] ?? 0
    })
  })
  return sum
}
