<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import ClockPanel from './components/ClockPanel.vue'
import ContributionGraph from './components/ContributionGraph.vue'
import DayPopover from './components/DayPopover.vue'
import MonthCalendar from './components/MonthCalendar.vue'
import AddEnginePanel from './components/AddEnginePanel.vue'
import SearchBar from './components/SearchBar.vue'
import SettingsDrawer from './components/SettingsDrawer.vue'
import ShareMenu from './components/ShareMenu.vue'
import { presetCss } from './lib/backgrounds'
import { buildTarget } from './lib/search'
import { loadRawState } from './lib/storage'
import { isRtl, locale, t } from './i18n'
import { initHabito, loadError, loaded, retryInit, saveFailed, state } from './store/habito'

const drawerOpen = ref(false)
const addEngineOpen = ref(false)
const shareOpen = ref(false)
const pick = ref<{ dateKey: string; rect: DOMRect } | null>(null)
const searchRef = ref<InstanceType<typeof SearchBar> | null>(null)

const toast = ref('')
let toastTimer = 0

/** 分享结果只给一句短反馈，不弹窗打断 */
function showToast(text: string): void {
  toast.value = text
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, 2400)
}

const full = computed(() => state.settings.fullCalendar)

/**
 * 只用长属性（background-image / background-color），不要和 background 简写混用，
 * 否则 Vue 打补丁时简写会把 url() 覆盖掉。
 */
const bgStyle = computed<Record<string, string>>(() => {
  const bg = state.settings.background
  const base = { backgroundColor: '#0f0f13' }
  if (bg.kind === 'image') {
    return bg.imageUrl
      ? { ...base, backgroundImage: `url("${bg.imageUrl}")` }
      : { ...base, backgroundImage: 'linear-gradient(140deg, #2b2b33 0%, #15151a 100%)' }
  }
  if (bg.kind === 'color') return { ...base, backgroundImage: 'none', backgroundColor: bg.color }
  return { ...base, backgroundImage: presetCss(bg.presetId) }
})

const dimStyle = computed<Record<string, string>>(() => {
  const dim = state.settings.background.dim
  return {
    background: `linear-gradient(180deg, rgba(0,0,0,${(dim * 0.6).toFixed(3)}) 0%, rgba(0,0,0,${dim.toFixed(3)}) 100%)`,
  }
})

watchEffect(() => {
  const root = document.documentElement
  // 阿拉伯语 / 希伯来语等从右往左书写，整页方向随之切换
  root.dir = isRtl.value ? 'rtl' : 'ltr'
  root.lang = locale.value
  document.title = t('app.title')
  root.style.setProperty('--surface-alpha', String(state.settings.surfaceOpacity))
  root.style.setProperty('--surface-blur', `${state.settings.surfaceBlur}px`)
  root.style.setProperty('--bg-blur', `${state.settings.background.blur}px`)
  // 搜索框样式三项：圆角 / 宽度比例 / 独立不透明度
  // 圆角存百分比（0~100），上限 27px = 搜索框高度 54px 的一半，100% 时正好是完整胶囊
  root.style.setProperty('--search-radius', `${((state.settings.search.radius / 100) * 27).toFixed(2)}px`)
  root.style.setProperty('--search-scale', String(state.settings.search.width))
  root.style.setProperty('--search-alpha', String(state.settings.search.opacity))
})

function onSearch(query: string): void {
  // 存档就绪前不导航：此时搜索引擎等配置还是默认值
  if (!loaded.value) return
  const target = buildTarget(
    query,
    state.settings.searchEngine,
    state.settings.customEngines,
    state.settings.addedEngines,
  )
  if (target) window.location.href = target
}

function onPick(payload: { dateKey: string; rect: DOMRect }): void {
  pick.value = payload
}

function toggleFull(): void {
  state.settings.fullCalendar = !state.settings.fullCalendar
  pick.value = null
}

const FOCUSABLE_SELECTOR =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

/** 当前最上层的模态浮层（分享菜单是非模态菜单，不参与焦点圈定） */
function activeModal(): HTMLElement | null {
  if (addEngineOpen.value) return document.querySelector<HTMLElement>('.panel[role="dialog"]')
  if (pick.value) return document.querySelector<HTMLElement>('.pop[role="dialog"]')
  if (drawerOpen.value) return document.querySelector<HTMLElement>('.drawer[role="dialog"]')
  return null
}

