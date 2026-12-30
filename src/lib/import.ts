import type { Habit, HabitReminder, Records, Settings } from '../types'
import { fromKey, toKey } from './date'
import { defaultHabitReminder, normalizeTime } from './reminder'

/**
 * 备份导入的运行时校验。
 *
 * 以前只检查顶层数组/对象，`habits: [null]`、`records: []`、次数为 `"2"` 都能写进
 * 主存档，重开后初始化失败或打卡静默丢失。这里先在临时对象上完成校验与迁移，
 * 任何一项不合法就整份拒绝，绝不留下「一半导入」的状态。
 */

export const MAX_IMPORT_HABITS = 8

export type ImportErrorCode = 'bad-format' | 'too-many-habits' | 'bad-habit' | 'bad-record' | 'bad-date'

export interface ImportData {
  habits: Habit[]
  records: Records
  /** 有记录的天数 */
  days: number
  /** 有效记录条数 */
  done: number
  /** 引用了不存在的习惯、被丢弃的记录条数 */
  dropped: number
  /** 备份包含设置时的设置快照（缺省 = 只导入习惯与记录） */
  settings?: Settings
}

export type ImportResult = { ok: true; data: ImportData } | { ok: false; code: ImportErrorCode }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function isValidDateKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false
  const date = fromKey(key)
  return !Number.isNaN(date.getTime()) && toKey(date) === key
}

function validateHabit(raw: unknown): Habit | null {
  if (!isPlainObject(raw)) return null
  const id = raw.id
  if (typeof id !== 'string' || !id.trim() || id.length > 64) return null
  const name = raw.name
  if (typeof name !== 'string' || !name.trim()) return null
  const color = raw.color
  if (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color)) return null
  const goal = raw.goal
  if (typeof goal !== 'number' || !Number.isFinite(goal)) return null
  const createdAtRaw = raw.createdAt
  const createdAt = typeof createdAtRaw === 'string' && isValidDateKey(createdAtRaw)
    ? createdAtRaw
    : toKey(new Date())

  let reminder: HabitReminder
  const reminderRaw = raw.reminder
  if (reminderRaw === undefined || reminderRaw === null) {
    reminder = defaultHabitReminder()
  } else if (isPlainObject(reminderRaw)) {
    const timesRaw = reminderRaw.times
    if (timesRaw !== undefined && !Array.isArray(timesRaw)) return null
    const times: string[] = []
    for (const item of (timesRaw as unknown[] | undefined) ?? []) {
      const normalized = typeof item === 'string' ? normalizeTime(item) : null
      if (!normalized) return null
      times.push(normalized)
    }
    const leadRaw = reminderRaw.leadMinutes
    const lead = leadRaw === undefined ? 5 : Number(leadRaw)
    if (!Number.isFinite(lead)) return null
    reminder = {
      enabled: reminderRaw.enabled === true,
      leadMinutes: Math.max(0, Math.min(120, Math.round(lead))),
      times: Array.from(new Set(times)).sort(),
    }
  } else {
    return null
  }

  return {
    id,
    name: name.trim().slice(0, 24),
    color: color.toLowerCase(),
    goal: Math.min(20, Math.max(1, Math.round(goal))),
    createdAt,
    reminder,
  }
}

/** 备份里的设置只做结构校验，具体字段由 store 与默认值合并归一（沿用现有存档归一逻辑） */
function validateSettings(raw: unknown): Settings | null | undefined {
  if (raw === undefined) return undefined
  if (!isPlainObject(raw)) return null
  if (raw.background !== undefined && !isPlainObject(raw.background)) return null
  if (raw.reminder !== undefined && !isPlainObject(raw.reminder)) return null
  if (raw.search !== undefined && !isPlainObject(raw.search)) return null
  if (raw.addedEngines !== undefined && !Array.isArray(raw.addedEngines)) return null
  if (raw.customEngines !== undefined && !Array.isArray(raw.customEngines)) return null
  return raw as unknown as Settings
}

export function validateBackup(value: unknown): ImportResult {
  if (!isPlainObject(value)) return { ok: false, code: 'bad-format' }

  // 版本号可以缺省（旧备份），有则必须是数字
  if (value.version !== undefined && !(typeof value.version === 'number' && Number.isFinite(value.version))) {
    return { ok: false, code: 'bad-format' }
  }

  if (!Array.isArray(value.habits)) return { ok: false, code: 'bad-format' }
  if (value.habits.length > MAX_IMPORT_HABITS) return { ok: false, code: 'too-many-habits' }
  if (!isPlainObject(value.records)) return { ok: false, code: 'bad-format' }

  const settings = validateSettings(value.settings)
  if (settings === null) return { ok: false, code: 'bad-format' }

  const habits: Habit[] = []
  const ids = new Set<string>()
  for (const raw of value.habits) {
    const habit = validateHabit(raw)
    if (!habit) return { ok: false, code: 'bad-habit' }
    if (ids.has(habit.id)) return { ok: false, code: 'bad-habit' }
    ids.add(habit.id)
    habits.push(habit)
  }

  const records: Records = {}
  let done = 0
  let dropped = 0
  for (const [dateKey, rawDay] of Object.entries(value.records)) {
    if (!isValidDateKey(dateKey)) return { ok: false, code: 'bad-date' }
    if (!isPlainObject(rawDay)) return { ok: false, code: 'bad-record' }
    const day: Record<string, number> = {}
    for (const [habitId, rawCount] of Object.entries(rawDay)) {
      if (typeof rawCount !== 'number' || !Number.isInteger(rawCount) || rawCount < 0 || rawCount > 99) {
        return { ok: false, code: 'bad-record' }
      }
      // 已删除习惯留下的孤儿记录直接丢弃，不阻断整份导入
      if (!ids.has(habitId)) {
        dropped++
        continue
      }
      if (rawCount > 0) {
        day[habitId] = rawCount
        done++
      }
    }
    if (Object.keys(day).length) records[dateKey] = day
  }

  return {
    ok: true,
    data: {
      habits,
      records,
      days: Object.keys(records).length,
      done,
      dropped,
      ...(settings ? { settings } : {}),
    },
  }
}

export function parseBackup(text: string): ImportResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, code: 'bad-format' }
  }
  return validateBackup(parsed)
}
