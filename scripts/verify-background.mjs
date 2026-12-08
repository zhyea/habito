/**
 * 后台冒烟：用 mock 的 chrome API 真跑 dist/background.js，
 * 验证「到点 → 发通知 → 点按钮 +1 → 写增量桶」这条链路，
 * 以及达标不提醒、同一时刻不重复提醒。
 *
 * 时间不造假：按当前系统时间构造习惯时刻表，使 remindAt 恰好落在当前分钟。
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

/* ---------------- 时间基准 ---------------- */

const pad = n => `${n}`.padStart(2, '0')
const now = new Date()
const nowMinutes = now.getHours() * 60 + now.getMinutes()
const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
const toTime = total => `${pad(Math.floor((total % 1440) / 60))}:${pad(total % 60)}`

const LEAD = 5
const GOAL = 2
const habitId = 'habit-drink'
const planned = toTime(nowMinutes + LEAD) // 提前 5 分钟提醒 → 提醒点正好是当前分钟

/* ---------------- mock chrome ---------------- */

const store = new Map()
const calls = { alarms: [], notifications: [], cleared: [], tabs: [] }
const listeners = { alarm: null, button: null, clicked: null }

globalThis.chrome = {
  storage: {
    local: {
      get: async key => ({ [key]: store.get(key) }),
      set: async items => {
        for (const [key, value] of Object.entries(items)) store.set(key, value)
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

listeners.alarm({ name: 'habito:tick' })
await settle()

check('到点发出 1 条通知', calls.notifications.length === 1, String(calls.notifications.length))

const first = calls.notifications[0]
check('通知 id 带日期与习惯', !!first && first.id.startsWith(`habito:${todayKey}:${habitId}:`), first?.id)
check('通知标题用习惯名', first?.options.title === '该喝水了', first?.options.title)
check('通知正文带计划时刻与进度', /刚?计划|计划/.test(first?.options.message ?? '') && (first?.options.message ?? '').includes('0/2'), first?.options.message)
check('通知带「完成 +1」按钮', first?.options.buttons?.[0]?.title === '完成 +1', JSON.stringify(first?.options.buttons))
check('未启用的习惯不发通知', calls.notifications.every(n => !n.id.includes('habit-off')))

listeners.alarm({ name: 'habito:tick' })
await settle()
check('同一时刻不重复提醒', calls.notifications.length === 1, String(calls.notifications.length))

listeners.button(first.id, 0)
await settle()
const bumps = store.get(BUMPS_KEY)
check('点按钮写入增量桶', bumps?.counts?.[habitId] === 1, JSON.stringify(bumps))
check('点按钮后清掉通知', calls.cleared.includes(first.id))
check('点按钮不直接改主状态', (store.get(STATE_KEY).records ?? {})[todayKey] === undefined)

listeners.clicked(first.id)
await settle()
check('点通知本体打开新标签页', calls.tabs[0]?.url === 'chrome-extension://habito/newtab.html', JSON.stringify(calls.tabs))

/* 达标后即使清掉去重日志也不该再提醒 */
store.delete(LOG_KEY)
store.set(BUMPS_KEY, { date: todayKey, counts: { [habitId]: GOAL } })
listeners.alarm({ name: 'habito:tick' })
await settle()
check('达标后不再提醒', calls.notifications.length === 1, String(calls.notifications.length))

/* 暂停提醒 */
store.set(STATE_KEY, {
  ...store.get(STATE_KEY),
  settings: { locale: 'zh-CN', reminder: { enabled: false, windowStart: '00:00', windowEnd: '23:59' } },
})
store.delete(LOG_KEY)
store.set(BUMPS_KEY, { date: todayKey, counts: {} })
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
