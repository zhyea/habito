<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import EngineIcon from './EngineIcon.vue'
import { browserLocale, engineLabel, isRtl, t } from '../i18n'
import { LOCALE_LABELS, SUPPORTED_LOCALES } from '../i18n/messages'
import { BACKGROUND_PRESETS } from '../lib/backgrounds'
import { toKey } from '../lib/date'
import { fileToDataUrl } from '../lib/image'
import { parseBackup } from '../lib/import'
import { HABIT_COLORS } from '../lib/palette'
import { minutesToTime, normalizeTime, previewReminders, type ReminderPreviewStatus } from '../lib/reminder'
import { allEngines } from '../lib/search'
import type { Habit, LocalePreference } from '../types'
import {
  MAX_HABITS,
  addHabit,
  clearAllRecords,
  removeHabit,
  replaceData,
  resetAppearance,
  resetSettings,
  state,
} from '../store/habito'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'addEngine'): void
}>()

/** 10 种语言 + 跟随浏览器，条目太多不适合分段控件，用下拉 */
const localeOptions = computed<Array<{ value: LocalePreference; label: string }>>(() => [
  { value: 'auto', label: t('drawer.lang.auto') },
  ...SUPPORTED_LOCALES.map(code => ({ value: code as LocalePreference, label: LOCALE_LABELS[code] })),
])

/** auto 项后面补上实际生效的语言，让用户知道跟到了哪个语言 */
const autoLocaleText = computed(() => `${t('drawer.lang.auto')} · ${LOCALE_LABELS[browserLocale]}`)

/* ---------------- 分类 tab ---------------- */

type SettingsTab = 'appearance' | 'habits' | 'general' | 'data'

/** 抽屉条目较多，按「外观 / 习惯 / 通用 / 数据」四组分开维护 */
const tabs = computed<Array<{ id: SettingsTab; label: string }>>(() => [
  { id: 'appearance', label: t('drawer.tab.appearance') },
  { id: 'habits', label: t('drawer.tab.habits') },
  { id: 'general', label: t('drawer.tab.general') },
  { id: 'data', label: t('drawer.tab.data') },
])

const activeTab = ref<SettingsTab>('appearance')
const tabList = ref<HTMLElement | null>(null)
const bodyRef = ref<HTMLElement | null>(null)

/** tab 图标：手写 path，不引外部图标集 */
const TAB_ICONS: Record<SettingsTab, string[]> = {
  appearance: [
    'M12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7',
    'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4',
  ],
  habits: ['M4.5 5.5h15v13h-15z', 'M8.5 12l2.4 2.4 4.6-4.6'],
  general: ['M12 4.5a7.5 7.5 0 100 15 7.5 7.5 0 000-15', 'M12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5'],
  data: [
    'M4 6c0-1.4 3.6-2.5 8-2.5S20 4.6 20 6v12c0 1.4-3.6 2.5-8 2.5S4 19.4 4 18z',
    'M4 6c0 1.4 3.6 2.5 8 2.5S20 7.4 20 6M4 12c0 1.4 3.6 2.5 8 2.5S20 13.4 20 12',
  ],
}

const engines = computed(() => allEngines(state.settings.customEngines, state.settings.addedEngines))

/**
 * 删除引擎（内置已添加项或自定义项）：至少保留一个引擎；
 * 删掉当前选中的引擎时切到剩下的第一个。
 */
function removeEngine(id: string): void {
  const nextCustom = state.settings.customEngines.filter(engine => engine.id !== id)
  const nextAdded = state.settings.addedEngines.filter(engineId => engineId !== id)
  const remaining = allEngines(nextCustom, nextAdded)
  if (!remaining.length) return
  state.settings.customEngines = nextCustom
  state.settings.addedEngines = nextAdded
  if (!remaining.some(engine => engine.id === state.settings.searchEngine)) {
    state.settings.searchEngine = remaining[0].id
  }
}

/** 切分类时回到顶部，否则会带着上一个 tab 的滚动位置 */
watch(activeTab, () => {
  if (bodyRef.value) bodyRef.value.scrollTop = 0
})

/** 左右方向键在分类间移动（RTL 语言下方向相反） */
function onTabKey(event: KeyboardEvent, index: number): void {
  const forward = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (!forward) return
  event.preventDefault()
  const step = isRtl.value ? -forward : forward
  const next = (index + step + tabs.value.length) % tabs.value.length
  activeTab.value = tabs.value[next].id
  tabList.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
}

// 初始化时 applySettings() 就地合并，不会替换 background 的引用
const bg = state.settings.background

const fileInput = ref<HTMLInputElement | null>(null)
const importInput = ref<HTMLInputElement | null>(null)
const message = ref('')
let messageTimer = 0

const draft = reactive({ name: '', color: HABIT_COLORS[0], goal: 1 })

function close(): void {
  emit('update:open', false)
}

function flash(text: string): void {
  message.value = text
  window.clearTimeout(messageTimer)
  messageTimer = window.setTimeout(() => {
    message.value = ''
  }, 2600)
}

