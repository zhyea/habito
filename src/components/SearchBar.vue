<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import EngineIcon from './EngineIcon.vue'
import { engineLabel, t } from '../i18n'
import { allEngines } from '../lib/search'
import { loaded, state } from '../store/habito'

const emit = defineEmits<{
  (e: 'submit', query: string): void
  (e: 'addEngine'): void
}>()

/** 「保留搜索框内容」用 sessionStorage：标签页关闭即清，后退/刷新仍能恢复 */
const QUERY_KEY = 'habito:search-query'

const wrap = ref<HTMLElement | null>(null)
const input = ref<HTMLInputElement | null>(null)
const query = ref('')
const focused = ref(false)
/** 引擎选择条展开状态：默认收起，避免空白标签页一上来就有浮层 */
const panelOpen = ref(false)

/** 隐藏类别后引擎条必须同步收起，否则焦点光圈会一直亮着 */
const panelVisible = computed(() => panelOpen.value && !state.settings.search.hideCategories)

/** initHabito 是异步的，存档就绪后再恢复一次输入内容 */
let queryRestored = false
watch(
  () => [loaded.value, state.settings.search.keepQuery] as const,
  ([isLoaded, keep]) => {
    if (!isLoaded || !keep || queryRestored) return
    queryRestored = true
    try {
      query.value = sessionStorage.getItem(QUERY_KEY) ?? ''
    } catch {
      /* 隐私模式可能禁用 sessionStorage */
    }
  },
  { immediate: true },
)

/** 已明确关闭「保留搜索框内容」时清掉旧副本，避免下次重新启用时把旧词又恢复回来 */
watch(
  () => state.settings.search.keepQuery,
  (keep, previous) => {
    if (keep || previous !== true) return
    try {
      sessionStorage.removeItem(QUERY_KEY)
    } catch {
      /* 隐私模式可能禁用 sessionStorage */
    }
  },
)

/** 已添加的内置引擎 + 自定义，和设置抽屉用同一份列表与顺序 */
const engines = computed(() => allEngines(state.settings.customEngines, state.settings.addedEngines))

const currentEngine = computed(
  () => engines.value.find(engine => engine.id === state.settings.searchEngine) ?? engines.value[0],
)

function submit(): void {
  const text = query.value.trim()
  if (!text) return
  const keep = state.settings.search.keepQuery
  try {
    if (keep) sessionStorage.setItem(QUERY_KEY, text)
    else sessionStorage.removeItem(QUERY_KEY)
  } catch {
    /* 隐私模式可能禁用 sessionStorage，不影响本次搜索 */
  }
  emit('submit', text)
  if (!keep) query.value = ''
}

function focus(): void {
  input.value?.focus()
  input.value?.select()
}

function clearQuery(): void {
  query.value = ''
  // 主动清空要把持久副本一起删掉，否则刷新后旧内容又回来
  try {
    sessionStorage.removeItem(QUERY_KEY)
  } catch {
    /* 隐私模式可能禁用 sessionStorage */
  }
  focus()
}

function pickEngine(id: string): void {
  state.settings.searchEngine = id
  panelOpen.value = false
  focus()
}

/** 面板开着时 Esc 只收起面板；没开则不拦截，交给整页的 Esc 逻辑 */
function onEscape(event: KeyboardEvent): void {
  if (!panelVisible.value) return
  event.stopPropagation()
  panelOpen.value = false
  focus()
}

/** 点击搜索框以外的区域收起引擎条 */
function onPointerDown(event: PointerEvent): void {
  if (!panelVisible.value) return
  if (wrap.value?.contains(event.target as Node)) return
  panelOpen.value = false
}

onMounted(() => document.addEventListener('pointerdown', onPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown))

defineExpose({ focus })
</script>

<template>
  <!-- Esc 绑在整个搜索区域：引擎列表渲染在 form 外，只绑 form 时在列表上按 Esc 无效 -->
  <div ref="wrap" class="search-wrap" @keydown.esc="onEscape">
    <form
      class="search"
      :class="{
        focused,
        open: panelVisible,
        'no-shadow': !state.settings.search.shadow,
        'has-submit': !state.settings.search.hideSubmit,
      }"
      role="search"
      @submit.prevent="submit"
    >
      <button
        v-if="!state.settings.search.hideCategories"
        class="engine-btn"
        type="button"
        :aria-label="t('search.engine')"
        aria-haspopup="listbox"
        :aria-expanded="panelVisible"
        @click="panelOpen = !panelOpen"
      >
        <EngineIcon :engine="currentEngine" :size="22" />
        <svg class="caret" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M3 4.5 6 7.5 9 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>

      <input
        ref="input"
        v-model="query"
        class="input"
        type="text"
        :placeholder="t('search.placeholder')"
        autocomplete="off"
        spellcheck="false"
        @focus="focused = true"
        @blur="focused = false"
      />

      <button v-if="query" class="clear" type="button" :aria-label="t('common.close')" @click="clearQuery">
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </button>

      <!-- 用 v-show 而非 v-if：保留 DOM 里的 submit 按钮，隐藏后 Enter 仍能提交表单 -->
      <button
        v-show="!state.settings.search.hideSubmit"
        class="submit"
        type="submit"
        :aria-label="t('search.submit')"
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.2" stroke="currentColor" stroke-width="1.9" />
          <path d="M15.3 15.3 20 20" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
        </svg>
      </button>
    </form>

    <Transition name="pop">
      <div v-if="panelVisible" class="engines" role="listbox" :aria-label="t('search.engine')">
        <button
          v-for="engine in engines"
          :key="engine.id"
          class="engine-item"
          type="button"
          role="option"
          :aria-selected="engine.id === state.settings.searchEngine"
          :class="{ on: engine.id === state.settings.searchEngine }"
          @click="pickEngine(engine.id)"
        >
          <EngineIcon :engine="engine" :size="30" />
          <span class="engine-name">{{ engineLabel(engine) }}</span>
        </button>
        <button
          class="engine-item add"
          type="button"
          :aria-label="t('search.engine.add')"
          @click="emit('addEngine')"
        >
          <span class="add-icon">+</span>
          <span class="engine-name">{{ t('search.engine.add') }}</span>
        </button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.search-wrap {
  position: relative;
  z-index: 5;
  /* --search-max 由整页模式覆盖；--search-scale 是设置项里的「大小」 */
  width: min(calc(var(--search-max, 680px) * var(--search-scale, 1)), 100%);
  margin: 0 auto;
}

