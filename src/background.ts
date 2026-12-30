/**
 * MV3 后台（service worker）。
 *
 * 职责只有三件：每分钟检查一次该不该提醒、发系统通知、把通知按钮的「+1」
 * 作为幂等 op 交给统一写入器（lib/writer.ts）。判定逻辑全部来自 lib/reminder.ts 的纯函数，
 * 持久化只走 writer 的锁内读改写，不再与页面整份快照互相覆盖。
 */
import type { Habit, HabitoState } from './types'
import { translate } from './i18n/messages'
import { resolveLocale } from './i18n/detect'
import { toKey } from './lib/date'
import { CATCH_UP_MINUTES, dueRemindersSince, inWindow, timeToMinutes } from './lib/reminder'
import { loadState } from './lib/storage'
import { adoptOutboxOps, dispatchOp, loadOutboxOps } from './lib/writer'

const STATE_KEY = 'habito:state:v1'
const LOG_KEY = 'habito:remind-log:v1'
const TICK_ALARM = 'habito:tick'
const NOTIFICATION_PREFIX = 'habito:'

interface RemindLog {
  date: string
  /** 已提醒过的 `${habitId}@${time}`，同一时刻只提醒一次 */
  hits: string[]
  /** 上一次 tick 的本地日期 / 分钟 / 时间戳，用于短间隔补发 */
  lastDate?: string
  lastMinute?: number
  lastAt?: number
}

async function readState(): Promise<HabitoState | null> {
  const result = await loadState()
  if (result.status === 'ok' || result.status === 'partial') return result.state ?? null
  return null
}

async function readLog(dateKey: string): Promise<RemindLog> {
  const empty: RemindLog = { date: dateKey, hits: [] }
  try {
    const items = await chrome.storage.local.get(LOG_KEY)
    const value = items?.[LOG_KEY] as RemindLog | undefined
    if (!value || typeof value !== 'object') return empty
    const log: RemindLog = value.date === dateKey && Array.isArray(value.hits)
      ? { date: dateKey, hits: value.hits }
      : empty
    // 上一次 tick 的时间戳跨日期也要保留，才能判断是新的一天还是短间隔唤醒
    if (typeof value.lastDate === 'string' && typeof value.lastMinute === 'number' && typeof value.lastAt === 'number') {
      log.lastDate = value.lastDate
      log.lastMinute = value.lastMinute
      log.lastAt = value.lastAt
    }
    return log
  } catch {
    /* 读失败当作空日志，最多多提醒一次 */
    return empty
  }
}

async function writeLog(log: RemindLog): Promise<void> {
  try {
    const payload: RemindLog = {
      date: log.date,
      hits: log.hits.slice(-200),
      lastDate: log.lastDate,
      lastMinute: log.lastMinute,
      lastAt: log.lastAt,
    }
    await chrome.storage.local.set({ [LOG_KEY]: payload })
  } catch {
    /* 忽略：下个 tick 会重新判断 */
  }
}

let alarmRetryTimer: ReturnType<typeof setTimeout> | null = null

function scheduleAlarmRetry(): void {
  if (alarmRetryTimer !== null) return
  alarmRetryTimer = setTimeout(() => {
    alarmRetryTimer = null
    void syncAlarm()
  }, 5000)
}

/** 提醒开关一变就同步 alarm，页面不需要知道 alarm 的存在 */
async function syncAlarm(): Promise<void> {
  const result = await loadState()
  // 读取失败或存档损坏不是「用户关闭了提醒」：保留原计划，稍后重试，绝不清 alarm
  if (result.status === 'error' || result.status === 'invalid') {
    scheduleAlarmRetry()
    return
  }
  const state = result.status === 'ok' || result.status === 'partial' ? result.state : null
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

function effectiveCount(state: HabitoState, dateKey: string, habitId: string): number {
  return state.records?.[dateKey]?.[habitId] ?? 0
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
  const nowMs = now.getTime()
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const dateKey = toKey(now)
  const log = await readLog(dateKey)

  if (inWindow(nowMinutes, start, end)) {
    // 上次 tick 同一天且间隔在容忍窗口内才按区间补发；否则只补最近 15 分钟内的一个点
    const lastGap = typeof log.lastAt === 'number' ? nowMs - log.lastAt : Number.POSITIVE_INFINITY
    const fromMinutes =
      log.lastDate === dateKey && typeof log.lastMinute === 'number' && lastGap >= 0 && lastGap <= CATCH_UP_MINUTES * 60_000
        ? log.lastMinute
        : null
    const due = dueRemindersSince(state.habits, fromMinutes, nowMinutes, habitId =>
      effectiveCount(state, dateKey, habitId),
    )
    const locale = resolveLocale(state.settings.locale)

    for (const item of due) {
      const key = `${item.habit.id}@${item.time}`
      if (log.hits.includes(key)) continue
      const done = effectiveCount(state, dateKey, item.habit.id)
      try {
        await notifyHabit(item.habit, item.time, done, locale, dateKey)
        log.hits.push(key)
      } catch {
        /* 通知被系统拦下时不要卡住后续习惯 */
      }
    }
  }

  log.lastDate = dateKey
  log.lastMinute = nowMinutes
  log.lastAt = nowMs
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

/**
 * 通知按钮「完成 +1」：作为幂等 op 交给统一写入器。
 * op id 直接复用 notificationId —— 重复点击、写入中断后的重放都只生效一次；
 * 只有确认持久化成功才清掉通知，写失败时留着通知让用户还能再点。
 */
async function bumpFromNotification(dateKey: string, habitId: string, notificationId: string): Promise<void> {
  const result = await dispatchOp({
    id: `notify:${notificationId}`,
    kind: 'bump',
    habitId,
    dateKey,
    delta: 1,
  })
  if (!result.ok) return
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
  if (changes[STATE_KEY]) void syncAlarm()
})

chrome.runtime.onInstalled.addListener(() => void syncAlarm())
chrome.runtime.onStartup.addListener(() => void syncAlarm())

// service worker 被回收重启后，接续上次没写成功的通知 op（同一 id 去重）
void loadOutboxOps().then(ops => {
  if (ops.length) adoptOutboxOps(ops)
})
void syncAlarm()