/** Tab 焦点限定在最上层浮层内，避免 Tab 到遮罩下的搜索框与工具按钮 */
function trapTab(event: KeyboardEvent): void {
  const modal = activeModal()
  if (!modal) return
  const focusables = Array.from(modal.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    el => el.getClientRects().length > 0,
  )
  if (!focusables.length) {
    event.preventDefault()
    return
  }
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  const active = document.activeElement as HTMLElement | null
  const inside = !!active && modal.contains(active)
  if (event.shiftKey) {
    if (!inside || active === first) {
      event.preventDefault()
      last.focus()
    }
  } else if (!inside || active === last) {
    event.preventDefault()
    first.focus()
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    if (addEngineOpen.value) {
      addEngineOpen.value = false
      return
    }
    if (pick.value) {
      pick.value = null
      return
    }
    if (drawerOpen.value) {
      drawerOpen.value = false
      return
    }
    if (shareOpen.value) {
      shareOpen.value = false
      return
    }
    if (state.settings.fullCalendar) state.settings.fullCalendar = false
    return
  }

  if (event.key === 'Tab') {
    trapTab(event)
    return
  }

  const target = event.target as HTMLElement | null
  const typing =
    !!target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)

  if (typing || !loaded.value || drawerOpen.value || shareOpen.value || addEngineOpen.value || pick.value || state.settings.search.hidden) return

  const isSlash = event.key === '/'
  const isCommandK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k'
  if ((isSlash || isCommandK) && !state.settings.search.hidden) {
    event.preventDefault()
    searchRef.value?.focus()
  }
}

onMounted(() => {
  void initHabito()
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.clearTimeout(toastTimer)
})

/** 设置抽屉与分享菜单互斥：两者都是浮层，同时开着会互相遮挡 */
function openSettings(): void {
  addEngineOpen.value = false
  shareOpen.value = false
  drawerOpen.value = true
}

function toggleShare(): void {
  addEngineOpen.value = false
  drawerOpen.value = false
  shareOpen.value = !shareOpen.value
}

/** 浮层关闭后还原焦点：记录打开前聚焦的元素，避免焦点丢到 body 或落到遮罩下的控件 */
const focusStack: Array<HTMLElement | null> = []

watch([addEngineOpen, () => pick.value !== null, drawerOpen, shareOpen], (next, prev) => {
  // 先处理关闭再处理打开：从分享切到设置时，弹出的是刚打开的浮层之前那个焦点
  next.forEach((open, index) => {
    if (!open && prev[index]) {
      const target = focusStack.pop()
      if (target && target.isConnected) target.focus()
    }
  })
  next.forEach((open, index) => {
    if (open && !prev[index]) {
      focusStack.push(document.activeElement instanceof HTMLElement ? document.activeElement : null)
    }
  })
})

/** 读取失败后重试初始化（loadError 非空时页面不写盘） */
function onRetryLoad(): void {
  void retryInit()
}

/** 把存储里的原始值原样导出，读取/解析失败时用户仍能拿到自己的数据 */
async function onExportRaw(): Promise<void> {
  const result = await loadRawState()
  if (!result.ok) {
    showToast(t('app.loadFailed'))
    return
  }
  const raw = result.raw
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw ?? null, null, 2)
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'habito-raw.json'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}
</script>

<template>
  <div class="page" :class="{ 'is-full': full }">
    <div class="bg-layer" :style="bgStyle" aria-hidden="true" />
    <div class="bg-dim" :style="dimStyle" aria-hidden="true" />

    <div class="toolbar">
      <ClockPanel v-if="state.settings.showClock && !full" />
      <button class="tool" :disabled="!loaded" :title="full ? t('app.full.exit') : t('app.full.enter')" @click="toggleFull">
        <svg v-if="!full" viewBox="0 0 24 24" fill="none">
          <path
            d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <svg v-else viewBox="0 0 24 24" fill="none">
          <path
            d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <button
        class="tool"
        :disabled="!loaded"
        :title="t('share.entry')"
        :aria-label="t('share.entry')"
        aria-haspopup="menu"
        :aria-expanded="shareOpen"
        @click="toggleShare"
      >
        <svg viewBox="0 0 24 24" fill="none">
          <circle cx="17.5" cy="6" r="2.4" stroke="currentColor" stroke-width="1.7" />
          <circle cx="6.5" cy="12" r="2.4" stroke="currentColor" stroke-width="1.7" />
          <circle cx="17.5" cy="18" r="2.4" stroke="currentColor" stroke-width="1.7" />
          <path d="M8.7 10.9 15.3 7.2M8.7 13.1l6.6 3.7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
        </svg>
      </button>
      <button class="tool" :disabled="!loaded" :title="t('app.settings')" @click="openSettings">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
          <circle cx="16" cy="7" r="2" stroke="currentColor" stroke-width="1.7" />
          <circle cx="10" cy="12" r="2" stroke="currentColor" stroke-width="1.7" />
          <circle cx="18" cy="17" r="2" stroke="currentColor" stroke-width="1.7" />
        </svg>
      </button>
      <ShareMenu :open="shareOpen" @update:open="shareOpen = $event" @toast="showToast" />
    </div>

    <main class="stage">
      <section v-if="loaded && !state.settings.search.hidden" class="top">
        <SearchBar ref="searchRef" @submit="onSearch" @add-engine="addEngineOpen = true" />
      </section>

      <div v-if="loadError" class="load-error" role="alert">
        <p>{{ t('app.loadFailed') }}</p>
        <div class="load-actions">
          <button class="ui-btn primary" @click="onRetryLoad">{{ t('app.retry') }}</button>
          <button class="ui-btn" @click="onExportRaw">{{ t('app.exportRaw') }}</button>
        </div>
      </div>
      <ContributionGraph v-else-if="loaded && !full" @pick="onPick" />
      <MonthCalendar v-else-if="loaded" @pick="onPick" />
      <div v-else class="loading">{{ t('app.loading') }}</div>
    </main>

    <SettingsDrawer v-model:open="drawerOpen" @add-engine="addEngineOpen = true" />
    <AddEnginePanel v-model:open="addEngineOpen" />
    <DayPopover :date-key="pick?.dateKey ?? null" :rect="pick?.rect ?? null" @close="pick = null" />

    <!-- 写入失败时如实提示「尚未保存」，op 已在 outbox 里自动重试 -->
    <p v-if="saveFailed && loaded" class="toast save-warning" role="status">{{ t('app.unsaved') }}</p>

    <Transition name="toast">
      <p v-if="toast" class="toast" role="status">{{ toast }}</p>
    </Transition>
  </div>
