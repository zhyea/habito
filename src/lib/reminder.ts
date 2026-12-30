import type { Habit, HabitReminder, ReminderSettings } from '../types'

export const DEFAULT_REMINDER: ReminderSettings = {
  enabled: false,
  windowStart: '08:00',
  windowEnd: '22:30',
}

/** 每个新习惯一份独立的提醒配置（不要共享 times 数组引用） */
export function defaultHabitReminder(): HabitReminder {
  return { enabled: false, times: [], leadMinutes: 5 }
}

/** 'HH:mm' → 当天的分钟数；非法返回 null */
export function timeToMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return hour * 60 + minute
}

export function minutesToTime(total: number): string {
  const clamped = ((Math.round(total) % 1440) + 1440) % 1440
  const hour = Math.floor(clamped / 60)
  const minute = clamped % 60
  return `${`${hour}`.padStart(2, '0')}:${`${minute}`.padStart(2, '0')}`
}

/** 把用户输入规范化成 HH:mm，非法返回 null */
export function normalizeTime(value: string): string | null {
  const total = timeToMinutes(value)
  return total === null ? null : minutesToTime(total)
}

/** 作息时段判定，支持跨夜窗口（22:00 → 06:00） */
export function inWindow(nowMinutes: number, startMinutes: number, endMinutes: number): boolean {
  if (startMinutes === endMinutes) return true
  if (startMinutes < endMinutes) return nowMinutes >= startMinutes && nowMinutes <= endMinutes
  return nowMinutes >= startMinutes || nowMinutes <= endMinutes
}

export interface ReminderPoint {
  /** 计划执行时刻 HH:mm */
  time: string
  /** 实际提醒时刻（分钟数），= time - leadMinutes */
  remindAt: number
}

/**
 * 某个习惯当天所有提醒点。
 * 提前量跨过 00:00（如 00:05 提前 10 分钟）会落到前一天，视为无效配置直接跳过，
 * 否则会在「昨天」的分段里误触发。
 */
export function reminderPoints(habit: Habit): ReminderPoint[] {
  const config = habit.reminder
  if (!config || !config.enabled) return []
  const lead = Math.max(0, Math.min(120, Math.round(Number(config.leadMinutes) || 0)))
  const points: ReminderPoint[] = []
  const seen = new Set<number>()

  for (const raw of config.times ?? []) {
    const time = normalizeTime(raw)
    if (!time) continue
    const timeMinutes = timeToMinutes(time) as number
    const remindAt = timeMinutes - lead
    if (remindAt < 0) continue
    if (seen.has(remindAt)) continue
    seen.add(remindAt)
    points.push({ time, remindAt })
  }

  return points.sort((a, b) => a.remindAt - b.remindAt)
}

/** 后台 tick 的补发容忍窗口（分钟）：错过但仍在窗口内的提醒会补发 */
export const CATCH_UP_MINUTES = 15

export interface DueReminder {
  habit: Habit
  time: string
  remindAt: number
}

/**
 * 当前这一分钟该发哪些提醒（精确到分钟，不做补发）。
 * doneOf 返回该习惯今天的有效次数（已存记录 + 通知按钮追加的增量）。
 * 「未确认时提醒」= 次数没到目标才提醒，达标即静默。
 */
export function dueReminders(
  habits: Habit[],
  nowMinutes: number,
  doneOf: (habitId: string) => number,
): DueReminder[] {
  const due: DueReminder[] = []
  for (const habit of habits) {
    if (doneOf(habit.id) >= Math.max(1, habit.goal)) continue
    const hit = reminderPoints(habit).find(point => point.remindAt === nowMinutes)
    if (hit) due.push({ habit, time: hit.time, remindAt: hit.remindAt })
  }
  return due
}

