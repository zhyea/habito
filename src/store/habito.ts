import { computed, reactive, ref, watch } from 'vue'
import type { Habit, HabitoState, Records, SearchBoxSettings, Settings } from '../types'
import { addDays, toKey } from '../lib/date'
import { emptyBumps, readBumps, writeBumps } from '../lib/bumps'
import { applyOp, diffHabitOps, diffPatch, MAX_HABITS, type SettingsPatch } from '../lib/ops'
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
import { loadState, normalizeStoredState, reviveArray, saveState, STORAGE_KEY, toPlain } from '../lib/storage'
import {
  adoptOutboxOps,
  dispatchOp,
  getPendingOps,
  loadOutboxOps,
  subscribeWriteStatus,
  withStateLock,
} from '../lib/writer'

export { MAX_HABITS }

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

/**
 * 读取失败（error）或存档损坏（invalid）。
 * 非空时页面必须停在错误态：不播种示例数据、不写回主键，只提供重试与原样导出。
 */
export const loadError = ref<'error' | 'invalid' | null>(null)

/** 最近一次写入是否失败 / 尚未确认的 op 数量（界面可据此提示「未保存」） */
export const saveFailed = ref(false)
export const pendingWrites = ref(0)
subscribeWriteStatus(value => {
  saveFailed.value = value.failed
  pendingWrites.value = value.pending
})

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

let opSeq = 0

function makeOpId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    /* 非安全上下文没有 randomUUID，退回时间戳 + 计数 */
  }
  opSeq++
  return `op-${Date.now().toString(36)}-${opSeq}-${Math.random().toString(36).slice(2, 8)}`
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

/** 把一份存档合并进页面内存（缺省字段用默认值补齐） */
function applyLoadedState(saved: HabitoState): void {
  state.habits = saved.habits.map(normalizeHabit)
  state.records = toPlain(saved.records)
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
}

function seedDemoState(): void {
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

function stateSnapshot(): string {
  return JSON.stringify({ habits: state.habits, records: state.records, settings: state.settings })
}

/**
 * 首次播种 / 旧存档迁移的一次性回写。
 * 在锁内复查磁盘：只有磁盘仍是当初读到的快照（或仍为空）才写，
 * 避免另一个页面已经写入新数据后被这里的旧快照覆盖。
 */
async function persistBootstrap(loadedSnapshot: string | null): Promise<void> {
  await withStateLock(async () => {
    const latest = await loadState()
    if (latest.status === 'error' || latest.status === 'invalid') return
    if (loadedSnapshot === null) {
      if (latest.status !== 'empty') return
    } else {
      if (latest.status === 'empty' || !latest.state) return
      const current = JSON.stringify({
        habits: latest.state.habits,
        records: latest.state.records,
        settings: latest.state.settings,
      })
      if (current !== loadedSnapshot) return
    }
    const saved = await saveStateWithOps(latest.appliedOps)
    if (!saved) saveFailed.value = true
  })
}

async function saveStateWithOps(appliedOps: string[]): Promise<boolean> {
  const result = await saveState(
    { habits: state.habits, records: state.records, settings: state.settings },
    appliedOps,
  )
  return result.ok
}

async function runInit(): Promise<void> {
  const result = await loadState()

  // 读取失败 / 存档损坏：绝不播种，也绝不自动回写（否则会用示例数据覆盖用户历史）
  if (result.status === 'error' || result.status === 'invalid') {
    loadError.value = result.status
    return
  }

  let loadedSnapshot: string | null = null
  let needsWrite = false
  if (result.status === 'ok' || result.status === 'partial') {
    const saved = result.state as HabitoState
    loadedSnapshot = JSON.stringify({
      habits: saved.habits,
      records: saved.records,
      settings: saved.settings,
    })
    applyLoadedState(saved)
    const after = stateSnapshot()
    // 只有确实发生迁移（旧默认值升级 / 补齐缺失字段 / 归一化脏数据）时才回写，
    // 避免每开一个新标签页都无条件全量写一遍
    needsWrite = result.status === 'partial' || after !== loadedSnapshot
  } else {
    // empty：键确实不存在，唯一允许生成示例数据的分支
    seedDemoState()
    needsWrite = true
  }

  loaded.value = true
  markSynced()
  watchRemoteState()

  // 先接续上次写失败的 op，再迁移旧版后台增量桶
  const pending = await loadOutboxOps()
  if (pending.length) adoptOutboxOps(pending)
  await migrateLegacyBumps()

  if (needsWrite) await persistBootstrap(loadedSnapshot)
}

/** 读取失败后重试；仅在尚未就绪时可重新跑初始化 */
export function retryInit(): Promise<void> {
  if (loaded.value) return Promise.resolve()
  loadError.value = null
  initPromise = null
  return initHabito()
}

/* ---------------- 本地修改 → op 派发 ---------------- */

/** 最近一次已同步到磁盘的 habits / settings 快照（JSON），用来算最小改动补丁 */
let syncedHabits = '[]'
let syncedSettings = '{}'
let syncingRemote = false
let editTimer: ReturnType<typeof setTimeout> | null = null

function markSynced(): void {
  syncedHabits = JSON.stringify(state.habits)
  syncedSettings = JSON.stringify(state.settings)
}

function scheduleEditFlush(): void {
  if (editTimer !== null) return
  editTimer = setTimeout(() => {
    editTimer = null
    flushLocalEdits()
  }, 120)
}

/**
 * 把组件直接修改 state.habits / state.settings 产生的改动折成 op：
 * 逐字段 diff 而不是整份覆盖，两个标签页分别改不同字段都能保留。
 */
function flushLocalEdits(): void {
  if (!loaded.value || loadError.value || syncingRemote) return
  const baseHabits = JSON.parse(syncedHabits) as Habit[]
  const baseSettings = JSON.parse(syncedSettings) as Settings
  const habitOps = diffHabitOps(baseHabits, toPlain(state.habits), makeOpId)
  const settingsPatch = diffPatch(baseSettings, toPlain(state.settings)) as SettingsPatch | undefined
  markSynced()
  for (const op of habitOps) void dispatchOp(op)
  if (settingsPatch) void dispatchOp({ id: makeOpId(), kind: 'settingsPatch', patch: settingsPatch })
}

watch(
  [() => state.habits, () => state.settings],
  () => {
    // 初始化失败、尚未就绪或正在应用远端状态时绝不生成补丁
    if (!loaded.value || loadError.value || syncingRemote) return
    scheduleEditFlush()
  },
  { deep: true },
)

function watchRemoteState(): void {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.onChanged) return
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[STORAGE_KEY]) return
      applyRemoteValue(changes[STORAGE_KEY].newValue)
    })
  } catch {
    /* dev / preview 环境没有 chrome.storage.onChanged */
  }
}

