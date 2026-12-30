import type { HabitoState } from '../types'
import { applyOp, MAX_APPLIED_OPS, type Op } from './ops'
import { loadState, saveState, toPlain } from './storage'

/**
 * 唯一的持久化写入入口。
 *
 * - 所有修改都通过 dispatchOp 表达为操作，写入器在跨上下文锁（Web Locks）内
 *   读最新存档 → 应用 op → 连同 appliedOps 去重表一次写回；
 * - op 带唯一 id，重复投递只会生效一次（通知按钮的 id 直接复用 notificationId）；
 * - 页面与后台 service worker 共用本模块，任何一方都不再整份覆盖彼此的旧快照；
 * - 写入失败的 op 留在 outbox（持久化到独立键），下次重试时用同一 id 重放。
 */

export const OUTBOX_KEY = 'habito:outbox:v1'
const LOCK_NAME = 'habito:writer'
const RETRY_MS = 2000

export interface DispatchResult {
  ok: boolean
  error?: string
}

interface OutboxEntry {
  op: Op
  retry: boolean
  resolve: (result: DispatchResult) => void
}

const outbox: OutboxEntry[] = []
let draining = false
let retryTimer: ReturnType<typeof setTimeout> | null = null
let localChain: Promise<unknown> = Promise.resolve()

export interface WriteStatus {
  failed: boolean
  pending: number
  error?: string
}

let status: WriteStatus = { failed: false, pending: 0 }
const statusListeners = new Set<(value: WriteStatus) => void>()

export function subscribeWriteStatus(listener: (value: WriteStatus) => void): () => void {
  statusListeners.add(listener)
  listener(status)
  return () => {
    statusListeners.delete(listener)
  }
}

function emitStatus(patch: Partial<WriteStatus>): void {
  status = { ...status, ...patch, pending: outbox.length }
  statusListeners.forEach(listener => listener(status))
}

type LockManagerLike = {
  request: <T>(name: string, callback: () => Promise<T>) => Promise<T>
}

/**
 * 跨标签页 / service worker 的互斥锁。
 * 扩展环境（chrome-extension:// 同源）有 navigator.locks；预览环境退回进程内串行。
 */
export function withStateLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis as { navigator?: { locks?: LockManagerLike } }).navigator?.locks
  if (locks && typeof locks.request === 'function') {
    return locks.request(LOCK_NAME, () => fn())
  }
  const run = localChain.then(fn, fn)
  localChain = run.then(() => undefined, () => undefined)
  return run
}

interface OutboxArea {
  get: (key: string) => Promise<Record<string, unknown>>
  set: (items: Record<string, unknown>) => Promise<void>
}

function outboxArea(): OutboxArea | null {
  try {
    const area = (globalThis as unknown as {
      chrome?: {
        runtime?: { lastError?: { message?: string } }
        storage?: {
          local?: {
            get: (keys: string, cb: (items: Record<string, unknown>) => void) => void
            set: (items: Record<string, unknown>, cb: () => void) => void
          }
        }
      }
    }).chrome?.storage?.local
    if (!area) return null
    const readError = (): string | null => {
      try {
        return (globalThis as unknown as { chrome?: { runtime?: { lastError?: { message?: string } } } }).chrome?.runtime?.lastError?.message ?? null
      } catch {
        return null
      }
    }
    return {
      get: key => new Promise(resolve => {
        try {
          area.get(key, items => resolve(items ?? {}))
        } catch {
          resolve({})
        }
      }),
      set: items => new Promise((resolve, reject) => {
        try {
          area.set(items, () => {
            const error = readError()
            if (error) reject(new Error(error))
            else resolve()
          })
        } catch (error) {
          reject(error)
        }
      }),
    }
  } catch {
    return null
  }
}

function normalizeOps(value: unknown): Op[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is Op =>
    !!item &&
    typeof item === 'object' &&
    typeof (item as { id?: unknown }).id === 'string' &&
    typeof (item as { kind?: unknown }).kind === 'string',
  )
}

