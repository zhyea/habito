import type { Habit, HabitoState, Records, Settings } from '../types'

const STORAGE_KEY = 'habito:state:v1'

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

/** 只接受「结构上还能救」的数据：没有 settings 就当没存过，交给上层播种 */
function normalizeSaved(value: unknown): HabitoState | null {
  if (!value || typeof value !== 'object') return null
  const saved = value as Partial<HabitoState>
  if (!saved.settings || typeof saved.settings !== 'object') return null

  return {
    habits: reviveArray<Habit>(saved.habits),
    records: (saved.records && typeof saved.records === 'object' ? saved.records : {}) as Records,
    settings: saved.settings as Settings,
  }
}

export async function loadState(): Promise<HabitoState | null> {
  const area = chromeArea()
  if (area) {
    try {
      const items = await new Promise<Record<string, unknown>>(resolve => {
        area.get(STORAGE_KEY, resolve)
      })
      return normalizeSaved(items?.[STORAGE_KEY])
    } catch {
      return null
    }
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? normalizeSaved(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export async function saveState(state: HabitoState): Promise<void> {
  const data = toPlain<HabitoState>({
    habits: state.habits,
    records: state.records,
    settings: state.settings,
  })
  const area = chromeArea()
  if (area) {
    try {
      await new Promise<void>(resolve => {
        area.set({ [STORAGE_KEY]: data }, () => {
          const error = lastError()
          if (error) console.warn('[habito] 保存失败：', error)
          resolve()
        })
      })
      return
    } catch (error) {
      console.warn('[habito] 保存失败：', error)
      return
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    /* 配额溢出时静默失败，避免打断交互 */
  }
}