/** 其他标签页 / 后台写入后同步到本地；尚未确认的本地 op 会在最新快照上重放 */
function applyRemoteValue(value: unknown): void {
  // 本地还有防抖中的设置/习惯修改时，先折成 op 入 outbox，避免被远端快照直接冲掉
  if (editTimer !== null) {
    clearTimeout(editTimer)
    editTimer = null
    flushLocalEdits()
  }
  const parsed = normalizeStoredState(value)
  if ((parsed.status !== 'ok' && parsed.status !== 'partial') || !parsed.state) return
  syncingRemote = true
  try {
    applyLoadedState(parsed.state)
    for (const op of getPendingOps()) {
      if (parsed.appliedOps.includes(op.id)) continue
      applyOp(state, op)
    }
  } finally {
    markSynced()
    syncingRemote = false
  }
}

/** 旧版后台通知增量桶（habito:bumps:v1）→ 一次性转成幂等 op，应用成功后清空桶 */
async function migrateLegacyBumps(): Promise<void> {
  const legacy = await readBumps()
  if (!legacy || !Object.keys(legacy.counts).length) return
  const results = await Promise.all(
    Object.entries(legacy.counts).map(([habitId, count]) =>
      dispatchOp({
        id: `legacy-bump:${legacy.date}:${habitId}:${count}`,
        kind: 'bump',
        habitId,
        dateKey: legacy.date,
        delta: count,
      }),
    ),
  )
  if (results.every(item => item.ok)) {
    await writeBumps(emptyBumps(legacy.date))
  }
}

/* ---------------- 对外操作 ---------------- */

/** 本地乐观写单元格（与 ops.applyOp 的语义保持一致） */
function writeCell(habitId: string, dateKey: string, value: number): void {
  const record = state.records[dateKey] ?? {}
  if (value === 0) {
    delete record[habitId]
    if (Object.keys(record).length) state.records[dateKey] = record
    else delete state.records[dateKey]
    return
  }
  record[habitId] = value
  state.records[dateKey] = record
}

export function addHabit(input: { name: string; color: string; goal: number }): Habit | null {
  if (state.habits.length >= MAX_HABITS) return null
  const habit: Habit = {
    id: makeOpId(),
    name: input.name.trim().slice(0, 12) || '新习惯',
    color: input.color,
    goal: clampGoal(input.goal),
    createdAt: toKey(new Date()),
    reminder: defaultHabitReminder(),
  }
  state.habits.push(habit)
  // habits 深度监听会在下一拍把它 diff 成 habitAdd op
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
  if (!loaded.value || loadError.value) return
  if (!state.habits.some(habit => habit.id === habitId)) return
  const next = Math.max(0, Math.min(99, Math.round(Number(value) || 0)))
  writeCell(habitId, dateKey, next)
  void dispatchOp({ id: makeOpId(), kind: 'setCount', habitId, dateKey, value: next })
}

