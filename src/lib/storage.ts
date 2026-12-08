import type { HabitoState } from '../types'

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

function payloadOf(state: HabitoState): HabitoState {
  return { habits: state.habits, records: state.records, settings: state.settings }
}

export async function loadState(): Promise<HabitoState | null> {
  const area = chromeArea()
  if (area) {
    try {
      const items = await new Promise<Record<string, unknown>>(resolve => {
        area.get(STORAGE_KEY, resolve)
      })
      const value = items?.[STORAGE_KEY]
      return (value as HabitoState | undefined) ?? null
    } catch {
      return null
    }
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as HabitoState) : null
  } catch {
    return null
  }
}

export async function saveState(state: HabitoState): Promise<void> {
  const data = payloadOf(state)
  const area = chromeArea()
  if (area) {
    try {
      await new Promise<void>(resolve => area.set({ [STORAGE_KEY]: data }, resolve))
      return
    } catch {
      return
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    /* 配额溢出时静默失败，避免打断交互 */
  }
}
