import type { Records } from '../types'

/**
 * 通知按钮「+1」产生的增量。
 *
 * 为什么不在后台直接改 `habito:state:v1`：页面每 350ms 防抖全量回写状态，
 * 后台的读-改-写会和页面的旧快照互相覆盖（丢一次打卡）。改为只追加这个
 * 独立的增量桶（仅后台写、页面消费后清空），两边永不写同一个键。
 */
export const BUMPS_KEY = 'habito:bumps:v1'

export interface Bumps {
  date: string
  counts: Record<string, number>
}

export function emptyBumps(date: string, counts: Record<string, number> = {}): Bumps {
  return { date, counts }
}

function localArea(): chrome.storage.StorageArea | null {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return chrome.storage.local
    }
  } catch {
    /* 非扩展环境（dev / preview）没有 chrome.storage */
  }
  return null
}

export async function readBumps(): Promise<Bumps | null> {
  const area = localArea()
  if (!area) return null
  try {
    const items = await area.get(BUMPS_KEY)
    const value = items?.[BUMPS_KEY] as Bumps | undefined
    if (!value || typeof value !== 'object' || typeof value.date !== 'string') return null
    const counts: Record<string, number> = {}
    for (const [id, n] of Object.entries(value.counts ?? {})) {
      const parsed = Math.round(Number(n) || 0)
      if (parsed > 0) counts[id] = parsed
    }
    return { date: value.date, counts }
  } catch {
    return null
  }
}

export async function writeBumps(bumps: Bumps): Promise<void> {
  const area = localArea()
  if (!area) return
  try {
    await area.set({ [BUMPS_KEY]: bumps })
  } catch {
    /* 写入失败时下个 tick 会重新累加，不影响主状态 */
  }
}

/** 把增量累加进 records（纯函数，便于后台/页面共用与断言） */
export function applyBumps(records: Records, bumps: Bumps): number {
  let applied = 0
  for (const [habitId, count] of Object.entries(bumps.counts)) {
    const next = Math.min(99, (records[bumps.date]?.[habitId] ?? 0) + count)
    const record = records[bumps.date] ?? {}
    record[habitId] = next
    records[bumps.date] = record
    applied += count
  }
  return applied
}
