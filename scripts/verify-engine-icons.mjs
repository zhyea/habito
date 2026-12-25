/**
 * 图标缓存行为断言：mock chrome.storage 与 fetch，证明「抓一次、之后只读本地」。
 * 用法：npm run verify
 */
import { build } from 'esbuild'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = resolve(ROOT, 'node_modules/.cache/habito-verify-icons')

const failures = []
const checks = []

function check(name, condition, detail = '') {
  checks.push({ name, ok: !!condition, detail })
  if (!condition) failures.push(`${name}${detail ? ` → ${detail}` : ''}`)
}

mkdirSync(CACHE, { recursive: true })

async function load(outfile) {
  const out = resolve(CACHE, outfile)
  await build({
    entryPoints: [resolve(ROOT, 'src/lib/engine-icons.ts')],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outfile: out,
    logLevel: 'silent',
  })
  return import(`${pathToFileURL(out).href}?t=${Date.now()}`)
}

/* ---- mock 扩展存储 ---- */
const stored = {}
globalThis.chrome = {
  storage: {
    local: {
      get(keys, cb) {
        cb({ [keys]: stored[keys] })
      },
      set(items, cb) {
        Object.assign(stored, items)
        cb()
      },
    },
  },
}

/* ---- mock 网络 ---- */
const calls = []
let failNext = false
globalThis.fetch = async url => {
  calls.push(url)
  if (failNext) {
    failNext = false
    return { ok: false, status: 404 }
  }
  return {
    ok: true,
    blob: async () => ({
      type: 'image/x-icon',
      size: 8,
      arrayBuffer: async () => new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer,
    }),
  }
}

const { peekIcon, resolveIcon, refreshIcon } = await load('icons.mjs')

/* ---- 抓一次，之后只读缓存 ---- */
const urlA = 'https://a.test/favicon.ico'
const first = await resolveIcon(urlA)
check('首次抓取得到 data URL', typeof first === 'string' && first.startsWith('data:image/x-icon;base64,'), String(first))
check('首次抓取发出 1 次请求', calls.filter(u => u === urlA).length === 1, String(calls.length))
check('同步读缓存命中', peekIcon(urlA) === first)

const second = await resolveIcon(urlA)
check('第二次直接返回缓存', second === first)
check('第二次没有再发请求', calls.filter(u => u === urlA).length === 1, String(calls.length))

/* ---- 并发去重 ---- */
const urlB = 'https://b.test/favicon.ico'
const pair = await Promise.all([resolveIcon(urlB), resolveIcon(urlB)])
check('并发调用共用一次请求', calls.filter(u => u === urlB).length === 1 && pair[0] === pair[1], String(calls.length))

/* ---- 失败负缓存 ---- */
const urlC = 'https://c.test/favicon.ico'
failNext = true
const failedFirst = await resolveIcon(urlC)
const beforeRetry = calls.filter(u => u === urlC).length
const failedSecond = await resolveIcon(urlC)
check('抓取失败返回 null', failedFirst === null && failedSecond === null)
check('失败后不再反复重试', calls.filter(u => u === urlC).length === beforeRetry, String(calls.length))

failNext = true
const refreshed = await refreshIcon(urlC)
check('主动刷新会重抓', refreshed === null && calls.filter(u => u === urlC).length === beforeRetry + 1, String(calls.length))

/* ---- 落盘后重新加载仍命中 ---- */
const persisted = stored['habito:engine-icons:v1']
check('缓存已写入扩展存储', !!persisted && !!persisted[urlA]?.dataUrl, JSON.stringify(persisted)?.slice(0, 120))
const countBeforeReload = calls.length
const reloaded = await load('icons-reload.mjs')
const fromDisk = await reloaded.resolveIcon(urlA)
check('重新加载后命中磁盘缓存', fromDisk === first && calls.length === countBeforeReload, String(calls.length - countBeforeReload))

rmSync(CACHE, { recursive: true, force: true })

const width = Math.max(...checks.map(item => item.name.length))
checks.forEach(item => {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name.padEnd(width)}  ${item.detail}`)
})
console.log(`\n${checks.filter(c => c.ok).length}/${checks.length} 项通过`)

if (failures.length) {
  console.error('\n失败项：')
  failures.forEach(item => console.error(`  - ${item}`))
  process.exit(1)
}