/** 读出上次未完成的 op（只读取，不自动投递） */
export async function loadOutboxOps(): Promise<Op[]> {
  try {
    const area = outboxArea()
    if (area) {
      const items = await area.get(OUTBOX_KEY)
      return normalizeOps(items[OUTBOX_KEY])
    }
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(OUTBOX_KEY)
      return raw ? normalizeOps(JSON.parse(raw)) : []
    }
  } catch {
    /* outbox 读取失败当作空 */
  }
  return []
}

let persistChain: Promise<void> = Promise.resolve()

/** 把当前 outbox 快照持久化（串行，保证顺序） */
function persistOutbox(): Promise<void> {
  const snapshot = toPlain(outbox.map(entry => entry.op))
  persistChain = persistChain.then(async () => {
    try {
      const area = outboxArea()
      if (area) {
        await area.set({ [OUTBOX_KEY]: snapshot })
        return
      }
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(OUTBOX_KEY, JSON.stringify(snapshot))
      }
    } catch {
      /* outbox 落盘失败不阻塞主流程；内存里仍会重试 */
    }
  })
  return persistChain
}

/** 启动时接续上次未完成的 op：用同一 id 重放，写入器按 appliedOps 去重 */
export function adoptOutboxOps(ops: Op[]): void {
  let added = false
  for (const op of ops) {
    if (outbox.some(entry => entry.op.id === op.id)) continue
    outbox.push({ op, retry: true, resolve: () => {} })
    added = true
  }
  if (added) {
    emitStatus({ failed: false })
    void drain()
  }
}

export function getPendingOps(): Op[] {
  return outbox.map(entry => entry.op)
}

export function hasPendingOps(): boolean {
  return outbox.length > 0
}

function scheduleRetry(): void {
  if (retryTimer !== null) return
  if (typeof setTimeout !== 'function') return
  retryTimer = setTimeout(() => {
    retryTimer = null
    void drain()
  }, RETRY_MS)
  const timer = retryTimer as unknown as { unref?: () => void }
  if (typeof timer.unref === 'function') timer.unref()
}

interface DiskResult {
  ok: boolean
  error?: string
  drop?: boolean
}

async function applyOnDisk(op: Op): Promise<DiskResult> {
  return withStateLock(async () => {
    const load = await loadState()
    if (load.status === 'error') return { ok: false, error: load.message ?? 'read-failed' }
    if (load.status === 'invalid') return { ok: false, error: 'invalid-state' }
    // 存档被清掉（键不存在）时这条 op 无处可落：丢弃而不是无限重试
    if (load.status === 'empty' || !load.state) return { ok: false, error: 'empty-state', drop: true }
    if (load.appliedOps.includes(op.id)) return { ok: true }
    const draft = toPlain(load.state as HabitoState)
    const changed = applyOp(draft, op)
    if (!changed) return { ok: true }
    const appliedOps = [...load.appliedOps, op.id].slice(-MAX_APPLIED_OPS)
    const saved = await saveState(draft, appliedOps)
    return saved.ok ? { ok: true } : { ok: false, error: saved.error ?? 'save-failed' }
  })
}

async function drain(): Promise<void> {
  if (draining) return
  draining = true
  try {
    while (outbox.length) {
      const entry = outbox[0]
      const result = await applyOnDisk(entry.op)
      if (result.ok) {
        outbox.shift()
        emitStatus({ failed: false, error: undefined })
        entry.resolve({ ok: true })
        await persistOutbox()
        continue
      }
      if (result.drop || !entry.retry) {
        outbox.shift()
        emitStatus({ failed: !result.drop })
        entry.resolve({ ok: false, error: result.error })
        await persistOutbox()
        break
      }
      // 可重试失败：op 留在 outbox，稍后（或下次打开页面）用同一 id 重放
      emitStatus({ failed: true, error: result.error })
      entry.resolve({ ok: false, error: result.error })
      scheduleRetry()
      break
    }
  } finally {
    draining = false
  }
}

/** 投递一条 op；返回本次写入尝试的结果（retry=false 时失败即丢弃并如实返回失败） */
export function dispatchOp(op: Op, options: { retry?: boolean } = {}): Promise<DispatchResult> {
  const retry = options.retry !== false
  return new Promise<DispatchResult>(resolve => {
    outbox.push({ op, retry, resolve })
    emitStatus({})
    void persistOutbox()
    void drain()
  })
}
