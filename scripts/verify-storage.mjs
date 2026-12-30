/**
 * 存储层的断言：验证「写进 chrome.storage 的数据必须是纯 JSON」这件事。
 *
 * 背景（真扩展环境实测到的 bug）：chrome.storage.local 用 base::Value 序列化入参，
 * 而 `v8::Value::IsArray()` 对 Proxy 返回 false —— 直接把 Vue 的 reactive 数组交进去，
 * 会被写成 `{"0":…,"1":…}` 并丢掉 length；读回来 Array.isArray 为 false，
 * 初始化逻辑就当成「没有存档」重新播种，把用户设置整份覆盖。
 *
 * 这里的 mock 忠实复刻了 Chrome 的序列化语义（Proxy → 对象、null 被丢弃），
 * 因此反向探针能稳定复现该退化，正向断言则保证修复后不会再出现。
 *
 * 用法：npm run verify（build 之后）
 */
import { build } from 'esbuild'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { types } from 'node:util'
import { reactive } from 'vue'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = resolve(ROOT, 'node_modules/.cache/habito-verify')
const KEY = 'habito:state:v1'

const failures = []
const checks = []

function check(name, condition, detail = '') {
  checks.push({ name, ok: !!condition, detail })
  if (!condition) failures.push(`${name}${detail ? ` → ${detail}` : ''}`)
}

/** 模拟 Chrome 侧 base::Value 的转换：Proxy 不被认作数组，null 值被丢弃 */
function chromeClone(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') return value
  if (seen.has(value)) return undefined
  seen.add(value)

  const out = types.isProxy(value) ? {} : Array.isArray(value) ? [] : {}
  for (const key of Object.keys(value)) {
    const cloned = chromeClone(value[key], seen)
    if (cloned === undefined || cloned === null) continue
    if (Array.isArray(out)) out.push(cloned)
    else out[key] = cloned
  }
  return out
}

/* ---------------- mock chrome.storage.local ---------------- */

const disk = new Map()
const captures = []
/** 故障注入开关：模拟 Chrome 回调失败（runtime.lastError） */
const failure = { read: false, write: false }

globalThis.chrome = {
  runtime: { lastError: undefined },
  storage: {
    local: {
      get(key, callback) {
        const items = {}
        if (disk.has(key)) {
          const raw = disk.get(key)
          try {
            items[key] = JSON.parse(raw)
          } catch {
            // 模拟被写坏的存档：原样把非 JSON 字符串交给上层
            items[key] = raw
          }
        }
        setTimeout(() => {
          if (failure.read) chrome.runtime.lastError = { message: 'mock read failed' }
          callback(failure.read ? undefined : items)
          chrome.runtime.lastError = undefined
        }, 1)
      },
      set(items, callback) {
        if (failure.write) {
          setTimeout(() => {
            chrome.runtime.lastError = { message: 'mock write failed' }
            callback?.()
            chrome.runtime.lastError = undefined
          }, 1)
          return
        }
        captures.push(items)
        for (const [name, value] of Object.entries(items)) {
          disk.set(name, JSON.stringify(chromeClone(value)))
        }
        setTimeout(() => callback?.(), 1)
      },
    },
  },
}

mkdirSync(CACHE, { recursive: true })

async function load(entry, outfile) {
  const out = resolve(CACHE, outfile)
  await build({
    entryPoints: [resolve(ROOT, entry)],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outfile: out,
    logLevel: 'silent',
  })
  return import(`${pathToFileURL(out).href}?t=${Date.now()}`)
}

const storage = await load('src/lib/storage.ts', 'storage.mjs')
const { loadState, saveState, toPlain, reviveArray } = storage

function habit(id) {
  return {
    id,
    name: id,
    color: '#4f7cff',
    goal: 2,
    createdAt: '2026-12-08',
    reminder: { enabled: true, times: ['09:00', '13:00'], leadMinutes: 5 },
  }
}

