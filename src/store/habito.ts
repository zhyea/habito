import { computed, reactive, ref, watch } from 'vue'
import type { Habit, HabitoState, Records, SearchBoxSettings, Settings } from '../types'
import { addDays, toKey } from '../lib/date'
import { applyBumps, BUMPS_KEY, type Bumps, emptyBumps, readBumps, writeBumps } from '../lib/bumps'
import { DEFAULT_REMINDER, defaultHabitReminder, normalizeTime } from '../lib/reminder'
import {
  DEFAULT_ADDED_ENGINES,
  DEFAULT_ENGINE_ID,
  SEARCH_STYLE_REVISION,
  allEngines,
  migrateSearchDefaults,
  normalizeAddedEngines,
  normalizeCustomEngines,
} from '../lib/search'
import { loadState, reviveArray, saveState } from '../lib/storage'

export const MAX_HABITS = 8

export const DEFAULT_SETTINGS: Settings = {
  background: {
    kind: 'preset',
    presetId: 'aurora',
    imageUrl: '',
    color: '#101014',
    blur: 0,
    dim: 0.12,
  },
  surfaceOpacity: 0.72,
  surfaceBlur: 20,
  search: {
    radius: 100,
    width: 0.9,
    opacity: 1,
    shadow: true,
    // 四项行为开关，默认值对齐参考图：胶囊白底、左侧引擎图标、右侧深色搜索按钮
    hidden: false,
    keepQuery: false,
    hideCategories: false,
    hideSubmit: false,
  },
  searchStyleRevision: SEARCH_STYLE_REVISION,
  showClock: true,
  weekStart: 1,
  searchEngine: DEFAULT_ENGINE_ID,
  addedEngines: [...DEFAULT_ADDED_ENGINES],
  customEngines: [],
  locale: 'auto',
  reminder: { ...DEFAULT_REMINDER },
  activeHabitId: null,
  fullCalendar: false,
  demo: false,
}

const DEFAULT_HABIT_SEEDS: Array<Pick<Habit, 'id' | 'name' | 'color' | 'goal'>> = [
  { id: 'habit-read', name: '阅读', color: '#4f7cff', goal: 2 },
  { id: 'habit-move', name: '运动', color: '#12b886', goal: 1 },
  { id: 'habit-deep', name: '深度工作', color: '#8b5cf6', goal: 3 },
]

export const state = reactive<HabitoState>({
  habits: [],
  records: {},
  settings: {
    ...DEFAULT_SETTINGS,
    background: { ...DEFAULT_SETTINGS.background },
    reminder: { ...DEFAULT_SETTINGS.reminder },
    search: { ...DEFAULT_SETTINGS.search },
    addedEngines: [...DEFAULT_SETTINGS.addedEngines],
    customEngines: [],
  },
})

export const loaded = ref(false)

export const activeHabits = computed<Habit[]>(() => {
  const id = state.settings.activeHabitId
  if (id) {
    const found = state.habits.find(habit => habit.id === id)
    if (found) return [found]
  }
  return state.habits
})

/** 界面固定浅色，热力图混色基准随之固定为白底 */
export const surfaceBase = '#ffffff'

function clampGoal(value: number): number {
  const n = Math.round(Number(value) || 1)
  return Math.min(20, Math.max(1, n))
}