/**
 * 区间补发：上次检查在 fromMinutes，现在到 toMinutes（同一天内的分钟数）。
 * - 正常短间隔（last 存在且间隔 ≤ CATCH_UP_MINUTES）：补发 (fromMinutes, toMinutes] 内的所有提醒点；
 * - fromMinutes 缺失 / 跨日 / 时钟回拨 / 间隔超过容忍窗口：只在 [toMinutes - CATCH_UP_MINUTES, toMinutes]
 *   内取最近的一个提醒点（每个习惯最多一条），长时间休眠后不会集中轰炸。
 */
export function dueRemindersSince(
  habits: Habit[],
  fromMinutes: number | null,
  toMinutes: number,
  doneOf: (habitId: string) => number,
): DueReminder[] {
  const stale =
    fromMinutes === null ||
    fromMinutes > toMinutes ||
    toMinutes - fromMinutes > CATCH_UP_MINUTES
  const floor = stale ? toMinutes - CATCH_UP_MINUTES : (fromMinutes as number)
  const due: DueReminder[] = []
  for (const habit of habits) {
    if (doneOf(habit.id) >= Math.max(1, habit.goal)) continue
    const hits = reminderPoints(habit).filter(
      point => point.remindAt > floor && point.remindAt <= toMinutes,
    )
    if (!hits.length) continue
    if (stale) {
      const latest = hits[hits.length - 1]
      due.push({ habit, time: latest.time, remindAt: latest.remindAt })
    } else {
      hits.forEach(hit => due.push({ habit, time: hit.time, remindAt: hit.remindAt }))
    }
  }
  return due
}

/** 用于设置抽屉里提示「下次提醒 09:55」 */
export function nextReminderPoint(habit: Habit, nowMinutes: number): string | null {
  const upcoming = reminderPoints(habit).find(point => point.remindAt > nowMinutes)
  return upcoming ? minutesToTime(upcoming.remindAt) : null
}

export type ReminderPreviewStatus = 'ok' | 'out-of-window' | 'cross-day' | 'invalid-window'

export interface ReminderPreviewItem {
  /** 计划时刻 HH:mm */
  time: string
  /** 实际提醒时刻（分钟数）；跨日无效时为 null */
  remindAt: number | null
  status: ReminderPreviewStatus
}

/**
 * 设置抽屉的提醒预览，与后台使用同一套判定（reminderPoints + inWindow）：
 * - cross-day：提前量把提醒时刻推到前一天，后台会丢弃
 * - invalid-window：生效时段为空或格式非法，后台不会提醒
 * - out-of-window：实际提醒时刻不在生效时段内，后台不会提醒
 * 正常的 ok 项与后台会发出的提醒一一对应。
 */
export function previewReminders(
  habit: Habit,
  windowStart: string,
  windowEnd: string,
): ReminderPreviewItem[] {
  const config = habit.reminder
  if (!config || !config.enabled) return []
  const lead = Math.max(0, Math.min(120, Math.round(Number(config.leadMinutes) || 0)))
  const start = timeToMinutes(windowStart)
  const end = timeToMinutes(windowEnd)
  const windowValid = start !== null && end !== null
  const items: ReminderPreviewItem[] = []
  const seen = new Set<string>()

  for (const raw of config.times ?? []) {
    const time = normalizeTime(raw)
    if (!time || seen.has(time)) continue
    seen.add(time)
    const timeMinutes = timeToMinutes(time) as number
    const remindAt = timeMinutes - lead
    if (remindAt < 0) {
      items.push({ time, remindAt: null, status: 'cross-day' })
    } else if (!windowValid) {
      items.push({ time, remindAt, status: 'invalid-window' })
    } else if (!inWindow(remindAt, start as number, end as number)) {
      items.push({ time, remindAt, status: 'out-of-window' })
    } else {
      items.push({ time, remindAt, status: 'ok' })
    }
  }

  return items.sort((a, b) => (a.remindAt ?? Number.MAX_SAFE_INTEGER) - (b.remindAt ?? Number.MAX_SAFE_INTEGER))
}
