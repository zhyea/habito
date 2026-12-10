/**
 * 分享卡片统计的断言：把纯函数打成 ESM 再 import。
 * 不碰 Canvas、不碰浏览器——这里只保证「卡片上写的那几个数字算得对」。
 * 用法：npm run verify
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

const share = await load('src/lib/share.ts', 'share.mjs')
const { computeStats, shareRange, shareFileName, SHARE_WEEKS } = share

function habit(id, goal = 1) {
  return {
    id,
    name: id,
    color: '#4f7cff',
    goal,
    createdAt: '2026-01-01',
    reminder: { enabled: false, times: [], leadMinutes: 0 },
  }
}

const read = habit('read')
const move = habit('move')

/* ---- 基本统计 ---- */
const records = {
  '2026-11-30': { read: 9 }, // 区间外，必须被排除
  '2026-12-01': { read: 2, move: 1 },
  '2026-12-02': { read: 1 },
  '2026-12-03': {}, // 空对象 = 当天没打卡
  '2026-12-04': { read: 3 },
  '2026-12-05': { move: 4, ghost: 7 }, // ghost 不是参与统计的习惯
}

const both = computeStats([read, move], records, '2026-12-01', '2026-12-05')
check('区间总迭代 = 2+1+1+3+4', both.total === 11, String(both.total))
check('区间外记录不计入', both.total !== 20 && !JSON.stringify(both).includes('9'), JSON.stringify(both))
check('活跃天数 = 4（12-03 空）', both.activeDays === 4, String(both.activeDays))
check('最长连续 = 2（12-03 断开）', both.longestStreak === 2, String(both.longestStreak))
check('单日峰值 = 4', both.bestDay === 4, String(both.bestDay))
check('区间天数 = 5（含首尾）', both.days === 5, String(both.days))

/* ---- 只统计被传入的习惯 ---- */
const onlyRead = computeStats([read], records, '2026-12-01', '2026-12-05')
check('筛选单习惯后总迭代 = 6', onlyRead.total === 6, String(onlyRead.total))
check('筛选单习惯后活跃天数 = 3', onlyRead.activeDays === 3, String(onlyRead.activeDays))
check('未知习惯 id 不计入', onlyRead.total === 6, String(onlyRead.total))
check('筛选单习惯后峰值 = 3', onlyRead.bestDay === 3, String(onlyRead.bestDay))

/* ---- 边界 ---- */
const empty = computeStats([read, move], {}, '2026-12-01', '2026-12-05')
check('空记录：总迭代 0', empty.total === 0)
check('空记录：最长连续 0', empty.longestStreak === 0)
check('空记录：区间天数仍为 5', empty.days === 5, String(empty.days))

const reversed = computeStats([read], records, '2026-12-05', '2026-12-01')
check('起止倒置 → 全 0', reversed.days === 0 && reversed.total === 0, JSON.stringify(reversed))

const bad = computeStats([read], records, 'oops', '2026-12-05')
check('非法起点 → 全 0', bad.days === 0 && bad.total === 0, JSON.stringify(bad))

const single = computeStats([read], records, '2026-12-01', '2026-12-01')
check('单日区间只统计当天', single.total === 2 && single.days === 1, JSON.stringify(single))

/* ---- 热力图区间 ---- */
const today = new Date(2026, 11, 10) // 2026-12-10，周四
const monday = shareRange(today, 1)
check('周数为 53', monday.weeks.length === SHARE_WEEKS, String(monday.weeks.length))
check('本周起始为周一时 key 落在周一', monday.startKey === '2025-12-08', monday.startKey)
check('endKey 截到今天而不是本周日', monday.endKey === '2026-12-10', monday.endKey)
check('startKey 早于 endKey', monday.startKey < monday.endKey)

const sunday = shareRange(today, 0)
const sundayStart = new Date(`${sunday.startKey}T00:00:00`)
check('周日为周起始时 startKey 是周日', sundayStart.getDay() === 0, sunday.startKey)

/* ---- 文件名 ---- */
check('文件名带日期', shareFileName('2026-12-10') === 'habito-2026-12-10.png', shareFileName('2026-12-10'))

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