/* ---------------- 反向探针：直接写代理数组会写坏 ---------------- */

const seed = reactive({
  habits: [habit('h1'), habit('h2')],
  records: { '2026-12-08': { h1: 2 } },
  settings: { theme: 'dark', activeHabitId: null },
})

disk.clear()
await new Promise(resolveSet => chrome.storage.local.set({ [KEY]: seed }, resolveSet))
const rawStored = JSON.parse(disk.get(KEY))
check('反向探针：代理数组会被 Chrome 写成数字键对象', !Array.isArray(rawStored.habits), JSON.stringify(rawStored.habits).slice(0, 40))
check('反向探针：代理数组会丢掉 times 的数组语义', !Array.isArray(rawStored.habits['0']?.reminder?.times ?? null))

/* ---------------- 正向：saveState 落盘必须是纯 JSON ---------------- */

disk.clear()
captures.length = 0
await saveState(seed)

const captured = captures.at(-1)?.[KEY]
check('saveState 交给 chrome 的 habits 不再是 Proxy', captured && !types.isProxy(captured.habits))
check('saveState 交给 chrome 的 settings 不再是 Proxy', captured && !types.isProxy(captured.settings))
check('saveState 的 habits 仍是真数组', Array.isArray(captured?.habits), Object.prototype.toString.call(captured?.habits))

const roundTrip = (await loadState()).state
check('落盘后重新读取：habits 保持数组', Array.isArray(roundTrip?.habits), roundTrip ? Object.prototype.toString.call(roundTrip.habits) : 'null')
check('落盘后重新读取：习惯数量不丢', roundTrip?.habits.length === 2, String(roundTrip?.habits.length))
check('落盘后重新读取：提醒时刻数组不丢', Array.isArray(roundTrip?.habits[0]?.reminder?.times))
check('落盘后重新读取：提醒时刻内容一致', (roundTrip?.habits[0]?.reminder?.times ?? []).join(',') === '09:00,13:00')
check('落盘后重新读取：设置里的主题保住了', roundTrip?.settings.theme === 'dark', String(roundTrip?.settings.theme))

/* ---------------- 保存结果：失败必须如实返回 ---------------- */

disk.clear()
const savedOk = await saveState(seed)
check('saveState 成功时返回 ok', savedOk.ok === true, JSON.stringify(savedOk))
failure.write = true
const savedFail = await saveState(seed)
failure.write = false
check('saveState 写失败时返回 ok=false', savedFail.ok === false && !!savedFail.error, JSON.stringify(savedFail))

/* ---------------- 深拷贝：写入后改动内存不再影响存档 ---------------- */

seed.settings.theme = 'light'
const stillDark = (await loadState()).state
check('存档是快照，不跟随内存后续修改', stillDark?.settings.theme === 'dark', String(stillDark?.settings.theme))
seed.settings.theme = 'dark'

/* ---------------- 兼容旧数据：数字键对象还原成数组 ---------------- */

disk.clear()
disk.set(
  KEY,
  JSON.stringify({
    habits: { '0': { ...habit('old-1'), reminder: { enabled: true, times: { '0': '09:00' }, leadMinutes: 0 } }, '1': habit('old-2') },
    records: { '2026-12-07': { 'old-1': 1 } },
    settings: { theme: 'dark', background: { kind: 'preset' } },
  }),
)
const legacy = (await loadState()).state
check('旧数据：数字键 habits 被还原成数组', Array.isArray(legacy?.habits), legacy ? Object.prototype.toString.call(legacy.habits) : 'null')
check('旧数据：还原顺序按数字键', legacy?.habits.map(h => h.id).join(',') === 'old-1,old-2', JSON.stringify(legacy?.habits.map(h => h.id)))
check('旧数据：设置未被丢弃', legacy?.settings.theme === 'dark', String(legacy?.settings.theme))
check('旧数据：records 原样保留', legacy?.records['2026-12-07']?.['old-1'] === 1)

