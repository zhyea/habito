import type { Habit, Records } from '../types'
import { addDays, buildWeeks, fromKey, toKey } from './date'

/**
 * 分享卡片要用的统计口径。
 * 全部是纯函数：不碰 DOM、不碰 chrome API，verify 脚本可直接断言。
 */
export interface ShareStats {
  /** 区间内的总迭代次数（只统计给定习惯） */
  total: number
  /** 有记录的天数 */
  activeDays: number
  /** 区间内最长连续有记录的天数（不是「当前连续」） */
  longestStreak: number
  /** 单日最高迭代次数 */
  bestDay: number
  /** 区间天数（含首尾） */
  days: number
}

/** 分享卡片覆盖的周数：与紧凑视图一致，一年 53 列 */
export const SHARE_WEEKS = 53

export interface ShareRange {
  startKey: string
  /** 已经截到 today，未来日期不参与统计 */
  endKey: string
  weeks: Date[][]
}

export function emptyStats(): ShareStats {
  return { total: 0, activeDays: 0, longestStreak: 0, bestDay: 0, days: 0 }
}

/**
 * 热力图网格的覆盖区间。
 * 网格最后一列必然包含本周，其中可能有未来日期——统计要截到今天，
 * 否则「活跃天数」的分母和最长连续都会被未来的空格子干扰。
 */
export function shareRange(today: Date, weekStart: 0 | 1, weekCount = SHARE_WEEKS): ShareRange {
  const weeks = buildWeeks(today, weekCount, weekStart)
  const first = weeks[0]?.[0] ?? today
  const last = weeks[weeks.length - 1]?.[6] ?? today
  const todayKey = toKey(today)
  const startKey = toKey(first)
  const lastKey = toKey(last)
  return {
    weeks,
    startKey,
    endKey: lastKey > todayKey ? todayKey : lastKey,
  }
}

export interface StatsRange {
  startKey: string
  endKey: string
}

/** 整页日历（近 monthCount 个自然月）的统计区间：最早月份的 1 号起，截至今天 */
export function monthRange(today: Date, monthCount = 12): StatsRange {
  const first = new Date(today.getFullYear(), today.getMonth() - (monthCount - 1), 1)
  return { startKey: toKey(first), endKey: toKey(today) }
}

/**
 * 合计与分享共用的当前视图区间：
 * - 紧凑热力图（fullCalendar=false）：近 53 周网格，截至今天
 * - 整页日历（fullCalendar=true）：近 12 个自然月，截至今天
 * 两个区间都不会越过今天，未来日期的记录不参与任何合计。
 */
export function statsRange(
  today: Date,
  weekStart: 0 | 1,
  fullCalendar: boolean,
  monthCount = 12,
): StatsRange {
  if (fullCalendar) return monthRange(today, monthCount)
  const range = shareRange(today, weekStart)
  return { startKey: range.startKey, endKey: range.endKey }
}

/**
 * 统计区间内的表现。habits 是「参与统计」的习惯集合，
 * 调用方传入筛选后的结果即可实现「只看某个习惯」。
 */
export function computeStats(
  habits: Habit[],
  records: Records,
  startKey: string,
  endKey: string,
): ShareStats {
  const stats = emptyStats()
  const start = fromKey(startKey)
  const end = fromKey(endKey)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return stats

  let streak = 0
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
    const record = records[toKey(cursor)]
    const sum = record ? habits.reduce((acc, habit) => acc + (record[habit.id] ?? 0), 0) : 0

    stats.days++
    stats.total += sum
    if (sum > stats.bestDay) stats.bestDay = sum

    if (sum > 0) {
      stats.activeDays++
      streak++
      if (streak > stats.longestStreak) stats.longestStreak = streak
    } else {
      streak = 0
    }
  }
  return stats
}

/** 下载文件名：habito-2026-12-10.png */
export function shareFileName(dateKey: string): string {
  return `habito-${dateKey}.png`
}
