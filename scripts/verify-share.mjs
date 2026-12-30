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
const heat = await load('src/lib/heat.ts', 'heat.mjs')
const { computeStats, shareRange, shareFileName, monthRange, statsRange, SHARE_WEEKS } = share
const { sumBetween } = heat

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

/* ---- 统计区间口径（报告 #14）：三条记录：去年末 / 当天 / 次日 ---- */
{
  const day = new Date(2026, 11, 30) // 2026-12-30，周一起始
  const recs = {
    '2025-12-31': { read: 4 },
    '2026-12-30': { read: 1 },
    '2026-12-31': { read: 8 }, // 未来记录：导入或系统日期回拨
  }
  const compact = statsRange(day, 1, false)
  const full = statsRange(day, 1, true)
  check('紧凑视图区间 = 近 53 周且截至今天', compact.startKey === '2025-12-29' && compact.endKey === '2026-12-30', JSON.stringify(compact))
  check('整页视图区间 = 近 12 个自然月且截至今天', full.startKey === '2026-01-01' && full.endKey === '2026-12-30', JSON.stringify(full))
  const compactStats = computeStats([read], recs, compact.startKey, compact.endKey)
  check('紧凑视图：合计 4+1，剔除未来 8', compactStats.total === 5, String(compactStats.total))
  check('紧凑视图：合计与热力图同口径', sumBetween([read], recs, compact.startKey, compact.endKey) === compactStats.total)
  const fullStats = computeStats([read], recs, full.startKey, full.endKey)
  check('整页视图：仅当天 1，去年末与未来都不计入', fullStats.total === 1, String(fullStats.total))
  check('整页视图：合计与月历同口径', sumBetween([read], recs, full.startKey, full.endKey) === fullStats.total)
  check('monthRange 起点是自然月 1 号', monthRange(day, 12).startKey === '2026-01-01', monthRange(day, 12).startKey)
  check('整页视图不包含未来记录', computeStats([read], recs, full.startKey, full.endKey).activeDays === 1)
  check('紧凑视图不包含未来记录', computeStats([read], recs, compact.startKey, compact.endKey).activeDays === 2)
}

/* ---- 分享卡 RTL 排版（报告 #18）：标题与习惯列表不再重叠 ---- */
{
  const card = await load('src/lib/share-card.ts', 'share-card.mjs')
  const { drawShareCard } = card
  const draw = rtl => {
    const texts = []
    const gradient = { addColorStop() {} }
    const ctx = {
      save() {}, restore() {}, fillRect() {}, fill() {}, beginPath() {}, moveTo() {},
      lineTo() {}, arcTo() {}, arc() {}, closePath() {}, stroke() {},
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      measureText: text => ({ width: String(text).length * 12 }),
      fillText(text, x, y) { texts.push({ text: String(text), x, y, align: this.textAlign }) },
      globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'left', textBaseline: 'alphabetic',
    }
    drawShareCard(ctx, {
      habits: [habit('read'), habit('move')], records: {}, today: new Date(2026, 11, 10), weekStart: 1,
      values: { total: '0', activeDays: '0', longestStreak: '0' },
      labels: { title: 'TITLE', subtitle: 'SUB', footer: 'FOOT', less: 'L', more: 'M', total: 't', activeDays: 'a', longestStreak: 'l' },
      monthShort: () => 'M', weekdayTiny: () => 'W', rtl,
    })
    return texts
  }
  const rtl = draw(true)
  const rtlTitle = rtl.find(t => t.text === 'TITLE')
  const rtlHabits = rtl.filter(t => t.text === 'read' || t.text === 'move')
  check('RTL 标题贴右对齐', rtlTitle?.x === card.CARD_WIDTH - 36 - 48, JSON.stringify(rtlTitle))
  check('RTL 习惯列表移到左侧不与标题重叠', rtlHabits.length === 2 && rtlHabits.every(t => t.x < card.CARD_WIDTH / 2), JSON.stringify(rtlHabits))
  const ltr = draw(false)
  const ltrTitle = ltr.find(t => t.text === 'TITLE')
  const ltrHabits = ltr.filter(t => t.text === 'read' || t.text === 'move')
  check('LTR 标题贴左、习惯列表在右侧', ltrTitle?.x === 36 + 48 && ltrHabits.every(t => t.x > card.CARD_WIDTH / 2), JSON.stringify([ltrTitle, ltrHabits]))
}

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