function rangeStyle(value: number, min: number, max: number): Record<string, string> {
  const percent = Math.min(100, Math.max(0, ((value - min) / Math.max(1, max - min)) * 100))
  // RTL 下滑块最小值在右侧，填充色也要从右往左铺，否则和滑块位置对不上
  const angle = isRtl.value ? '270deg' : '90deg'
  return {
    background: `linear-gradient(${angle}, var(--accent) 0%, var(--accent) ${percent}%, var(--track) ${percent}%, var(--track) 100%)`,
  }
}

function onSurfaceOpacity(event: Event): void {
  state.settings.surfaceOpacity = Number((event.target as HTMLInputElement).value) / 100
}

function onSurfaceBlur(event: Event): void {
  state.settings.surfaceBlur = Number((event.target as HTMLInputElement).value)
}

function onBgDim(event: Event): void {
  bg.dim = Number((event.target as HTMLInputElement).value) / 100
}

/** 设置里的百分比刻度（60~100 / 40~100）换算回 0.6~1 的比例 */
function onSearchWidth(event: Event): void {
  state.settings.search.width = Number((event.target as HTMLInputElement).value) / 100
}

function onSearchOpacity(event: Event): void {
  state.settings.search.opacity = Number((event.target as HTMLInputElement).value) / 100
}

/** 恢复外观：背景 / 卡片 / 搜索框；搜索引擎、语言、提醒不动 */
function confirmResetAppearance(): void {
  if (!window.confirm(t('drawer.reset.appearanceConfirm'))) return
  resetAppearance()
  flash(t('drawer.reset.appearanceDone'))
}

/** 重置全部设置：确认框里列明会丢的内容（自定义引擎、语言、提醒等） */
function confirmReset(): void {
  if (!window.confirm(t('drawer.reset.confirm'))) return
  resetSettings()
  flash(t('drawer.reset.done'))
}

async function onBgFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    bg.imageUrl = await fileToDataUrl(file)
    bg.kind = 'image'
    flash(t('drawer.msg.bgUpdated'))
  } catch {
    flash(t('drawer.msg.bgFailed'))
  }
}

function normalizeGoal(habit: Habit): void {
  const value = Math.round(Number(habit.goal) || 1)
  habit.goal = Math.min(20, Math.max(1, value))
}

function submitHabit(): void {
  const name = draft.name.trim()
  if (!name) return
  const created = addHabit({ name, color: draft.color, goal: draft.goal })
  if (!created) {
    flash(t('drawer.msg.tooMany', { n: MAX_HABITS }))
    return
  }
  draft.name = ''
  draft.goal = 1
  flash(t('drawer.msg.habitAdded', { name: created.name }))
}

function confirmRemove(habit: Habit): void {
  const ok = window.confirm(t('drawer.confirm.remove', { name: habit.name }))
  if (ok) removeHabit(habit.id)
}

/** 备份默认只含习惯与记录；勾选后一并带上设置（含本地背景图与自定义引擎） */
const includeSettings = ref(false)

