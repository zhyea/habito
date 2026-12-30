import type { Habit, HabitReminder, HabitoState, Records, Settings } from '../types'
import { toPlain } from './storage'

/**
 * 状态修改一律表达为「操作」（op），由唯一的写入者（lib/writer.ts）在锁内
 * 读最新存档 → 应用 op → 写回。op 带唯一 id 并在同一次写入里记录 appliedOps，
 * 因此跨标签页、后台与页面并发、写入中断重试都不会互相覆盖或重复记账。
 */

export const MAX_APPLIED_OPS = 200
export const MAX_HABITS = 8
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

export type DeepPartial<T> = T extends (infer U)[]
  ? U[]
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T

export type HabitPatch = Partial<Pick<Habit, 'name' | 'color' | 'goal' | 'createdAt' | 'reminder'>>
export type SettingsPatch = DeepPartial<Settings>

export type Op =
  | { id: string; kind: 'bump'; habitId: string; dateKey: string; delta: number }
  | { id: string; kind: 'setCount'; habitId: string; dateKey: string; value: number }
  | { id: string; kind: 'recordsClear' }
  | { id: string; kind: 'habitAdd'; habit: Habit }
  | { id: string; kind: 'habitRemove'; habitId: string }
  | { id: string; kind: 'habitPatch'; habitId: string; patch: HabitPatch }
  | { id: string; kind: 'settingsPatch'; patch: SettingsPatch }
  | { id: string; kind: 'settingsSet'; settings: Settings }
  | { id: string; kind: 'stateImport'; habits: Habit[]; records: Records; settings?: Settings }

function isPlain(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function clampCount(value: unknown): number {
  return Math.max(0, Math.min(99, Math.round(Number(value) || 0)))
}

function clampGoal(value: unknown): number {
  return Math.min(20, Math.max(1, Math.round(Number(value) || 1)))
}

function normalizeReminder(input: Partial<HabitReminder>): HabitReminder {
  const times = Array.isArray(input.times)
    ? Array.from(new Set(input.times.filter((item): item is string => typeof item === 'string'))).sort()
    : []
  return {
    enabled: input.enabled === true,
    leadMinutes: Math.max(0, Math.min(120, Math.round(Number(input.leadMinutes) || 0))),
    times,
  }
}

function writeCell(state: HabitoState, dateKey: string, habitId: string, value: number): boolean {
  if (!DATE_KEY_RE.test(dateKey)) return false
  const current = state.records[dateKey]?.[habitId] ?? 0
  if (value === current) return false
  if (value === 0) {
    const record = state.records[dateKey]
    if (!record) return false
    delete record[habitId]
    if (!Object.keys(record).length) delete state.records[dateKey]
    return true
  }
  const record = state.records[dateKey] ?? {}
  record[habitId] = value
  state.records[dateKey] = record
  return true
}

/** 就地递归合并：对象逐层合并（保持子对象引用），数组整体替换 */
function mergeInto(target: Record<string, unknown>, patch: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(patch)) {
    const current = target[key]
    if (isPlain(value) && isPlain(current)) {
      mergeInto(current, value)
    } else {
      target[key] = toPlain(value)
    }
  }
}

/**
 * 把 op 应用到 state 上（就地修改）。返回是否产生了实际变化。
 * 对已删除习惯的增量直接忽略，不写幽灵记录。
 */