</template>

<style scoped>
.page {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  isolation: isolate;
}

.bg-layer {
  position: fixed;
  inset: -80px;
  z-index: 0;
  background-size: cover;
  background-position: center;
  filter: blur(var(--bg-blur));
  transition: background 0.4s ease, filter 0.25s ease;
}

.bg-dim {
  position: fixed;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  transition: background 0.3s ease;
}

.toolbar {
  position: fixed;
  top: 18px;
  inset-inline-end: 20px;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 10px;
}

.tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-soft);
  box-shadow: var(--shadow-card);
  -webkit-backdrop-filter: blur(var(--surface-blur)) saturate(150%);
  backdrop-filter: blur(var(--surface-blur)) saturate(150%);
  transition: color 0.16s ease, transform 0.16s ease, background 0.16s ease;
}

.tool:hover {
  color: var(--text);
  transform: translateY(-1px);
}

.tool:active {
  transform: scale(0.96);
}

.tool:disabled {
  opacity: 0.45;
  cursor: default;
  transform: none;
}

.tool svg {
  width: 18px;
  height: 18px;
}

.stage {
  position: relative;
  z-index: 2;
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  width: min(1160px, calc(100vw - 48px));
  margin: 0 auto;
  /* 顶部留出固定工具栏（时钟 + 按钮）的高度，避免内容钻到它下面 */
  padding: 68px 0 34px;
}

.top {
  flex: none;
  /* 搜索框与热力图之间的呼吸空间 */
  margin-bottom: clamp(20px, 3.2vh, 32px);
}

.loading {
  padding: 40px 0;
  text-align: center;
  font-size: 13px;
  color: var(--text-soft);
  animation: pulse 1.4s ease-in-out infinite;
}

.load-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 32px 24px;
  margin: 0 auto;
  max-width: 480px;
  text-align: center;
  font-size: 13px;
  color: var(--text);
}

.load-actions {
  display: flex;
  gap: 10px;
}

/* ---------- 整页日历模式 ---------- */

.page.is-full {
  height: 100vh;
  overflow: hidden;
}

.page.is-full .stage {
  justify-content: flex-start;
  width: min(1400px, calc(100vw - 48px));
  height: 100vh;
  padding: 62px 0 22px;
}

.page.is-full .top {
  margin-bottom: 14px;
}

/* 整页模式下搜索框的基准宽度收窄，宽度比例仍由 --search-scale 控制 */
.page.is-full :deep(.search-wrap) {
  --search-max: 520px;
}

.page.is-full :deep(.search) {
  height: 46px;
}

.page.is-full :deep(.search .input) {
  font-size: 14px;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 1;
  }
}

/* ---------- 分享反馈 ---------- */

.toast {
  position: fixed;
  bottom: 28px;
  left: 50%;
  z-index: 90;
  padding: 9px 16px;
  border-radius: 11px;
  border: 1px solid var(--border);
  background: var(--surface-raised);
  color: var(--text);
  font-size: 12.5px;
  box-shadow: var(--shadow-float);
  -webkit-backdrop-filter: blur(18px) saturate(150%);
  backdrop-filter: blur(18px) saturate(150%);
  transform: translateX(-50%);
  pointer-events: none;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.save-warning {
  bottom: 72px;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}
</style>
