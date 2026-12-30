import type { BackgroundSettings, Habit, HabitoState, Records, Settings } from '../types'

export const STORAGE_KEY = 'habito:state:v1'
/** 本地背景图的 data URL 单独存这里，避免每次打卡都把整张图重新序列化进主存档 */
export const ASSET_KEY = 'habito:asset:bg:v1'

type StorageArea = {
  get: (keys: string, callback: (items: Record<string, unknown>) => void) => void
  set: (items: Record<string, unknown>, callback: () => void) => void
}

function chromeArea(): StorageArea | null {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return chrome.storage.local as unknown as StorageArea
    }
  } catch {
    /* 非扩展环境（vite dev 预览）下走 localStorage */
  }
  return null
}

/** 回调式 chrome API 的失败只落在 runtime.lastError 上，不读就是静默丢数据 */
function lastError(): string | null {
  try {
    return chrome.runtime?.lastError?.message ?? null
  } catch {
    return null
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 深拷贝成纯 JSON 数据，**写存储前必须过一遍**。
 *
 * chrome.storage.local 用 base::Value 序列化入参，而 `v8::Value::IsArray()` 对
 * Proxy 返回 false：Vue 的 reactive 数组会被写成 `{"0":…,"1":…}` 并丢掉 length，
 * 读回来 `Array.isArray()` 直接是 false（本地 localStorage 走 JSON.stringify 会先
 * 解包 Proxy，所以预览环境看不出来）。JSON.stringify 自己按规范解包代理，
 * 正好绕开这个坑，同时顺带剥掉代理的响应式包装。
 */
export function toPlain<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * 把「被写成数字键对象」的数组还原成真数组。
 *
 * 用于修复旧版本已经写坏的数据（`habits`、`habit.reminder.times` 都是数组），
 * 否则读回来 Array.isArray 为 false，会被当成「没有数据」重新播种并覆盖设置。
 */
export function reviveArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[]
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record)
      .filter(key => /^\d+$/.test(key))
      .sort((a, b) => Number(a) - Number(b))
    return keys.map(key => record[key] as T)
  }
  return []
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * 读取结果必须区分五态，绝不能把「读失败」和「空存档」混成一个 null：
 * - ok：完整可读
 * - partial：有习惯/记录但缺 settings，可用默认设置补齐，不得播种
 * - empty：键确实不存在，这是唯一允许生成示例数据的分支
 * - invalid：存档存在但已损坏，不得自动回写
 * - error：读取调用本身失败（lastError / 异常），不得自动回写
 */
export type LoadStatus = 'ok' | 'partial' | 'empty' | 'invalid' | 'error'

export interface LoadResult {
  status: LoadStatus
  /** 仅 ok / partial 时有值 */
  state?: HabitoState
  /**
   * 与主状态同键持久化的「已应用操作 id」环形表。
   * 写入方（lib/writer.ts）把它与记录放在同一次 set 里，保证去重标记与数据原子一致。
   */
  appliedOps: string[]
  /** invalid 时保留原始值，供用户导出 */
  raw?: unknown
  message?: string
}

export interface SaveResult {
  ok: boolean
  error?: string
}

export interface NormalizedSaved {
  status: 'ok' | 'partial' | 'invalid'
  state?: HabitoState
  appliedOps: string[]
  raw?: unknown
}

/** 只接受结构上还能救的数据；救不回来的一律 invalid，交给上层提示而不是播种 */
export function normalizeStoredState(value: unknown): NormalizedSaved {
  if (!isPlainObject(value)) return { status: 'invalid', appliedOps: [], raw: value }
  const saved = value as Record<string, unknown>

  const habitsField = saved.habits
  let habits: Habit[]
  if (habitsField === undefined) {
    habits = []
  } else if (Array.isArray(habitsField) || isPlainObject(habitsField)) {
    const list = reviveArray<unknown>(habitsField)
    habits = list.filter((item): item is Habit => isPlainObject(item))
    // 原始非空却一项都救不回来（如 habits: [null]）→ 损坏，不能当成空数组去播种
    if (list.length > 0 && habits.length === 0) return { status: 'invalid', appliedOps: [], raw: value }
  } else {
    return { status: 'invalid', appliedOps: [], raw: value }
  }

  const recordsField = saved.records
  let records: Records
  if (recordsField === undefined) {
    records = {}
  } else if (isPlainObject(recordsField)) {
    records = recordsField as Records
  } else {
    // records 是数组/字符串等非字典结构：一旦当作 {} 继续用，下次保存就会覆盖真实记录
    return { status: 'invalid', appliedOps: [], raw: value }
  }

  const settingsField = saved.settings
  const hasSettings = isPlainObject(settingsField)
  if (settingsField !== undefined && !hasSettings) {
    // settings 字段存在但不是对象 → 损坏
    return { status: 'invalid', appliedOps: [], raw: value }
  }
  // 既无 settings 又没有任何习惯/记录的空壳对象 → 损坏（空存档是键不存在，不是空对象）
  if (!hasSettings && habits.length === 0 && Object.keys(records).length === 0) {
    return { status: 'invalid', appliedOps: [], raw: value }
  }

  const appliedOps = Array.isArray(saved.appliedOps)
    ? saved.appliedOps.filter((item): item is string => typeof item === 'string')
    : []

  const state = {
    habits,
    records,
    // partial 时上层会与 DEFAULT_SETTINGS 合并补齐
    settings: (hasSettings ? settingsField : {}) as unknown as Settings,
  } as HabitoState

  return {
    status: hasSettings ? 'ok' : 'partial',
    state,
    appliedOps,
  }
}