export function bump(habitId: string, dateKey: string, delta: number): void {
  if (!loaded.value || loadError.value) return
  if (!state.habits.some(habit => habit.id === habitId)) return
  const step = Math.round(Number(delta) || 0)
  if (!step) return
  const next = Math.max(0, Math.min(99, countOf(habitId, dateKey) + step))
  writeCell(habitId, dateKey, next)
  // 必须是增量 op：两个标签页各自 +1 时，写入器在最新值上累加而不是互相覆盖
  void dispatchOp({ id: makeOpId(), kind: 'bump', habitId, dateKey, delta: step })
}

export function clearAllRecords(): void {
  state.records = {}
  state.settings.demo = false
  void dispatchOp({ id: makeOpId(), kind: 'recordsClear' })
}

/** 只恢复外观：背景、卡片、搜索框；搜索引擎 / 语言 / 提醒 / 习惯等保持不动 */
export function resetAppearance(): void {
  const next: Settings = {
    ...toPlain(state.settings),
    background: { ...DEFAULT_SETTINGS.background },
    surfaceOpacity: DEFAULT_SETTINGS.surfaceOpacity,
    surfaceBlur: DEFAULT_SETTINGS.surfaceBlur,
    search: { ...DEFAULT_SETTINGS.search },
  }
  applySettings(next)
  // settings 深度监听会把它 diff 成 settingsPatch op
}

/**
 * 重置全部设置：背景、卡片、搜索框、搜索引擎与自定义引擎、语言、
 * 时钟 / 周起始 / 提醒开关与时段全部回到出厂值。
 * 习惯与打卡记录不在此列，避免一次误点抹掉数据；demo 是数据状态标记，也一并保留。
 */
export function resetSettings(): void {
  applySettings({
    ...DEFAULT_SETTINGS,
    background: { ...DEFAULT_SETTINGS.background },
    reminder: { ...DEFAULT_SETTINGS.reminder },
    search: { ...DEFAULT_SETTINGS.search },
    addedEngines: [...DEFAULT_SETTINGS.addedEngines],
    customEngines: [],
    demo: state.settings.demo,
    activeHabitId: state.settings.activeHabitId,
  })
  // settings 深度监听会把它 diff 成 settingsPatch op
}

/** 把备份里恢复出的（可能缺字段的）设置与默认值合并成完整一份，数组做浅拷贝 */
function buildImportedSettings(input: Settings): Settings {
  const base = DEFAULT_SETTINGS
  const next: Settings = {
    ...base,
    ...toPlain(input),
    background: { ...base.background, ...(input.background ?? {}) },
    reminder: { ...base.reminder, ...(input.reminder ?? {}) },
    search: { ...base.search, ...(input.search ?? {}) },
    addedEngines: Array.isArray(input.addedEngines) ? [...input.addedEngines] : [...base.addedEngines],
    customEngines: Array.isArray(input.customEngines) ? toPlain(input.customEngines) : [],
  }
  return next
}

/**
 * 导入备份：整体替换习惯与记录（可选同时恢复设置），走 stateImport op。
 * 失败时回滚内存并返回失败，绝不出现「界面换新、磁盘没写」。
 */
export async function replaceData(
  habits: Habit[],
  records: Records,
  settings?: Settings,
): Promise<{ ok: boolean; error?: string }> {
  const snapshot = {
    habits: toPlain(state.habits),
    records: toPlain(state.records),
    settings: toPlain(state.settings),
    activeHabitId: state.settings.activeHabitId,
    demo: state.settings.demo,
  }
  const importedSettings = settings ? buildImportedSettings(settings) : null
  state.habits = toPlain(habits)
  state.records = toPlain(records)
  if (importedSettings) applySettings(importedSettings)
  state.settings.activeHabitId = null
  state.settings.demo = false
  // 不让 habits/settings 监听把这次替换再拆成补丁 op
  markSynced()
  const result = await dispatchOp(
    {
      id: makeOpId(),
      kind: 'stateImport',
      habits: toPlain(habits),
      records: toPlain(records),
      ...(importedSettings ? { settings: toPlain(importedSettings) } : {}),
    },
    { retry: false },
  )
  if (!result.ok) {
    state.habits = snapshot.habits
    state.records = snapshot.records
    applySettings(snapshot.settings)
    state.settings.activeHabitId = snapshot.activeHabitId
    state.settings.demo = snapshot.demo
    markSynced()
    return { ok: false, error: result.error }
  }
  return { ok: true }
}

/** 供测试与诊断：当前尚未确认的 op 数量 */
export function pendingOpCount(): number {
  return getPendingOps().length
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
