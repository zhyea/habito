/**
 * 提醒判定逻辑的断言：把纯函数用 esbuild 打成 ESM 再 import，
 * 不依赖浏览器、不依赖 chrome API，只验证「该不该提醒」这件事算得对。
 * 用法：npm run verify（build 之后）
 */
import { build } from 'esbuild'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = resolve(ROOT, 'node_modules/.cache/habito-verify')

const failures = []
const checks = []

function check(name, condition, detail = '') {
  checks.push({ name, ok: !!condition, detail })
  if (!condition) failures.push(`${name}${detail ? ` → ${detail}` : ''}`)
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

const reminder = await load('src/lib/reminder.ts', 'reminder.mjs')
const bumps = await load('src/lib/bumps.ts', 'bumps.mjs')

const { timeToMinutes, normalizeTime, inWindow, reminderPoints, dueReminders, dueRemindersSince, previewReminders, CATCH_UP_MINUTES } = reminder
const { applyBumps } = bumps

function habit(overrides = {}) {
  return {
    id: 'h1',
    name: '喝水',
    color: '#4f7cff',
    goal: 8,
    createdAt: '2026-12-08',
    reminder: { enabled: true, times: ['09:00', '13:00'], leadMinutes: 5 },
    ...overrides,
  }
}

/* ---- 时刻解析 ---- */
check('解析 09:05', timeToMinutes('09:05') === 545, String(timeToMinutes('09:05')))
check('解析 9:05（一位小时）', timeToMinutes('9:05') === 545)
check('拒绝 24:00', timeToMinutes('24:00') === null)
check('拒绝 12:60', timeToMinutes('12:60') === null)
check('规范化 7:00 → 07:00', normalizeTime('7:00') === '07:00', String(normalizeTime('7:00')))

/* ---- 作息时段 ---- */
check('时段内 10:00 ∈ 08:00–22:30', inWindow(600, 480, 1350) === true)
check('时段外 03:00 ∉ 08:00–22:30', inWindow(180, 480, 1350) === false)
check('跨夜 23:00 ∈ 22:00–06:00', inWindow(1380, 1320, 360) === true)
check('跨夜 10:00 ∉ 22:00–06:00', inWindow(600, 1320, 360) === false)
check('起止相同视为全天', inWindow(600, 480, 480) === true)

/* ---- 提前量换算 ---- */
const points = reminderPoints(habit())
check('两个时刻各生成一个提醒点', points.length === 2, String(points.length))
check('09:00 提前 5 分钟 → 08:55', points[0]?.remindAt === 535 && points[0]?.time === '09:00', JSON.stringify(points[0]))
check('13:00 提前 5 分钟 → 12:55', points[1]?.remindAt === 775, JSON.stringify(points[1]))
check('提醒点按时间升序', points.every((p, i) => i === 0 || points[i - 1].remindAt < p.remindAt))

const wrap = reminderPoints(habit({ reminder: { enabled: true, times: ['00:05'], leadMinutes: 10 } }))
check('提前量跨过 00:00 视为无效配置', wrap.length === 0, JSON.stringify(wrap))

const off = reminderPoints(habit({ reminder: { enabled: false, times: ['09:00'], leadMinutes: 5 } }))
check('未启用的习惯不产生提醒点', off.length === 0)

/* ---- 到点判定 ---- */
const at = (nowMinutes, done = 0) => dueReminders([habit()], nowMinutes, () => done)

check('08:55 未达标 → 提醒', at(535).length === 1)
check('08:54 未到点 → 不提醒', at(534).length === 0)
check('精确到分钟的 dueReminders 在 08:56 不命中（补发走 since）', at(536).length === 0)
check('08:55 已达标（8/8）→ 不提醒', at(535, 8).length === 0)
check('08:55 部分达标（7/8）→ 仍提醒', at(535, 7).length === 1)
check('12:55 命中第二个时刻', at(775).length === 1 && at(775)[0].time === '13:00')

const disabled = dueReminders(
  [habit({ reminder: { enabled: true, times: ['09:00'], leadMinutes: 0 } })],
  540,
  () => 0,
)
check('提前 0 分钟 → 整点提醒', disabled.length === 1 && disabled[0].remindAt === 540)

/* ---- 短间隔补发（报告 #11 / D1：容忍 ≤15 分钟） ---- */
const since = (from, to, done = 0, habits = [habit()]) =>
  dueRemindersSince(habits, from, to, () => done)

check('容忍窗口为 15 分钟', CATCH_UP_MINUTES === 15, String(CATCH_UP_MINUTES))
check('08:54 检查过、08:56 唤醒 → 补发 08:55', since(534, 536).length === 1 && since(534, 536)[0].remindAt === 535)
check('08:54:59 唤醒后 08:56 补发一次', since(534, 536).length === 1)
check('补发不重复已经覆盖的区间起点', since(535, 536).length === 0)
check('补发间隔恰好 15 分钟仍补发', since(536 - 15, 536).length === 1)
check('间隔超过 15 分钟且最近点在窗口内只补最近一个', since(500, 536).length === 1)
check('间隔超过 15 分钟且最近点已在窗口外 → 不补发', since(400, 560).length === 0)
check('首次 tick（无上次时间）只补 15 分钟内的最近一个', since(null, 536).length === 1)
check('首次 tick 在 10:00 不补发清晨的提醒', since(null, 600).length === 0)
check('补发同样遵守达标静默', since(534, 536, 8).length === 0)
const twoPoints = habit({ reminder: { enabled: true, times: ['09:00', '09:03'], leadMinutes: 5 } })
check('短间隔内多个提醒点都补发', since(534, 540, 0, [twoPoints]).length === 2)
check('长时间休眠后同一习惯只补最近一个', since(null, 540, 0, [twoPoints]).length === 1 && since(null, 540, 0, [twoPoints])[0].remindAt === 538)
check('时钟回拨（from > to）按无上次时间处理', since(600, 536).length === 1)

/* ---- 设置抽屉预览与后台同一判定 ---- */
const preview = (h, start = '08:00', end = '22:30') => previewReminders(h, start, end)
const early = preview(habit({ reminder: { enabled: true, times: ['08:00'], leadMinutes: 5 } }))
check('预览：08:00 提前 5 分钟落在生效时段外', early.length === 1 && early[0].status === 'out-of-window', JSON.stringify(early))
const cross = preview(habit({ reminder: { enabled: true, times: ['00:05'], leadMinutes: 10 } }))
check('预览：跨日无效被标出而不是消失', cross.length === 1 && cross[0].status === 'cross-day' && cross[0].remindAt === null, JSON.stringify(cross))
const broken = preview(habit(), '', '22:30')
check('预览：生效时段为空标为不完整', broken.length === 2 && broken.every(item => item.status === 'invalid-window'), JSON.stringify(broken))
const okPreview = preview(habit())
check('预览：正常提醒点与后台一致', okPreview.length === 2 && okPreview.every(item => item.status === 'ok'))
check('预览：跨夜时段下的点仍按后台判定', preview(habit({ reminder: { enabled: true, times: ['23:50'], leadMinutes: 5 } }), '22:00', '06:00')[0].status === 'ok')

/* ---- 通知按钮的增量桶 ---- */
const records = { '2026-12-08': { h1: 2 } }
const applied = applyBumps(records, { date: '2026-12-08', counts: { h1: 3 } })
check('增量累加到当天记录', records['2026-12-08'].h1 === 5, JSON.stringify(records))
check('返回实际累加次数', applied === 3, String(applied))

const capped = { '2026-12-08': { h1: 98 } }
applyBumps(capped, { date: '2026-12-08', counts: { h1: 5 } })
check('增量封顶 99', capped['2026-12-08'].h1 === 99, String(capped['2026-12-08'].h1))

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