function uid(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `habit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  }
}

function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 首次安装的示例数据：确定性的伪随机，覆盖近一年，且越近期越稳定 */
function seedRecords(habits: Habit[]): Records {
  const rng = mulberry32(20261208)
  const records: Records = {}
  const today = new Date()
  const span = 370

  for (let offset = span; offset >= 0; offset--) {
    const date = addDays(today, -offset)
    const key = toKey(date)
    const weekend = date.getDay() === 0 || date.getDay() === 6
    const trend = 0.52 + (1 - offset / span) * 0.34
    const dayRecord: Record<string, number> = {}

    if (rng() > 0.06) {
      habits.forEach((habit, index) => {
        const chance = (trend - index * 0.07) * (weekend ? 0.6 : 1)
        if (rng() > chance) return
        const reach = Math.max(1, habit.goal) + 1
        dayRecord[habit.id] = Math.min(9, 1 + Math.floor(rng() * reach))
      })
    }

    if (Object.keys(dayRecord).length) records[key] = dayRecord
  }
  return records
}

let initPromise: Promise<void> | null = null

export function initHabito(): Promise<void> {
  if (!initPromise) initPromise = runInit()
  return initPromise
}

/** 脏存档里可能是字符串、越界值或缺失，一律夹回合法区间 */
function clampSearchStyle(input: SearchBoxSettings): SearchBoxSettings {
  const radius = Math.round(Number(input.radius))
  const width = Number(input.width)
  const opacity = Number(input.opacity)
  return {
    radius: Number.isFinite(radius) ? Math.min(100, Math.max(0, radius)) : DEFAULT_SETTINGS.search.radius,
    width: Number.isFinite(width) ? Math.min(1, Math.max(0.6, width)) : DEFAULT_SETTINGS.search.width,
    opacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0.4, opacity)) : DEFAULT_SETTINGS.search.opacity,
    // 布尔项缺失时用默认值，不能靠 !== false（会把默认 true 的项误关掉）
    shadow: typeof input.shadow === 'boolean' ? input.shadow : DEFAULT_SETTINGS.search.shadow,
    hidden: typeof input.hidden === 'boolean' ? input.hidden : DEFAULT_SETTINGS.search.hidden,
    keepQuery: typeof input.keepQuery === 'boolean' ? input.keepQuery : DEFAULT_SETTINGS.search.keepQuery,
    hideCategories: typeof input.hideCategories === 'boolean'
      ? input.hideCategories
      : DEFAULT_SETTINGS.search.hideCategories,
    hideSubmit: typeof input.hideSubmit === 'boolean' ? input.hideSubmit : DEFAULT_SETTINGS.search.hideSubmit,
  }
}

/**
 * 就地合并设置，保持 state.settings 与其子对象的引用不变。
 * 组件在 setup 阶段可能已持有 background / reminder / search 等子对象的引用，整体替换会让它们变哑。
 */
function applySettings(next: Settings): void {
  Object.assign(state.settings.background, next.background)
  Object.assign(state.settings.reminder, next.reminder)
  Object.assign(state.settings.search, clampSearchStyle({ ...DEFAULT_SETTINGS.search, ...next.search }))
  // 旧存档里的 theme 字段已随深色模式一起废弃，合并前剔掉，避免残留在新存档里
  const { theme: _legacyTheme, ...rest } = next as Settings & { theme?: unknown }
  // 就地替换数组内容，保持引用；旧存档里可能是数字键对象或脏数据
  const customEngines = normalizeCustomEngines(rest.customEngines)
  const addedEngines = normalizeAddedEngines(rest.addedEngines)
  // 至少保留一个引擎可选，避免删空后搜索没有出口
  if (!addedEngines.length && !customEngines.length) addedEngines.push(...DEFAULT_ADDED_ENGINES)
  state.settings.customEngines.splice(0, state.settings.customEngines.length, ...customEngines)
  state.settings.addedEngines.splice(0, state.settings.addedEngines.length, ...addedEngines)
  Object.assign(state.settings, {
    ...rest,
    background: state.settings.background,
    reminder: state.settings.reminder,
    search: state.settings.search,
    addedEngines: state.settings.addedEngines,
    customEngines: state.settings.customEngines,
  })
  // 存档指向未添加/已删除的引擎时回落：优先默认引擎，否则第一个可用引擎
  const available = allEngines(state.settings.customEngines, state.settings.addedEngines)
  if (!available.some(engine => engine.id === state.settings.searchEngine)) {
    state.settings.searchEngine = available.some(engine => engine.id === DEFAULT_ENGINE_ID)
      ? DEFAULT_ENGINE_ID
      : (available[0]?.id ?? DEFAULT_ENGINE_ID)
  }
  // 旧存档的搜索框默认值升级为胶囊纯白 + 显示按钮/引擎条；靠 revision 只跑一次
  const nextRevision = migrateSearchDefaults(state.settings.search, state.settings.searchStyleRevision)
  if (nextRevision !== null) state.settings.searchStyleRevision = nextRevision
}

/** 老数据补 reminder 字段，并把非法时刻过滤掉 */
function normalizeHabit(input: Habit): Habit {
  const fallback = defaultHabitReminder()
  const saved = input.reminder ?? fallback
  // times 也走 reviveArray：旧版本可能被 chrome.storage 写成数字键对象
  const times = reviveArray<string>(saved.times)
    .map(item => normalizeTime(String(item)))
    .filter((item): item is string => !!item)

  return {
    ...input,
    goal: clampGoal(input.goal),
    reminder: {
      enabled: saved.enabled === true,
      leadMinutes: Math.max(0, Math.min(120, Math.round(Number(saved.leadMinutes) || 0))),
      times: Array.from(new Set(times)).sort(),
    },
  }
}

async function runInit(): Promise<void> {
  const saved = await loadState()

  // loadState() 已经做过结构校验与数组还原，这里只判空：有存档就绝不播种（否则会覆盖用户设置）
  if (saved) {
    state.habits = saved.habits.map(normalizeHabit)
    state.records = saved.records
    applySettings({
      ...DEFAULT_SETTINGS,
      ...saved.settings,
      background: { ...DEFAULT_SETTINGS.background, ...(saved.settings.background ?? {}) },
      reminder: { ...DEFAULT_SETTINGS.reminder, ...(saved.settings.reminder ?? {}) },
      search: { ...DEFAULT_SETTINGS.search, ...(saved.settings.search ?? {}) },
      // 旧存档没有版本号 → 视为 0，让 applySettings 里的迁移把旧默认值一次性升级；
      // 不能直接用 DEFAULT_SETTINGS 的值，否则旧存档永远不迁移
      searchStyleRevision: typeof saved.settings.searchStyleRevision === 'number'
        ? saved.settings.searchStyleRevision
        : 0,
    })
    if (state.settings.activeHabitId && !state.habits.some(h => h.id === state.settings.activeHabitId)) {
      state.settings.activeHabitId = null
    }
  } else {
    const today = toKey(new Date())
    state.habits = DEFAULT_HABIT_SEEDS.map(seed => ({
      ...seed,
      createdAt: today,
      reminder: defaultHabitReminder(),
    }))
    state.records = seedRecords(state.habits)
    applySettings({
      ...DEFAULT_SETTINGS,
      background: { ...DEFAULT_SETTINGS.background },
      reminder: { ...DEFAULT_SETTINGS.reminder },
      search: { ...DEFAULT_SETTINGS.search },
      demo: true,
    })
  }

  loaded.value = true
  await consumeBumps()
  scheduleSave(0)
}

let saveTimer: ReturnType<typeof setTimeout> | null = null

function writeNow(): void {
  saveTimer = null
  void saveState({ habits: state.habits, records: state.records, settings: state.settings })
}

export function scheduleSave(delay = 350): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(writeNow, delay)
}

/**
 * 关标签页 / 刷新时把还在防抖窗口里的改动立刻落盘。
 * 不补这一步的话，「改完设置马上 Ctrl+R」会丢掉最后 350ms 内的写入。
 */
function flushSave(): void {
  if (!saveTimer) return
  clearTimeout(saveTimer)
  writeNow()
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushSave)
  window.addEventListener('beforeunload', flushSave)
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSave()
  })
}

watch(state, () => scheduleSave(), { deep: true })

let consumingBumps = false
let bumpPending = false

async function consumeBumpsOnce(): Promise<number> {
  const bumps = await readBumps()
  if (!bumps || !Object.keys(bumps.counts).length) return 0

  const applied = applyBumps(state.records, bumps)

  // 只扣掉刚消费的数量，不清空整桶：期间后台又追加的 +1 必须留下，不能丢打卡
  const latest = await readBumps()
  const remainder: Record<string, number> = {}
  for (const [habitId, count] of Object.entries(latest?.counts ?? {})) {
    const consumed = bumps.counts[habitId] ?? 0
    const left = count - consumed
    if (left > 0) remainder[habitId] = left
  }
  await writeBumps(emptyBumps(bumps.date, remainder))
  return applied
}

/**
 * 消费后台「通知按钮 +1」的增量桶。
 * 页面开着时也会监听 storage 变化，点通知后的跳数能马上反映到界面上。
 */
export async function consumeBumps(): Promise<void> {
  if (consumingBumps) {
    bumpPending = true
    return
  }
  consumingBumps = true
  try {
    for (;;) {
      bumpPending = false
      const applied = await consumeBumpsOnce()
      if (applied) scheduleSave(0)
      if (!bumpPending) break
    }
  } finally {
    consumingBumps = false
  }
}

function watchBumps(): void {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.onChanged) return
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[BUMPS_KEY]) return
      const next = changes[BUMPS_KEY].newValue as Bumps | undefined
      if (!next || !Object.keys(next.counts ?? {}).length) return
      void consumeBumps()
    })
  } catch {
    /* dev / preview 环境没有 chrome.storage.onChanged */
  }
}

watchBumps()

export function addHabit(input: { name: string; color: string; goal: number }): Habit | null {
  if (state.habits.length >= MAX_HABITS) return null
  const habit: Habit = {
    id: uid(),
    name: input.name.trim().slice(0, 12) || '新习惯',
    color: input.color,
    goal: clampGoal(input.goal),
    createdAt: toKey(new Date()),
    reminder: defaultHabitReminder(),
  }
  state.habits.push(habit)
  return habit
}

export function removeHabit(id: string): void {
  state.habits = state.habits.filter(habit => habit.id !== id)
  Object.keys(state.records).forEach(key => {
    const record = state.records[key]
    if (!record || !(id in record)) return
    delete record[id]
    if (!Object.keys(record).length) delete state.records[key]
  })
  if (state.settings.activeHabitId === id) state.settings.activeHabitId = null
}

export function countOf(habitId: string, dateKey: string): number {
  return state.records[dateKey]?.[habitId] ?? 0
}

export function totalOn(dateKey: string): number {
  const record = state.records[dateKey]
  if (!record) return 0
  return activeHabits.value.reduce((sum, habit) => sum + (record[habit.id] ?? 0), 0)
}

export function setCount(habitId: string, dateKey: string, value: number): void {
  const next = Math.max(0, Math.min(99, Math.round(Number(value) || 0)))
  const record = state.records[dateKey] ?? {}

  if (next === 0) {
    delete record[habitId]
    if (Object.keys(record).length) state.records[dateKey] = record
    else delete state.records[dateKey]
    return
  }

  record[habitId] = next
  state.records[dateKey] = record
}

export function bump(habitId: string, dateKey: string, delta: number): void {
  setCount(habitId, dateKey, countOf(habitId, dateKey) + delta)
}

export function clearAllRecords(): void {
  state.records = {}
  state.settings.demo = false
}

/**
 * 恢复默认设置：背景、卡片、搜索框、提醒都回到出厂值。
 * 习惯与打卡记录不在此列，避免一次误点抹掉数据；demo 是数据状态标记，也一并保留。
 */
export function resetSettings(): void {
  applySettings({
    ...DEFAULT_SETTINGS,
    background: { ...DEFAULT_SETTINGS.background },
    reminder: { ...DEFAULT_SETTINGS.reminder },
    search: { ...DEFAULT_SETTINGS.search },
    demo: state.settings.demo,
    activeHabitId: state.settings.activeHabitId,
  })
  scheduleSave(0)
}

export function streakOf(habitId: string): number {
  let cursor = new Date()
  if (countOf(habitId, toKey(cursor)) === 0) {
    cursor = addDays(cursor, -1)
    if (countOf(habitId, toKey(cursor)) === 0) return 0
  }
  let streak = 0
  while (countOf(habitId, toKey(cursor)) > 0 && streak < 3650) {
    streak++
    cursor = addDays(cursor, -1)
  }
  return streak
}