function exportData(): void {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    habits: state.habits,
    records: state.records,
    ...(includeSettings.value ? { settings: state.settings } : {}),
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `habito-${toKey(new Date())}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  flash(t('drawer.msg.exported'))
}

function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('read-failed'))
    reader.readAsText(file)
  })
}

async function onImportFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  let text: string
  try {
    text = await readFileText(file)
  } catch {
    flash(t('drawer.msg.importFailed'))
    return
  }
  // 先在临时对象上做完整校验与迁移：任何一项不合法就整份拒绝，不碰现有数据
  const parsed = parseBackup(text)
  if (!parsed.ok) {
    flash(parsed.code === 'too-many-habits'
      ? t('drawer.msg.tooMany', { n: MAX_HABITS })
      : t('drawer.msg.badFormat'))
    return
  }
  const { habits, records, days, settings } = parsed.data
  const confirmText = settings
    ? t('drawer.confirm.importWithSettings', { habits: habits.length, days })
    : t('drawer.confirm.import', { habits: habits.length, days })
  const confirmed = window.confirm(confirmText)
  if (!confirmed) return
  // 保存成功才提示成功；失败时 store 已回滚内存
  const result = await replaceData(habits, records, settings)
  flash(result.ok ? t('drawer.msg.imported') : t('drawer.msg.importFailed'))
}

function clearRecords(): void {
  if (!window.confirm(t('drawer.confirm.clear'))) return
  clearAllRecords()
  flash(t('drawer.msg.cleared'))
}

/* ---------------- 提醒 ---------------- */

/** dev / preview 环境没有系统通知能力，开关仍可存，但要告诉用户为什么没反应 */
const reminderSupported =
  typeof chrome !== 'undefined' && !!chrome.alarms && !!chrome.notifications

/** 添加一个提醒时刻（选完即加，非法值直接丢弃） */
function addReminderTime(habit: Habit, event: Event): void {
  const input = event.target as HTMLInputElement
  const value = normalizeTime(input.value)
  input.value = ''
  if (!value) return
  if (habit.reminder.times.includes(value)) return
  habit.reminder.times = [...habit.reminder.times, value].sort()
}

function removeReminderTime(habit: Habit, time: string): void {
  habit.reminder.times = habit.reminder.times.filter(item => item !== time)
}

function clampLead(habit: Habit): void {
  const value = Math.round(Number(habit.reminder.leadMinutes) || 0)
  habit.reminder.leadMinutes = Math.min(120, Math.max(0, value))
}

/**
 * 提前量换算出来的实际提醒时刻，例如 09:00 提前 5 分钟 → 08:55。
 * 与后台同一套 inWindow / 跨日判定：会被后台跳过的点也标出原因，不再让预览显得「能提醒」。
 */
function reminderPreview(habit: Habit): Array<{ key: string; text: string; status: ReminderPreviewStatus }> {
  return previewReminders(habit, state.settings.reminder.windowStart, state.settings.reminder.windowEnd).map(item => ({
    key: `${item.time}@${item.status}`,
    text: item.remindAt === null ? item.time : minutesToTime(item.remindAt),
    status: item.status,
  }))
}

function reminderStatusLabel(status: ReminderPreviewStatus): string {
  if (status === 'out-of-window') return t('drawer.reminder.status.outOfWindow')
  if (status === 'cross-day') return t('drawer.reminder.status.crossDay')
  return t('drawer.reminder.status.invalidWindow')
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="props.open" class="mask" @click="close" />
    </Transition>

    <Transition name="slide">
      <aside v-if="props.open" class="drawer" role="dialog" aria-modal="true" :aria-label="t('drawer.title')">
        <header class="head">
          <div class="titles">
            <h2>{{ t('drawer.title') }}</h2>
            <p>{{ t('drawer.subtitle') }}</p>
          </div>
          <button class="ui-icon" :aria-label="t('drawer.close')" @click="close">
            <svg viewBox="0 0 24 24" fill="none">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            </svg>
          </button>
        </header>

        <div ref="tabList" class="tabs" role="tablist" :aria-label="t('drawer.title')">
          <button
            v-for="(tab, index) in tabs"
            :key="tab.id"
            :id="`tab-${tab.id}`"
            role="tab"
            :aria-selected="activeTab === tab.id"
            :aria-controls="`panel-${tab.id}`"
            :tabindex="activeTab === tab.id ? 0 : -1"
            :class="{ on: activeTab === tab.id }"
            @click="activeTab = tab.id"
            @keydown="onTabKey($event, index)"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                v-for="(d, pathIndex) in TAB_ICONS[tab.id]"
                :key="pathIndex"
                :d="d"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span>{{ tab.label }}</span>
          </button>
        </div>

        <div ref="bodyRef" class="body">
          <div
            v-if="activeTab === 'appearance'"
            id="panel-appearance"
            class="panel"
            role="tabpanel"
            aria-labelledby="tab-appearance"
          >
            <section class="sec">
              <div class="label">{{ t('drawer.background') }}</div>
              <div class="ui-seg">
                <button :class="{ on: bg.kind === 'preset' }" @click="bg.kind = 'preset'">
                  {{ t('drawer.bg.preset') }}
                </button>
                <button :class="{ on: bg.kind === 'image' }" @click="bg.kind = 'image'">
                  {{ t('drawer.bg.image') }}
                </button>
                <button :class="{ on: bg.kind === 'color' }" @click="bg.kind = 'color'">
                  {{ t('drawer.bg.color') }}
                </button>
              </div>

              <div v-if="bg.kind === 'preset'" class="presets">
                <button
                  v-for="preset in BACKGROUND_PRESETS"
                  :key="preset.id"
                  class="preset"
                  :class="{ on: bg.presetId === preset.id }"
                  :style="{ background: preset.css }"
                  :title="t(preset.nameKey)"
                  @click="bg.presetId = preset.id"
                >
                  <span>{{ t(preset.nameKey) }}</span>
                </button>
              </div>

              <div v-else-if="bg.kind === 'image'" class="stack">
                <div class="row">
                  <input
                    v-model="bg.imageUrl"
                    class="ui-input grow"
                    :placeholder="t('drawer.bg.urlPlaceholder')"
                    spellcheck="false"
                  />
                  <button class="ui-btn" @click="fileInput?.click()">{{ t('drawer.bg.upload') }}</button>
                  <input ref="fileInput" class="file" type="file" accept="image/*" @change="onBgFile" />
                </div>
                <p class="hint">{{ t('drawer.bg.imageHint') }}</p>
              </div>

              <div v-else class="row">
                <input v-model="bg.color" class="ui-color" type="color" :aria-label="t('drawer.bg.colorAria')" />
                <input v-model="bg.color" class="ui-input grow mono" :aria-label="t('drawer.bg.hexAria')" />
              </div>

              <div class="field">
                <div class="field-head">
                  <span>{{ t('drawer.bg.blur') }}</span>
                  <b>{{ bg.blur }} px</b>
                </div>
                <input
                  v-model.number="bg.blur"
                  class="ui-range"
                  type="range"
                  min="0"
                  max="30"
                  step="1"
                  :style="rangeStyle(bg.blur, 0, 30)"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span>{{ t('drawer.bg.dim') }}</span>
                  <b>{{ Math.round(bg.dim * 100) }}%</b>
                </div>
                <input
                  class="ui-range"
                  type="range"
                  min="0"
                  max="80"
                  step="1"
                  :value="Math.round(bg.dim * 100)"
                  :style="rangeStyle(bg.dim * 100, 0, 80)"
                  @input="onBgDim"
                />
              </div>
            </section>

            <section class="sec">
              <div class="label">{{ t('drawer.card') }}</div>
              <div class="field">
                <div class="field-head">
                  <span>{{ t('drawer.card.opacity') }}</span>
                  <b>{{ Math.round(state.settings.surfaceOpacity * 100) }}%</b>
                </div>
                <input
                  class="ui-range"
                  type="range"
                  min="25"
                  max="100"
                  step="1"
                  :value="Math.round(state.settings.surfaceOpacity * 100)"
                  :style="rangeStyle(state.settings.surfaceOpacity * 100, 25, 100)"
                  @input="onSurfaceOpacity"
                />
              </div>
              <div class="field">
                <div class="field-head">
                  <span>{{ t('drawer.card.blur') }}</span>
                  <b>{{ state.settings.surfaceBlur }} px</b>
                </div>
                <input
                  class="ui-range"
                  type="range"
                  min="0"
                  max="32"
                  step="1"
                  :value="state.settings.surfaceBlur"
                  :style="rangeStyle(state.settings.surfaceBlur, 0, 32)"
                  @input="onSurfaceBlur"
                />
              </div>
            </section>

            <section class="sec">
              <div class="label">{{ t('drawer.page') }}</div>
              <div class="switch-row">
                <span>{{ t('drawer.page.clock') }}</span>
                <button
                  class="ui-switch"
                  role="switch"
                  :class="{ on: state.settings.showClock }"
                  :aria-checked="state.settings.showClock"
                  @click="state.settings.showClock = !state.settings.showClock"
                />
              </div>
              <div class="switch-row">
                <span>{{ t('drawer.page.weekStart') }}</span>
                <button
                  class="ui-switch"
                  role="switch"
                  :class="{ on: state.settings.weekStart === 1 }"
                  :aria-checked="state.settings.weekStart === 1"
                  @click="state.settings.weekStart = state.settings.weekStart === 1 ? 0 : 1"
                />
              </div>
            </section>

            <section class="sec">
              <div class="label">{{ t('drawer.searchbox') }}</div>

              <div class="switch-row">
                <span>{{ t('drawer.searchbox.hidden') }}</span>
                <button
                  class="ui-switch"
                  role="switch"
                  :class="{ on: state.settings.search.hidden }"
                  :aria-checked="state.settings.search.hidden"
                  @click="state.settings.search.hidden = !state.settings.search.hidden"
                />
              </div>

              <div class="switch-row">
                <span>{{ t('drawer.searchbox.keepQuery') }}</span>
                <button
                  class="ui-switch"
                  role="switch"
                  :class="{ on: state.settings.search.keepQuery }"
                  :aria-checked="state.settings.search.keepQuery"
                  @click="state.settings.search.keepQuery = !state.settings.search.keepQuery"
                />
              </div>

              <div class="switch-row">
                <span>{{ t('drawer.searchbox.hideCategories') }}</span>
                <button
                  class="ui-switch"
                  role="switch"
                  :class="{ on: state.settings.search.hideCategories }"
                  :aria-checked="state.settings.search.hideCategories"
                  @click="state.settings.search.hideCategories = !state.settings.search.hideCategories"
                />
              </div>

              <div class="switch-row">
                <span>{{ t('drawer.searchbox.hideSubmit') }}</span>
                <button
                  class="ui-switch"
                  role="switch"
                  :class="{ on: state.settings.search.hideSubmit }"
                  :aria-checked="state.settings.search.hideSubmit"
                  @click="state.settings.search.hideSubmit = !state.settings.search.hideSubmit"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span>{{ t('drawer.searchbox.width') }}</span>
                  <b>{{ Math.round(state.settings.search.width * 100) }}%</b>
                </div>
                <input
                  class="ui-range"
                  type="range"
                  min="60"
                  max="100"
                  step="1"
                  :aria-label="t('drawer.searchbox.width')"
                  :value="Math.round(state.settings.search.width * 100)"
                  :style="rangeStyle(state.settings.search.width * 100, 60, 100)"
                  @input="onSearchWidth"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span>{{ t('drawer.searchbox.radius') }}</span>
                  <b>{{ state.settings.search.radius }}%</b>
                </div>
                <input
                  v-model.number="state.settings.search.radius"
                  class="ui-range"
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  :aria-label="t('drawer.searchbox.radius')"
                  :style="rangeStyle(state.settings.search.radius, 0, 100)"
                />
              </div>

              <div class="field">
                <div class="field-head">
                  <span>{{ t('drawer.searchbox.opacity') }}</span>
                  <b>{{ Math.round(state.settings.search.opacity * 100) }}%</b>
                </div>
                <input
                  class="ui-range"
                  type="range"
                  min="40"
                  max="100"
                  step="1"
                  :aria-label="t('drawer.searchbox.opacity')"
                  :value="Math.round(state.settings.search.opacity * 100)"
                  :style="rangeStyle(state.settings.search.opacity * 100, 40, 100)"
                  @input="onSearchOpacity"
                />
              </div>

              <div class="switch-row">
                <span>{{ t('drawer.searchbox.shadow') }}</span>
                <button
                  class="ui-switch"
                  role="switch"
                  :class="{ on: state.settings.search.shadow }"
                  :aria-checked="state.settings.search.shadow"
                  @click="state.settings.search.shadow = !state.settings.search.shadow"
                />
              </div>
            </section>
          </div>

          <div
            v-else-if="activeTab === 'habits'"
            id="panel-habits"
            class="panel"
            role="tabpanel"
            aria-labelledby="tab-habits"
          >
            <section class="sec">
              <div class="label">
                {{ t('drawer.habits') }}
                <span class="badge">{{ state.habits.length }}/{{ MAX_HABITS }}</span>
              </div>

              <div class="habits">
                <div v-for="habit in state.habits" :key="habit.id" class="habit">
                  <label class="swatch" :style="{ background: habit.color }" :title="habit.color">
                    <input v-model="habit.color" type="color" />
                  </label>
                  <input v-model="habit.name" class="ui-input grow" maxlength="12" :aria-label="t('drawer.habits')" />
                  <div class="goal">
                    <input
                      v-model.number="habit.goal"
                      class="ui-input small"
                      type="number"
                      min="1"
                      max="20"
                      :aria-label="t('drawer.habits.unit')"
                      @change="normalizeGoal(habit)"
                    />
                    <span>{{ t('drawer.habits.unit') }}</span>
                  </div>
                  <button class="ui-icon" :aria-label="t('drawer.habits.delete')" @click="confirmRemove(habit)">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path
                        d="M5 7h14M10 7V5h4v2M8 7l1 12h6l1-12"
                        stroke="currentColor"
                        stroke-width="1.6"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                  </button>
                </div>
              </div>

              <div class="add">
                <input
                  v-model="draft.name"
                  class="ui-input grow"
                  :placeholder="t('drawer.habits.placeholder')"
                  maxlength="12"
                  @keyup.enter="submitHabit"
                />
                <input v-model.number="draft.goal" class="ui-input small" type="number" min="1" max="20" />
                <button
                  class="ui-btn primary"
                  :disabled="!draft.name.trim() || state.habits.length >= MAX_HABITS"
                  @click="submitHabit"
                >
                  {{ t('common.add') }}
                </button>
              </div>

              <div class="palette">
                <button
                  v-for="color in HABIT_COLORS"
                  :key="color"
                  class="swatch-btn"
                  :class="{ on: draft.color === color }"
                  :style="{ background: color }"
                  :aria-label="t('drawer.habits.colorAria', { color })"
                  @click="draft.color = color"
                />
                <label class="swatch-btn custom" :title="t('drawer.habits.colorAria', { color: draft.color })">
                  <input v-model="draft.color" type="color" />
                </label>
              </div>
              <p class="hint">{{ t('drawer.habits.colorHint') }}</p>
            </section>

            <section class="sec">
              <div class="label">{{ t('drawer.reminder') }}</div>

              <div class="switch-row">
                <span>{{ t('drawer.reminder.enable') }}</span>
                <button
                  class="ui-switch"
                  role="switch"
                  :class="{ on: state.settings.reminder.enabled }"
                  :aria-checked="state.settings.reminder.enabled"
                  @click="state.settings.reminder.enabled = !state.settings.reminder.enabled"
                />
              </div>

              <template v-if="state.settings.reminder.enabled">
                <div class="field">
                  <div class="field-head">
                    <span>{{ t('drawer.reminder.window') }}</span>
                  </div>
                  <div class="row">
                    <input v-model="state.settings.reminder.windowStart" class="ui-input rem-time" type="time" step="60" />
                    <span class="dash">—</span>
                    <input v-model="state.settings.reminder.windowEnd" class="ui-input rem-time" type="time" step="60" />
                  </div>
                  <p class="hint">{{ t('drawer.reminder.windowHint') }}</p>
                </div>

                <p v-if="!reminderSupported" class="hint warn">{{ t('drawer.reminder.unsupported') }}</p>

                <div class="label spaced">{{ t('drawer.reminder.perHabit') }}</div>

                <div class="rem-habits">
                  <div v-for="habit in state.habits" :key="habit.id" class="rem-habit">
                    <div class="rem-head">
                      <i class="rem-dot" :style="{ background: habit.color }" />
                      <span class="rem-name">{{ habit.name }}</span>
                      <button
                        class="ui-switch"
                        role="switch"
                        :class="{ on: habit.reminder.enabled }"
                        :aria-checked="habit.reminder.enabled"
                        :aria-label="t('drawer.reminder.enable')"
                        @click="habit.reminder.enabled = !habit.reminder.enabled"
                      />
                    </div>

                    <template v-if="habit.reminder.enabled">
                      <div class="rem-times">
                        <span v-for="time in habit.reminder.times" :key="time" class="rem-chip">
                          {{ time }}
                          <button
                            class="rem-x"
                            :aria-label="t('drawer.reminder.removeTime', { time })"
                            @click="removeReminderTime(habit, time)"
                          >
                            ×
                          </button>
                        </span>
                        <input
                          class="rem-add"
                          type="time"
                          step="60"
                          :aria-label="t('drawer.reminder.addTime')"
                          @change="addReminderTime(habit, $event)"
                        />
                      </div>

                      <div class="rem-lead">
                        <span>{{ t('drawer.reminder.lead') }}</span>
                        <input
                          v-model.number="habit.reminder.leadMinutes"
                          class="ui-input rem-lead-input"
                          type="number"
                          min="0"
                          max="120"
                          :aria-label="t('drawer.reminder.lead')"
                          @change="clampLead(habit)"
                        />
                        <span>{{ t('drawer.reminder.minutes') }}</span>
                        <span v-if="reminderPreview(habit).length" class="rem-preview">
                          <span
                            v-for="item in reminderPreview(habit)"
                            :key="item.key"
                            class="rem-preview-item"
                            :class="item.status !== 'ok' ? 'muted' : ''"
                          >
                            {{ item.text
                            }}<template v-if="item.status !== 'ok'">（{{ reminderStatusLabel(item.status) }}）</template>
                          </span>
                        </span>
                      </div>

                      <p v-if="!habit.reminder.times.length" class="hint">{{ t('drawer.reminder.noTimes') }}</p>
                    </template>
                  </div>
                </div>
              </template>
            </section>
          </div>

          <div
            v-else-if="activeTab === 'general'"
            id="panel-general"
            class="panel"
            role="tabpanel"
            aria-labelledby="tab-general"
          >
            <section class="sec">
              <div class="label">{{ t('drawer.search') }}</div>
              <div class="engine-grid">
                <div v-for="engine in engines" :key="engine.id" class="engine-cell">
                  <button
                    class="engine-opt"
                    :class="{ on: state.settings.searchEngine === engine.id }"
                    :aria-label="engineLabel(engine)"
                    @click="state.settings.searchEngine = engine.id"
                  >
                    <EngineIcon :engine="engine" :size="26" />
                    <span>{{ engineLabel(engine) }}</span>
                  </button>
                  <button
                    v-if="engines.length > 1"
                    class="engine-remove"
                    type="button"
                    :aria-label="t('drawer.search.customRemove', { name: engineLabel(engine) })"
                    @click="removeEngine(engine.id)"
                  >
                    ×
                  </button>
                </div>
              </div>

              <button class="ui-btn block add-engine" type="button" @click="emit('addEngine')">
                + {{ t('search.engine.add') }}
              </button>
              <p class="hint">{{ t('drawer.search.customHint') }}</p>

              <div class="label">{{ t('drawer.language') }}</div>
              <select v-model="state.settings.locale" class="ui-input block" :aria-label="t('drawer.language')">
                <option v-for="option in localeOptions" :key="option.value" :value="option.value">
                  {{ option.value === 'auto' ? autoLocaleText : option.label }}
                </option>
              </select>
            </section>
          </div>

          <div
            v-else
            id="panel-data"
            class="panel"
            role="tabpanel"
            aria-labelledby="tab-data"
          >
            <section class="sec">
              <div class="label">{{ t('drawer.data') }}</div>
              <div class="row wrap">
                <button class="ui-btn" @click="exportData">{{ t('drawer.data.export') }}</button>
                <button class="ui-btn" @click="importInput?.click()">{{ t('drawer.data.import') }}</button>
                <input ref="importInput" class="file" type="file" accept="application/json" @change="onImportFile" />
                <button class="ui-btn danger" @click="clearRecords">{{ t('drawer.data.clear') }}</button>
              </div>
              <label class="check-row">
                <input v-model="includeSettings" type="checkbox" />
                <span>{{ t('drawer.data.exportSettings') }}</span>
              </label>
              <p v-if="state.settings.demo" class="hint">{{ t('drawer.data.demoHint') }}</p>
              <p v-else class="hint">{{ t('drawer.data.storageHint') }}</p>
            </section>

            <section class="sec">
              <div class="label">{{ t('drawer.reset') }}</div>
              <p class="hint">{{ t('drawer.reset.hint') }}</p>
              <div class="row wrap">
                <button class="ui-btn outline" @click="confirmResetAppearance">{{ t('drawer.reset.appearance') }}</button>
                <button class="ui-btn outline" @click="confirmReset">{{ t('drawer.reset.action') }}</button>
              </div>
            </section>
          </div>
        </div>

        <div class="footbar">
          <p v-if="message" class="message">{{ message }}</p>

          <footer class="foot">
            <span>Habito 1.2.0</span>
            <span>{{ t('common.esc') }}</span>
          </footer>
        </div>
      </aside>
    </Transition>
  </Teleport>
</template>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: rgba(12, 12, 18, 0.32);
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
}

.drawer {
  position: fixed;
  top: 0;
  bottom: 0;
  inset-inline-end: 0;
  z-index: 81;
  --slide-from: 100%;
  display: flex;
  flex-direction: column;
  width: min(480px, 100vw);
  background: var(--surface-raised);
  border-inline-start: 1px solid var(--border);
  box-shadow: -24px 0 60px -30px rgba(10, 10, 20, 0.55);
  animation: slide-in 0.26s cubic-bezier(0.22, 1, 0.36, 1);
}

/* 阿拉伯语等 RTL 语言：抽屉从左滑入，阴影方向跟着翻转 */
html[dir='rtl'] .drawer {
  --slide-from: -100%;
  box-shadow: 24px 0 60px -30px rgba(10, 10, 20, 0.55);
}

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 20px 18px 14px 22px;
}

/* ---------- 分类 tab ---------- */

.tabs {
  display: flex;
  flex: none;
  gap: 4px;
  padding: 0 16px;
  border-bottom: 1px solid var(--border);
  overflow-x: auto;
  scrollbar-width: none;
}

.tabs::-webkit-scrollbar {
  display: none;
}

/* 图标在左、文字在右 */
.tabs > button {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 68px;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 42px;
  padding: 0 8px;
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
  color: var(--text-dim);
  transition: color 0.16s ease;
}

.tabs > button svg {
  width: 19px;
  height: 19px;
}

.tabs > button:hover {
  color: var(--text-soft);
}

.tabs > button.on {
  color: var(--accent);
}

/* 键盘聚焦时才出现，鼠标点击不留框 */
.tabs > button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
  border-radius: 10px;
}

/* 选中项用整宽下划线，与 Infinity 的 tab 一致 */
.tabs > button::after {
  content: '';
  position: absolute;
  inset-inline: 0;
  bottom: -1px;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--accent);
  opacity: 0;
  transform: scaleX(0.5);
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.tabs > button.on::after {
  opacity: 1;
  transform: none;
}

h2 {
  font-size: 15px;
  font-weight: 600;
}

.titles p {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--text-dim);
}

.body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 18px 18px;
  scrollbar-width: thin;
}

.body::-webkit-scrollbar {
  width: 8px;
}

.body::-webkit-scrollbar-thumb {
  background: var(--track);
  border-radius: 4px;
}

.panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* 分组卡片：白卡 + 浅边框 + 微阴影，区分层次靠边框而不是分割线 */
.sec {
  padding: 14px 14px 4px;
  border-radius: 14px;
  border: 1px solid var(--border);
  background: var(--card);
  box-shadow: 0 1px 2px rgba(18, 18, 40, 0.05);
}

.label {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 9px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0;
  color: var(--text);
}

.label:not(:first-child) {
  margin-top: 18px;
}

.badge {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--surface-2);
  color: var(--text-dim);
  font-size: 10px;
  letter-spacing: 0;
}

.presets {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-top: 10px;
}

.preset {
  position: relative;
  aspect-ratio: 4 / 3;
  border-radius: 10px;
  border: 1px solid var(--border);
  overflow: hidden;
  transition: transform 0.14s ease, box-shadow 0.14s ease;
}

.preset:hover {
  transform: translateY(-1px);
}

.preset span {
  position: absolute;
  inset-inline-start: 5px;
  bottom: 5px;
  padding: 0 5px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.78);
  color: #3a3a44;
  font-size: 10px;
  line-height: 15px;
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}

.preset.on {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.stack {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 10px;
}

.row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.row.wrap {
  flex-wrap: wrap;
}

.row.end {
  justify-content: flex-end;
}

.row:first-child {
  margin-top: 0;
}

.grow {
  flex: 1;
  min-width: 0;
}

.block {
  width: 100%;
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}

.file {
  display: none;
}

.field {
  margin-top: 15px;
}

.field-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 9px;
  font-size: 12.5px;
  color: var(--text-soft);
}

/* 数值用主色，和 Infinity 的滑块读数一致 */
.field-head b {
  font-weight: 600;
  font-size: 12px;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}

.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 42px;
  padding: 0;
  font-size: 13px;
  color: var(--text-soft);
}

/* ---------- 引擎选择（与搜索框引擎条同源） ---------- */

.engine-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}

.engine-cell {
  position: relative;
  min-width: 0;
}

.engine-opt {
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 9px 4px 8px;
  border-radius: 10px;
  border: 1px solid var(--border);
  color: var(--text-soft);
  font-size: 11.5px;
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}

.engine-remove {
  position: absolute;
  top: 3px;
  inset-inline-end: 3px;
  width: 17px;
  height: 17px;
  border-radius: 6px;
  color: var(--text-dim);
  font-size: 13px;
  line-height: 1;
  transition: color 0.14s ease, background 0.14s ease;
}

.engine-remove:hover {
  background: var(--accent);
  color: #fff;
}

.add-engine {
  margin-top: 10px;
}

.engine-opt:hover {
  background: var(--surface-2);
  color: var(--text);
}

.engine-opt.on {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
}

.engine-opt > span {
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.habits {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.habit {
  display: flex;
  align-items: center;
  gap: 7px;
}

.swatch {
  position: relative;
  width: 22px;
  height: 22px;
  flex: none;
  border-radius: 7px;
  border: 1px solid rgba(0, 0, 0, 0.1);
  cursor: pointer;
  overflow: hidden;
}

.swatch input {
  position: absolute;
  inset: 0;
  opacity: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
  border: 0;
  padding: 0;
}

.goal {
  display: flex;
  align-items: center;
  gap: 3px;
  flex: none;
  font-size: 10.5px;
  color: var(--text-dim);
  white-space: nowrap;
}

.add {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 10px;
}

.palette {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  flex-wrap: wrap;
}

.swatch-btn {
  position: relative;
  width: 20px;
  height: 20px;
  border-radius: 6px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  cursor: pointer;
  transition: transform 0.14s ease, box-shadow 0.14s ease;
}

.swatch-btn:hover {
  transform: scale(1.12);
}

.swatch-btn.on {
  box-shadow: 0 0 0 2px var(--surface-raised), 0 0 0 3.5px var(--accent);
}

.swatch-btn.custom {
  background: conic-gradient(#ef4444, #f5a524, #84cc16, #12b886, #0ea5e9, #6c5ce7, #ec4899, #ef4444);
  overflow: hidden;
}

.swatch-btn.custom input {
  position: absolute;
  inset: 0;
  opacity: 0;
  width: 100%;
  height: 100%;
  border: 0;
  padding: 0;
  cursor: pointer;
}

.hint {
  margin-top: 8px;
  font-size: 11px;
  line-height: 1.55;
  color: var(--text-dim);
}

.hint.warn {
  color: var(--accent);
}

/* ---------- 提醒 ---------- */

.dash {
  color: var(--text-dim);
  font-size: 12px;
}

.spaced {
  margin-top: 16px;
}

.rem-time {
  width: 96px;
  flex: none;
  text-align: center;
  font-variant-numeric: tabular-nums;
  padding: 0 6px;
}

.rem-habits {
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin-top: 6px;
}

.rem-habit {
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface-2);
}

.rem-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rem-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
}

.rem-name {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.rem-times {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 9px;
}

.rem-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 3px 2px 8px;
  border-radius: 8px;
  background: var(--surface-3);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.rem-x {
  width: 16px;
  height: 16px;
  border-radius: 5px;
  color: var(--text-dim);
  font-size: 13px;
  line-height: 1;
  transition: color 0.14s ease, background 0.14s ease;
}

.rem-x:hover {
  color: var(--text);
  background: var(--track);
}

.rem-add {
  width: 84px;
  height: 26px;
  flex: none;
  padding: 0 4px;
  border: 1px dashed var(--border);
  border-radius: 8px;
  background: transparent;
  color: var(--text-soft);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.rem-add:hover {
  border-color: var(--accent);
}

.rem-lead {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 9px;
  font-size: 11.5px;
  color: var(--text-dim);
}

.check-row {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin-top: 9px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-dim);
  cursor: pointer;
}

.check-row input {
  margin-top: 2px;
  accent-color: var(--accent);
  flex: none;
}

.rem-lead-input {
  width: 52px;
  flex: none;
  height: 26px;
  padding: 0 6px;
  text-align: center;
  font-size: 11.5px;
}

/* 实际提醒时刻单独占一行右对齐，避免和「提前 N 分钟」挤在一起换行错乱 */
.rem-preview {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  flex-basis: 100%;
  margin-top: 2px;
  text-align: end;
  font-variant-numeric: tabular-nums;
  color: var(--text-soft);
}

.rem-preview-item.muted {
  color: var(--text-dim);
  text-decoration: line-through dotted;
}

/* 提示与版本信息固定在抽屉底部，不随 tab 内容滚动 */
.footbar {
  flex: none;
  padding: 10px 22px 14px;
  border-top: 1px solid var(--border);
}

.message {
  margin: 0 0 10px;
  padding: 9px 12px;
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 12px;
}

.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: var(--text-dim);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.slide-enter-active,
.slide-leave-active {
  transition: transform 0.26s cubic-bezier(0.22, 1, 0.36, 1);
}

.slide-enter-from,
.slide-leave-to {
  transform: translateX(var(--slide-from));
}

@keyframes slide-in {
  from {
    transform: translateX(var(--slide-from));
  }
  to {
    transform: none;
  }
}
</style>
