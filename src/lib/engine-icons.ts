/**
 * 引擎 favicon 缓存：首次抓取后转成 data URL 落盘，之后只读本地、不再发网络请求。
 * MV3 扩展里跨域 fetch 需要 host_permissions（manifest 已声明 <all_urls>）。
 */

const CACHE_KEY = 'habito:engine-icons:v1'
/** 抓失败的条目保留 24h，避免每开一次新标签页就重试一轮 */
const FAIL_TTL_MS = 24 * 60 * 60 * 1000
/** favicon 通常只有几 KB，超过 512KB 视为异常，不写进存储 */
const MAX_ICON_BYTES = 512 * 1024

type IconEntry =
  | { dataUrl: string; updatedAt: number }
  | { failed: true; updatedAt: number }
type IconCache = Record<string, IconEntry>

type StorageArea = {
  get: (keys: string, cb: (items: Record<string, unknown>) => void) => void
  set: (items: Record<string, unknown>, cb: () => void) => void
}

let cache: IconCache | null = null
let loading: Promise<IconCache> | null = null
/** 同一 URL 的并发调用共用一次请求 */
const inflight = new Map<string, Promise<string | null>>()

function storageArea(): StorageArea | null {
  try {
    const scope = globalThis as unknown as {
      chrome?: { storage?: { local?: StorageArea } }
    }
    return scope.chrome?.storage?.local ?? null
  } catch {
    return null
  }
}

function normalizeCache(value: unknown): IconCache {
  if (!value || typeof value !== 'object') return {}
  const result: IconCache = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const updatedAt = Number(item.updatedAt)
    if (!Number.isFinite(updatedAt)) continue
    if (typeof item.dataUrl === 'string' && item.dataUrl.startsWith('data:image/')) {
      result[key] = { dataUrl: item.dataUrl, updatedAt }
    } else if (item.failed === true) {
      result[key] = { failed: true, updatedAt }
    }
  }
  return result
}

async function readCache(): Promise<IconCache> {
  const area = storageArea()
  try {
    if (area) {
      const items = await new Promise<Record<string, unknown>>(resolve => {
        area.get(CACHE_KEY, resolve)
      })
      return normalizeCache(items?.[CACHE_KEY])
    }
    const scope = globalThis as unknown as {
      localStorage?: { getItem(key: string): string | null }
    }
    const raw = scope.localStorage?.getItem(CACHE_KEY)
    return raw ? normalizeCache(JSON.parse(raw)) : {}
  } catch {
    return {}
  }
}

async function writeCache(next: IconCache): Promise<void> {
  // chrome.storage 用 base::Value 序列化，先过一遍 JSON 剥掉响应式包装
  const plain = JSON.parse(JSON.stringify(next)) as IconCache
  const area = storageArea()
  try {
    if (area) {
      await new Promise<void>(resolve => {
        area.set({ [CACHE_KEY]: plain }, () => resolve())
      })
      return
    }
    const scope = globalThis as unknown as {
      localStorage?: { setItem(key: string, value: string): void }
    }
    scope.localStorage?.setItem(CACHE_KEY, JSON.stringify(plain))
  } catch {
    /* 配额不足时静默失败，不影响当前会话显示 */
  }
}

function ensureCache(): Promise<IconCache> {
  if (cache) return Promise.resolve(cache)
  if (!loading) {
    loading = readCache().then(value => {
      cache = value
      loading = null
      return value
    })
  }
  return loading
}

/** 同步读内存缓存：undefined = 没缓存，null = 最近抓失败，string = 可用 data URL */
export function peekIcon(url: string): string | null | undefined {
  if (!cache) return undefined
  const entry = cache[url]
  if (!entry) return undefined
  if ('dataUrl' in entry) return entry.dataUrl
  return Date.now() - entry.updatedAt < FAIL_TTL_MS ? null : undefined
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

async function download(url: string): Promise<string> {
  const response = await fetch(url, { credentials: 'omit', cache: 'force-cache' })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const blob = await response.blob()
  if (!blob.type.startsWith('image/')) throw new Error('not an image')
  if (blob.size > MAX_ICON_BYTES) throw new Error('icon too large')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return `data:${blob.type};base64,${bytesToBase64(bytes)}`
}

async function setEntry(url: string, entry: IconEntry): Promise<void> {
  await ensureCache()
  if (!cache) return
  cache[url] = entry
  void writeCache(cache)
}

/**
 * 取图标：命中缓存直接返回（不发请求）；未命中才抓一次并落盘。
 * 失败按 TTL 负缓存，同一 URL 的并发调用共用一次请求。
 */
export async function resolveIcon(url: string): Promise<string | null> {
  if (!url) return null
  const peeked = peekIcon(url)
  if (peeked !== undefined) return peeked ?? null

  const ongoing = inflight.get(url)
  if (ongoing) return ongoing

  const task = (async () => {
    await ensureCache()
    // 缓存加载完再复查一次，避免启动时多个组件各抓一遍
    const cached = peekIcon(url)
    if (cached !== undefined) return cached ?? null
    try {
      const dataUrl = await download(url)
      await setEntry(url, { dataUrl, updatedAt: Date.now() })
      return dataUrl
    } catch {
      await setEntry(url, { failed: true, updatedAt: Date.now() })
      return null
    } finally {
      inflight.delete(url)
    }
  })()
  inflight.set(url, task)
  return task
}

/** 主动刷新：清掉旧条目后强制重抓一次 */
export async function refreshIcon(url: string): Promise<string | null> {
  await ensureCache()
  if (cache) delete cache[url]
  try {
    const dataUrl = await download(url)
    await setEntry(url, { dataUrl, updatedAt: Date.now() })
    return dataUrl
  } catch {
    await setEntry(url, { failed: true, updatedAt: Date.now() })
    return null
  }
}