/* ---------------- 边界：四态必须区分（读取失败 ≠ 空存档） ---------------- */

disk.clear()
const missing = await loadState()
check('没有存档时状态为 empty（唯一允许播种的分支）', missing.status === 'empty', missing.status)

disk.clear()
disk.set(KEY, JSON.stringify({ habits: [{ id: 'x', name: 'x', color: '#4f7cff', goal: 1, createdAt: '2026-12-08' }], records: { '2026-12-08': { x: 1 } } }))
const partial = await loadState()
check('缺 settings 但有习惯/记录：状态为 partial 且保留数据', partial.status === 'partial' && partial.state?.habits[0]?.id === 'x' && partial.state?.records['2026-12-08']?.x === 1, partial.status)

disk.clear()
disk.set(KEY, '"not-an-object"')
const notObject = await loadState()
check('非对象的存档判为 invalid', notObject.status === 'invalid', notObject.status)

disk.clear()
disk.set(KEY, '{broken json')
const broken = await loadState()
check('JSON 损坏判为 invalid 且保留原文', broken.status === 'invalid' && typeof broken.raw === 'string', broken.status)

disk.clear()
disk.set(KEY, JSON.stringify({ habits: [null], records: {}, settings: {} }))
const nullHabit = await loadState()
check('habits 含 null 判为 invalid（不得当成空数组播种）', nullHabit.status === 'invalid', nullHabit.status)

disk.clear()
disk.set(KEY, JSON.stringify({ habits: [habit('x')], records: [], settings: {} }))
const arrayRecords = await loadState()
check('records 为数组判为 invalid', arrayRecords.status === 'invalid', arrayRecords.status)

disk.clear()
disk.set(KEY, JSON.stringify({ habits: [habit('x')], records: {}, settings: {} }))
failure.read = true
const readFail = await loadState()
failure.read = false
check('回调 lastError 判为 error（不得当成空存档）', readFail.status === 'error' && !!readFail.message, readFail.status)

check('reviveArray 透传真数组', reviveArray([1, 2]).length === 2)
check('reviveArray 忽略非数字键', reviveArray({ a: 1 }).length === 0)
check('reviveArray 处理 null', reviveArray(null).length === 0)
check('toPlain 保留 null 之外的结构', JSON.stringify(toPlain({ a: [1], b: null })) === '{"a":[1],"b":null}')

/* ---------------- 大背景图拆分存储 ---------------- */

disk.clear()
captures.length = 0
const bigImage = 'data:image/png;base64,' + 'A'.repeat(20000)
const withImage = {
  habits: [habit('h1')],
  records: {},
  settings: {
    background: { kind: 'image', imageUrl: bigImage, presetId: 'aurora', color: '#101014', blur: 0, dim: 0.1 },
  },
}
const imgSaved = await saveState(withImage)
check('拆分存储：含大图的存档保存成功', imgSaved.ok === true, JSON.stringify(imgSaved))
const assetWrites = captures.filter(items => 'habito:asset:bg:v1' in items)
const stateWrites = captures.filter(items => KEY in items)
check('拆分存储：背景图写入独立资产键', assetWrites.length === 1 && assetWrites[0]['habito:asset:bg:v1'] === bigImage)
check('拆分存储：主存档不含 data URL', !JSON.stringify(stateWrites.at(-1)?.[KEY] ?? {}).includes('data:image'))
check('拆分存储：主存档体积与背景图无关', JSON.stringify(stateWrites.at(-1)?.[KEY] ?? {}).length < 2000, String(JSON.stringify(stateWrites.at(-1)?.[KEY] ?? {}).length))
const imgRound = await loadState()
check('拆分存储：读取时还原背景图', imgRound.status === 'ok' && imgRound.state?.settings.background.imageUrl === bigImage, imgRound.status)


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