.search {
  /* 搜索框固定白底：内部墨色与控件配色不跟随明暗主题，保证白底可读 */
  --search-ink: #17171c;
  --search-ink-soft: #565664;
  --search-ink-dim: #8b8b99;
  --search-hover-bg: rgba(16, 16, 24, 0.06);
  --search-border: rgba(16, 16, 24, 0.08);
  --search-action-bg: #1c1c1e;
  --search-action-bg-hover: #2f2f33;
  --search-action-bg-active: #0f0f11;
  --search-action-fg: #ffffff;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 54px;
  padding: 0 10px 0 9px;
  border-radius: var(--search-radius, 12px);
  background: var(--search-bg);
  border: 1px solid var(--search-border);
  overflow: hidden;
  color: var(--search-ink);
  box-shadow: var(--shadow-card);
  -webkit-backdrop-filter: blur(var(--surface-blur)) saturate(160%);
  backdrop-filter: blur(var(--surface-blur)) saturate(160%);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
  animation: rise 0.55s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.search.focused,
.search.open {
  border-color: var(--accent);
  box-shadow: 0 0 0 3.5px var(--accent-soft), var(--shadow-card);
}

/* 关掉投影后仍保留聚焦/展开时的光圈，否则会失去焦点反馈 */
.search.no-shadow {
  box-shadow: none;
}

.search.no-shadow.focused,
.search.no-shadow.open {
  box-shadow: 0 0 0 3.5px var(--accent-soft);
}

/* ---------- 引擎图标按钮 ---------- */

.engine-btn {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
  height: 34px;
  padding: 0 5px 0 5px;
  border-radius: 9px;
  color: var(--search-ink-dim);
  transition: background 0.16s ease, color 0.16s ease;
}

.engine-btn:hover {
  background: var(--search-hover-bg);
  color: var(--search-ink-soft);
}

.caret {
  width: 11px;
  height: 11px;
  flex: none;
  transition: transform 0.18s ease;
}

.search.open .caret {
  transform: rotate(180deg);
}

/* ---------- 输入区 ---------- */

.input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  outline: none;
  font-size: 15.5px;
  letter-spacing: 0.005em;
}

.input::placeholder {
  color: var(--search-ink-dim);
}

.clear {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  flex: none;
  border-radius: 7px;
  color: var(--search-ink-dim);
  transition: background 0.16s ease, color 0.16s ease;
}

.clear:hover {
  background: var(--search-hover-bg);
  color: var(--search-ink);
}

.clear svg {
  width: 14px;
  height: 14px;
}

/* 显示提交按钮时贴齐搜索框末端，让深色按钮成为胶囊的一整块端头 */
.search.has-submit {
  padding-inline-end: 0;
}

/* 右端提交按钮：与搜索框等高、贴右缘的实心胶囊端头 */
.submit {
  display: grid;
  place-items: center;
  width: 58px;
  height: 100%;
  flex: none;
  border-radius: 0 var(--search-radius, 12px) var(--search-radius, 12px) 0;
  background: var(--search-action-bg);
  color: var(--search-action-fg);
  transition: background 0.16s ease, transform 0.16s ease;
}

:dir(rtl) .submit {
  border-radius: var(--search-radius, 12px) 0 0 var(--search-radius, 12px);
}

.submit:hover {
  background: var(--search-action-bg-hover);
}

.submit:active {
  background: var(--search-action-bg-active);
  transform: scale(0.97);
}

.submit svg {
  width: 23px;
  height: 23px;
}

/* ---------- 引擎选择条 ---------- */

.engines {
  position: absolute;
  inset-inline: 0;
  top: calc(100% + 8px);
  display: flex;
  /* 引擎较多或窄屏时换行，避免单行挤出容器；每项保留最小可点击宽度 */
  flex-wrap: wrap;
  gap: 4px;
  max-height: 232px;
  overflow-y: auto;
  padding: 6px;
  border-radius: 14px;
  background: var(--surface-raised);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-float);
  -webkit-backdrop-filter: blur(18px) saturate(150%);
  backdrop-filter: blur(18px) saturate(150%);
}

.engine-item {
  display: flex;
  flex: 1 1 56px;
  min-width: 56px;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 9px 4px 8px;
  border-radius: 10px;
  color: var(--text-soft);
  transition: background 0.16s ease, color 0.16s ease;
}

.engine-item:hover {
  background: var(--surface-2);
  color: var(--text);
}

.engine-item.on {
  background: var(--accent-soft);
  color: var(--accent);
}

.add-icon {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  border: 1px dashed var(--border);
  color: var(--text-dim);
  font-size: 19px;
  font-weight: 400;
  line-height: 1;
}

.engine-name {
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 11.5px;
  font-weight: 500;
}

.pop-enter-active {
  transition: opacity 0.16s ease, transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}

.pop-leave-active {
  transition: opacity 0.12s ease, transform 0.12s ease;
}

.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
</style>