function withRaw(source: NormalizedSaved, raw: unknown): LoadResult {
  const result: LoadResult = { status: source.status, appliedOps: source.appliedOps }
  if (source.state) result.state = source.state
  if (source.status === 'invalid') result.raw = raw
  return result
}

/** 读出单独存放的背景图 data URL（主存档只有 imageAsset 标记时才需要） */
async function readStoredAsset(): Promise<string | null> {
  const area = chromeArea()
  if (area) {
    const fetched = await new Promise<{ items?: Record<string, unknown>; error?: string }>(resolve => {
      try {
        area.get(ASSET_KEY, items => {
          const error = lastError()
          if (error) resolve({ error })
          else resolve({ items: items ?? {} })
        })
      } catch (error) {
        resolve({ error: errorText(error) })
      }
    })
    if (fetched.error || !fetched.items) return null
    const value = fetched.items[ASSET_KEY]
    return typeof value === 'string' ? value : null
  }
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(ASSET_KEY)
  } catch {
    return null
  }
}

/** 把独立存放的背景图还原回内存态 state.settings.background.imageUrl */
async function attachBackgroundAsset(result: LoadResult): Promise<LoadResult> {
  const bg = result.state?.settings?.background
  if (!bg || bg.imageAsset !== 'bg') return result
  delete bg.imageAsset
  const asset = await readStoredAsset()
  bg.imageUrl = typeof asset === 'string' && asset.startsWith('data:') ? asset : ''
  return result
}

export async function loadState(): Promise<LoadResult> {
  const area = chromeArea()
  if (area) {
    const fetched = await new Promise<{ items?: Record<string, unknown>; error?: string }>(resolve => {
      try {
        area.get(STORAGE_KEY, items => {
          const error = lastError()
          if (error) resolve({ error })
          else resolve({ items: items ?? {} })
        })
      } catch (error) {
        resolve({ error: errorText(error) })
      }
    })
    if (fetched.error) return { status: 'error', appliedOps: [], message: fetched.error }
    const items = fetched.items ?? {}
    if (!(STORAGE_KEY in items)) return { status: 'empty', appliedOps: [] }
    const raw = items[STORAGE_KEY]
    const normalized = normalizeStoredState(raw)
    const result = withRaw(normalized, raw)
    if (result.status === 'invalid' && result.raw === undefined) result.raw = raw
    return attachBackgroundAsset(result)
  }

  let rawText: string | null
  try {
    rawText = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY)
  } catch (error) {
    return { status: 'error', appliedOps: [], message: errorText(error) }
  }
  if (rawText === null) return { status: 'empty', appliedOps: [] }
  try {
    const parsedResult = withRaw(normalizeStoredState(JSON.parse(rawText)), rawText)
    return await attachBackgroundAsset(parsedResult)
  } catch {
    return { status: 'invalid', appliedOps: [], raw: rawText }
  }
}

/** 原样读出存档（不做结构校验），供读取失败时导出原始数据 */
export async function loadRawState(): Promise<{ ok: boolean; raw?: unknown; error?: string }> {
  const area = chromeArea()
  if (area) {
    return new Promise(resolve => {
      try {
        area.get(STORAGE_KEY, items => {
          const error = lastError()
          if (error) resolve({ ok: false, error })
          else resolve({ ok: true, raw: items?.[STORAGE_KEY] })
        })
      } catch (error) {
        resolve({ ok: false, error: errorText(error) })
      }
    })
  }
  try {
    return { ok: true, raw: typeof localStorage === 'undefined' ? undefined : localStorage.getItem(STORAGE_KEY) }
  } catch (error) {
    return { ok: false, error: errorText(error) }
  }
}

export async function saveState(state: HabitoState, appliedOps: string[] = []): Promise<SaveResult> {
  const plain: HabitoState = {
    habits: state.habits,
    records: state.records,
    settings: state.settings,
  }
  const payload = toPlain(plain) as unknown as Record<string, unknown>
  // 本地背景图（data URL）单独落资产键：主存档只留一个标记，打卡等高频写入不再重复序列化整张图
  const payloadSettings = payload.settings as { background?: BackgroundSettings } | undefined
  const background = payloadSettings?.background
  let asset: string | null = null
  if (background && typeof background.imageUrl === 'string' && background.imageUrl.startsWith('data:')) {
    asset = background.imageUrl
    background.imageUrl = ''
    background.imageAsset = 'bg'
  }
  if (appliedOps.length) payload.appliedOps = toPlain(appliedOps)

  const area = chromeArea()
  if (area) {
    if (asset) {
      const assetResult = await new Promise<SaveResult>(resolve => {
        try {
          area.set({ [ASSET_KEY]: asset }, () => {
            const error = lastError()
            if (error) resolve({ ok: false, error })
            else resolve({ ok: true })
          })
        } catch (error) {
          resolve({ ok: false, error: errorText(error) })
        }
      })
      if (!assetResult.ok) {
        console.warn('[habito] 背景图保存失败：', assetResult.error)
        return assetResult
      }
    }
    try {
      const result = await new Promise<SaveResult>(resolve => {
        area.set({ [STORAGE_KEY]: payload }, () => {
          const error = lastError()
          if (error) resolve({ ok: false, error })
          else resolve({ ok: true })
        })
      })
      if (!result.ok) console.warn('[habito] 保存失败：', result.error)
      return result
    } catch (error) {
      console.warn('[habito] 保存失败：', error)
      return { ok: false, error: errorText(error) }
    }
  }
  try {
    if (asset && typeof localStorage !== 'undefined') localStorage.setItem(ASSET_KEY, asset)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    return { ok: true }
  } catch (error) {
    console.warn('[habito] 保存失败：', error)
    return { ok: false, error: errorText(error) }
  }
}