export function applyOp(state: HabitoState, op: Op): boolean {
  switch (op.kind) {
    case 'bump': {
      if (!state.habits.some(habit => habit.id === op.habitId)) return false
      const delta = Math.round(Number(op.delta) || 0)
      if (!delta) return false
      const current = state.records[op.dateKey]?.[op.habitId] ?? 0
      return writeCell(state, op.dateKey, op.habitId, clampCount(current + delta))
    }
    case 'setCount': {
      if (!state.habits.some(habit => habit.id === op.habitId)) return false
      return writeCell(state, op.dateKey, op.habitId, clampCount(op.value))
    }
    case 'recordsClear': {
      if (!Object.keys(state.records).length) return false
      state.records = {}
      return true
    }
    case 'habitAdd': {
      if (state.habits.some(habit => habit.id === op.habit.id)) return false
      if (state.habits.length >= MAX_HABITS) return false
      state.habits.push(toPlain(op.habit))
      return true
    }
    case 'habitRemove': {
      const before = state.habits.length
      state.habits = state.habits.filter(habit => habit.id !== op.habitId)
      let changed = state.habits.length !== before
      for (const key of Object.keys(state.records)) {
        const record = state.records[key]
        if (!record || !(op.habitId in record)) continue
        delete record[op.habitId]
        changed = true
        if (!Object.keys(record).length) delete state.records[key]
      }
      if (state.settings.activeHabitId === op.habitId) {
        state.settings.activeHabitId = null
        changed = true
      }
      return changed
    }
    case 'habitPatch': {
      const habit = state.habits.find(item => item.id === op.habitId)
      if (!habit) return false
      const before = JSON.stringify(habit)
      const patch = op.patch ?? {}
      if (typeof patch.name === 'string' && patch.name.trim()) habit.name = patch.name.trim().slice(0, 24)
      if (typeof patch.color === 'string') habit.color = patch.color
      if (patch.goal !== undefined) habit.goal = clampGoal(patch.goal)
      if (typeof patch.createdAt === 'string') habit.createdAt = patch.createdAt
      if (patch.reminder) habit.reminder = normalizeReminder(patch.reminder)
      return JSON.stringify(habit) !== before
    }
    case 'settingsPatch': {
      const before = JSON.stringify(state.settings)
      mergeInto(state.settings as unknown as Record<string, unknown>, (op.patch ?? {}) as Record<string, unknown>)
      return JSON.stringify(state.settings) !== before
    }
    case 'settingsSet': {
      const before = JSON.stringify(state.settings)
      mergeInto(state.settings as unknown as Record<string, unknown>, toPlain(op.settings) as unknown as Record<string, unknown>)
      return JSON.stringify(state.settings) !== before
    }
    case 'stateImport': {
      const before = JSON.stringify({
        habits: state.habits,
        records: state.records,
        settings: op.settings ? state.settings : null,
        activeHabitId: state.settings.activeHabitId,
        demo: state.settings.demo,
      })
      state.habits = toPlain(op.habits)
      state.records = toPlain(op.records)
      if (op.settings) {
        // 备份里的设置是完整一份（store 已与默认值合并）：整体替换顶层字段
        const incoming = toPlain(op.settings)
        Object.keys(state.settings).forEach(key => {
          if (!(key in incoming)) delete (state.settings as unknown as Record<string, unknown>)[key]
        })
        Object.assign(state.settings, incoming)
      }
      state.settings.activeHabitId = null
      state.settings.demo = false
      return before !== JSON.stringify({
        habits: state.habits,
        records: state.records,
        settings: op.settings ? state.settings : null,
        activeHabitId: state.settings.activeHabitId,
        demo: state.settings.demo,
      })
    }
    default:
      return false
  }
}

/** 计算 next 相对 base 的最小嵌套补丁；没有变化返回 undefined */
export function diffPatch(base: unknown, next: unknown): unknown {
  if (Object.is(base, next)) return undefined
  if (Array.isArray(base) || Array.isArray(next)) {
    return JSON.stringify(base) === JSON.stringify(next) ? undefined : toPlain(next)
  }
  if (isPlain(base) && isPlain(next)) {
    const patch: Record<string, unknown> = {}
    const keys = new Set([...Object.keys(base), ...Object.keys(next)])
    let any = false
    for (const key of keys) {
      const child = diffPatch(base[key], next[key])
      if (child !== undefined) {
        patch[key] = child
        any = true
      }
    }
    return any ? patch : undefined
  }
  return toPlain(next)
}

/** 习惯列表按 id 对比：新增 / 删除 / 字段级修改分别生成 op */
export function diffHabitOps(baseHabits: Habit[], nextHabits: Habit[], makeId: () => string): Op[] {
  const ops: Op[] = []
  const baseMap = new Map(baseHabits.map(habit => [habit.id, habit]))
  const nextMap = new Map(nextHabits.map(habit => [habit.id, habit]))

  for (const base of baseHabits) {
    if (!nextMap.has(base.id)) ops.push({ id: makeId(), kind: 'habitRemove', habitId: base.id })
  }
  for (const next of nextHabits) {
    const base = baseMap.get(next.id)
    if (!base) {
      ops.push({ id: makeId(), kind: 'habitAdd', habit: toPlain(next) })
      continue
    }
    const patch: HabitPatch = {}
    if (base.name !== next.name) patch.name = next.name
    if (base.color !== next.color) patch.color = next.color
    if (base.goal !== next.goal) patch.goal = next.goal
    if (base.createdAt !== next.createdAt) patch.createdAt = next.createdAt
    if (JSON.stringify(base.reminder) !== JSON.stringify(next.reminder)) {
      patch.reminder = toPlain(next.reminder)
    }
    if (Object.keys(patch).length) ops.push({ id: makeId(), kind: 'habitPatch', habitId: next.id, patch })
  }
  return ops
}
