/**
 * MV3 后台（service worker）。
 *
 * 职责只有三件：每分钟检查一次该不该提醒、发系统通知、把通知按钮的「+1」写进增量桶。
 * 判定逻辑全部来自 lib/reminder.ts 的纯函数，这里只负责取数据与调度。
 */
import type { Habit, HabitoState } from './types'
import { translate } from './i18n/messages'
import { resolveLocale } from './i18n/detect'
import { toKey } from './lib/date'
import { BUMPS_KEY, emptyBumps, readBumps, writeBumps } from './lib/bumps'
import { dueReminders, inWindow, timeToMinutes } from './lib/reminder'

const STATE_KEY = 'habito:state:v1'
const LOG_KEY = 'habito:remind-log:v1'
const TICK_ALARM = 'habito:tick'
const NOTIFICATION_PREFIX = 'habito:'

interface RemindLog {
  date: string
  /** 已提醒过的 `${habitId}@${time}`，同一时刻只提醒一次 */
  hits: string[]
}

async function readState(): Promise<HabitoState | null> {
  try {
    const items = await chrome.storage.local.get(STATE_KEY)
    const value = items?.[STATE_KEY] as HabitoState | undefined
    return value && Array.isArray(value.habits) ? value : null
  } catch {
    return null
  }
}

async function readLog(dateKey: string): Promise<RemindLog> {
  try {
    const items = await chrome.storage.local.get(LOG_KEY)
    const value = items?.[LOG_KEY] as RemindLog | undefined
    if (value && value.date === dateKey && Array.isArray(value.hits)) return value
  } catch {
    /* 读失败当作空日志，最多多提醒一次 */
  }
  return { date: dateKey, hits: [] }
}

async function writeLog(log: RemindLog): Promise<void> {
  try {
    await chrome.storage.local.set({ [LOG_KEY]: { date: log.date, hits: log.hits.slice(-200) } })
  } catch {
    /* 忽略：下个 tick 会重新判断 */
  }
}

/** 提醒开关一变就同步 alarm，页面不需要知道 alarm 的存在 */
async function syncAlarm(): Promise<void> {
  const state = await readState()
  const enabled = state?.settings?.reminder?.enabled === true
  try {
    if (enabled) {
      const existing = await chrome.alarms.get(TICK_ALARM)
      if (!existing) {
        chrome.alarms.create(TICK_ALARM, { delayInMinutes: 1, periodInMinutes: 1 })
      }
    } else {
      await chrome.alarms.clear(TICK_ALARM)
    }
  } catch {
    /* alarms 不可用时静默，页面里的开关仍然能存下来 */
  }
}

function effectiveCount(state: HabitoState, dateKey: string, habitId: string, bumpCount: number): number {
  return (state.records?.[dateKey]?.[habitId] ?? 0) + bumpCount
}

async function notifyHabit(
  habit: Habit,
  time: string,
  done: number,
  locale: ReturnType<typeof resolveLocale>,
  dateKey: string,
): Promise<void> {
  const notificationId = `${NOTIFICATION_PREFIX}${dateKey}:${habit.id}:${time}`
  const options: chrome.notifications.NotificationOptions<true> = {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
    title: translate(locale, 'notify.title', { name: habit.name }),
    message: translate(locale, 'notify.body', {
      time,
      done,
      goal: habit.goal,
      left: Math.max(0, habit.goal - done),
    }),
    buttons: [{ title: translate(locale, 'notify.button.done') }],
    priority: 2,
    requireInteraction: true,
  }
  await chrome.notifications.create(notificationId, options)
}

async function onTick(): Promise<void> {
  const state = await readState()
  if (!state || state.settings?.reminder?.enabled !== true) return

  const start = timeToMinutes(state.settings.reminder.windowStart)
  const end = timeToMinutes(state.settings.reminder.windowEnd)
  if (start === null || end === null) return

  const now = new Date()
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  if (!inWindow(nowMinutes, start, end)) return

  const dateKey = toKey(now)
  const bumps = await readBumps()
  const todayBumps = bumps && bumps.date === dateKey ? bumps : emptyBumps(dateKey)

  const due = dueReminders(state.habits, nowMinutes, habitId =>
    effectiveCount(state, dateKey, habitId, todayBumps.counts[habitId] ?? 0),
  )
  if (!due.length) return

  const log = await readLog(dateKey)
  const locale = resolveLocale(state.settings.locale)

  for (const item of due) {
    const key = `${item.habit.id}@${item.time}`
    if (log.hits.includes(key)) continue
    const done = effectiveCount(state, dateKey, item.habit.id, todayBumps.counts[item.habit.id] ?? 0)
    try {
      await notifyHabit(item.habit, item.time, done, locale, dateKey)
      log.hits.push(key)
    } catch {
      /* 通知被系统拦下时不要卡住后续习惯 */
    }
  }

  await writeLog(log)
}

function parseNotificationId(notificationId: string): { dateKey: string; habitId: string } | null {
  if (!notificationId.startsWith(NOTIFICATION_PREFIX)) return null
  // habito:<date>:<habitId>:<HH:mm>  —— 时刻自带冒号，最后两段必须一起算
  const parts = notificationId.split(':')
  if (parts.length < 5) return null
  const dateKey = parts[1]
  const habitId = parts.slice(2, -2).join(':')
  if (!dateKey || !habitId) return null
  return { dateKey, habitId }
}

/** 通知按钮「完成 +1」：只追加增量桶，绝不写主状态（避免和页面互相覆盖） */
async function bumpFromNotification(dateKey: string, habitId: string, notificationId: string): Promise<void> {
  const bumps = await readBumps()
  const next = bumps && bumps.date === dateKey ? bumps : emptyBumps(dateKey)
  next.counts[habitId] = Math.min(99, (next.counts[habitId] ?? 0) + 1)
  await writeBumps(next)
  try {
    await chrome.notifications.clear(notificationId)
  } catch {
    /* 通知可能已被系统清掉 */
  }
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === TICK_ALARM) void onTick()
})

chrome.notifications.onButtonClicked.addListener((notificationId, buttonIndex) => {
  if (buttonIndex !== 0) return
  const parsed = parseNotificationId(notificationId)
  if (parsed) void bumpFromNotification(parsed.dateKey, parsed.habitId, notificationId)
})

chrome.notifications.onClicked.addListener(notificationId => {
  if (!notificationId.startsWith(NOTIFICATION_PREFIX)) return
  void chrome.tabs.create({ url: chrome.runtime.getURL('newtab.html') })
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return
  if (changes[STATE_KEY] || changes[BUMPS_KEY]) void syncAlarm()
})

chrome.runtime.onInstalled.addListener(() => void syncAlarm())
chrome.runtime.onStartup.addListener(() => void syncAlarm())

void syncAlarm()
