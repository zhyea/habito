/**
 * 后台冒烟：用 mock 的 chrome API 真跑 dist/background.js，
 * 验证「到点 → 发通知 → 点按钮 +1 → 写入主状态」这条链路，
 * 以及未到点不发、短间隔补发、达标不提醒、同一时刻不重复提醒。
 *
 * 时钟固定在 2026-12-30 08:54:30（本地时间），测试里手动推进：
 * 避开真实时间每天最后几分钟跨日导致提醒点被丢弃的不稳定问题。
 * 用法：npm run verify（需先 npm run build）
 */
import { resolve } from 'node:path'
import { dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const WORKER = resolve(ROOT, 'dist/background.js')

const STATE_KEY = 'habito:state:v1'
const BUMPS_KEY = 'habito:bumps:v1'
const LOG_KEY = 'habito:remind-log:v1'

const failures = []
const checks = []
function check(name, condition, detail = '') {
  checks.push({ name, ok: !!condition, detail })
  if (!condition) failures.push(`${name}${detail ? ` → ${detail}` : ''}`)
}

/* ---------------- 时间基准（固定时钟，可手动推进） ---------------- */

const RealDate = Date
const BASE = new RealDate(2026, 11, 30, 8, 54, 30).getTime()
let clock = BASE
class FixedDate extends RealDate {
  constructor(...args) {
    if (args.length) super(...args)
    else super(clock)
  }
  static now() {
    return clock
  }
}
globalThis.Date = FixedDate
const advanceTo = (hour, minute, second = 0) => {
  clock = new RealDate(2026, 11, 30, hour, minute, second).getTime()
}

const pad = n => `${n}`.padStart(2, '0')
const now = new Date()
const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

const LEAD = 5
const GOAL = 2
const habitId = 'habit-drink'
const planned = '09:00' // 提前 5 分钟 → 提醒点 08:55

/* ---------------- mock chrome ---------------- */

const store = new Map()
const calls = { alarms: [], notifications: [], cleared: [], tabs: [] }
const listeners = { alarm: null, button: null, clicked: null }

globalThis.chrome = {
  storage: {
    // 同时支持 Promise 风格（后台自己的日志读写）与回调风格（lib/storage 的 loadState）
    local: {
      get(key, callback) {
        const items = store.has(key) ? { [key]: store.get(key) } : {}
        if (typeof callback === 'function') {
          setTimeout(() => callback(items), 0)
          return
        }
        return Promise.resolve(items)
      },
      set(items, callback) {
        for (const [key, value] of Object.entries(items)) store.set(key, value)
        if (typeof callback === 'function') {
          setTimeout(() => callback(), 0)
          return
        }
        return Promise.resolve()
      },
    },
    onChanged: { addListener: () => {} },
  },
  alarms: {
    onAlarm: { addListener: fn => (listeners.alarm = fn) },
    get: async () => undefined,
    create: (name, info) => calls.alarms.push({ name, ...info }),
    clear: async () => true,
  },
  notifications: {
    create: async (id, options) => calls.notifications.push({ id, options }),
    clear: async id => calls.cleared.push(id),
    onClicked: { addListener: fn => (listeners.clicked = fn) },
    onButtonClicked: { addListener: fn => (listeners.button = fn) },
  },
  runtime: {
    getURL: path => `chrome-extension://habito/${path}`,
    onInstalled: { addListener: () => {} },
    onStartup: { addListener: () => {} },
  },
  tabs: { create: async options => calls.tabs.push(options) },
}

store.set(STATE_KEY, {
  habits: [
    {
      id: habitId,
      name: '喝水',
      color: '#4f7cff',
      goal: GOAL,
      createdAt: todayKey,
      reminder: { enabled: true, times: [planned], leadMinutes: LEAD },
    },
    {
      id: 'habit-off',
      name: '未启用',
      color: '#12b886',
      goal: 1,
      createdAt: todayKey,
      reminder: { enabled: false, times: [planned], leadMinutes: LEAD },
    },
  ],
  records: {},
  settings: {
    locale: 'zh-CN',
    reminder: { enabled: true, windowStart: '00:00', windowEnd: '23:59' },
  },
})

const settle = () => new Promise(done => setTimeout(done, 30))

await import(pathToFileURL(WORKER).href)
await settle()

/* ---------------- 断言 ---------------- */

check(
  '后台加载后按开关创建了 tick alarm',
  calls.alarms.some(a => a.name === 'habito:tick' && a.periodInMinutes === 1),
  JSON.stringify(calls.alarms),
)
check('注册了 alarm / 通知按钮 / 通知点击 监听', !!listeners.alarm && !!listeners.button && !!listeners.clicked)

/* 08:54 未到 08:55：不发通知，但记下本次 tick 时间 */
listeners.alarm({ name: 'habito:tick' })
await settle()
check('未到点不发通知', calls.notifications.length === 0, String(calls.notifications.length))
const logAfterFirst = store.get(LOG_KEY)
check('tick 记录上次检查时间', logAfterFirst?.lastMinute === 534 && logAfterFirst?.lastDate === todayKey, JSON.stringify(logAfterFirst))

/* 08:56 才被唤醒（模拟 08:54:59 后休眠/延迟）：15 分钟容忍窗口内补发 08:55 的提醒 */
advanceTo(8, 56)
listeners.alarm({ name: 'habito:tick' })
await settle()

check('延迟唤醒在容忍窗口内补发 1 条通知', calls.notifications.length === 1, String(calls.notifications.length))

const first = calls.notifications[0]
check('通知 id 带日期与习惯', !!first && first.id.startsWith(`habito:${todayKey}:${habitId}:`), first?.id)
check('通知标题用习惯名', first?.options.title === '该喝水了', first?.options.title)
check('通知正文带计划时刻与进度', /刚?计划|计划/.test(first?.options.message ?? '') && (first?.options.message ?? '').includes('0/2'), first?.options.message)
check('通知带「完成 +1」按钮', first?.options.buttons?.[0]?.title === '完成 +1', JSON.stringify(first?.options.buttons))
check('未启用的习惯不发通知', calls.notifications.every(n => !n.id.includes('habit-off')))

listeners.alarm({ name: 'habito:tick' })
await settle()
check('同一时刻不重复提醒', calls.notifications.length === 1, String(calls.notifications.length))

if (first) {
  listeners.button(first.id, 0)
  await settle()
  const afterClick = store.get(STATE_KEY)
  check('点按钮把 +1 直接写入主状态（经幂等 op）', afterClick?.records?.[todayKey]?.[habitId] === 1, JSON.stringify(afterClick?.records))
  check('op 去重表记录了这次通知 id', Array.isArray(afterClick?.appliedOps) && afterClick.appliedOps.includes(`notify:${first.id}`), JSON.stringify(afterClick?.appliedOps))
  check('点按钮后清掉通知', calls.cleared.includes(first.id))

  /* 重复点击同一通知只生效一次 */
  listeners.button(first.id, 0)
  await settle()
  check('重复点击同一通知只加一次', store.get(STATE_KEY)?.records?.[todayKey]?.[habitId] === 1, JSON.stringify(store.get(STATE_KEY)?.records))

  listeners.clicked(first.id)
  await settle()
  check('点通知本体打开新标签页', calls.tabs[0]?.url === 'chrome-extension://habito/newtab.html', JSON.stringify(calls.tabs))
} else {
  check('缺少通知时不执行后续按钮断言（前面已判失败）', false, '无通知')
}

/* 达标后即使清掉去重日志也不该再提醒 */
store.delete(LOG_KEY)
const reached = store.get(STATE_KEY)
reached.records = { ...(reached.records ?? {}), [todayKey]: { [habitId]: GOAL } }
store.set(STATE_KEY, reached)
listeners.alarm({ name: 'habito:tick' })
await settle()
check('达标后不再提醒', calls.notifications.length === 1, String(calls.notifications.length))

/* 暂停提醒 */
store.set(STATE_KEY, {
  ...store.get(STATE_KEY),
  settings: { locale: 'zh-CN', reminder: { enabled: false, windowStart: '00:00', windowEnd: '23:59' } },
})
store.delete(LOG_KEY)
listeners.alarm({ name: 'habito:tick' })
await settle()
check('总开关关闭后不再提醒', calls.notifications.length === 1, String(calls.notifications.length))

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
