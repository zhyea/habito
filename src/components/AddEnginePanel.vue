<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import EngineIcon from './EngineIcon.vue'
import { t } from '../i18n'
import {
  DEFAULT_ICON_FONT,
  ICON_FONT_MAX,
  ICON_FONT_MIN,
  MAX_CUSTOM_ENGINES,
  allEngines,
  normalizeCustomEngine,
  type SearchEngine,
} from '../lib/search'
import { state } from '../store/habito'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>()

type Tab = 'default' | 'custom'
const tab = ref<Tab>('custom')
const error = ref('')
const draft = reactive({
  name: '',
  url: '',
  iconText: '',
  iconFontSize: DEFAULT_ICON_FONT,
  iconColor: '',
})

/** 默认 tab 的预设图标：点一下等于填好文字与颜色，仍可在自定义 tab 里微调 */
const PRESETS = [
  { iconText: '搜', iconColor: '#4f7cff' },
  { iconText: '星', iconColor: '#8b5cf6' },
  { iconText: '火', iconColor: '#ef4444' },
  { iconText: '书', iconColor: '#12b886' },
  { iconText: '云', iconColor: '#0ea5e9' },
  { iconText: '游', iconColor: '#f59e0b' },
  { iconText: '工', iconColor: '#ec4899' },
  { iconText: 'Q', iconColor: '#64748b' },
]

const SWATCHES = [
  '#ef4444', '#f59e0b', '#eab308', '#22c55e', '#14b8a6',
  '#06b6d4', '#3b82f6', '#6366f1', '#a855f7', '#ec4899',
]

const isAutoIcon = computed(() => !draft.iconText.trim() && !draft.iconColor)

/** 复用 EngineIcon 做实时预览，所见即所得 */
const preview = computed<SearchEngine>(() => ({
  id: 'preview',
  name: draft.name || '?',
  url: 'https://preview.test/?q=%s',
  color: draft.iconColor || '#4f7cff',
  glyph: draft.name.trim().slice(0, 2) || '?',
  custom: true,
  iconText: draft.iconText.trim().slice(0, 2) || undefined,
  iconFontSize: draft.iconFontSize,
  iconColor: draft.iconColor || undefined,
}))

watch(() => props.open, open => {
  if (!open) return
  tab.value = 'custom'
  error.value = ''
  draft.name = ''
  draft.url = ''
  draft.iconText = ''
  draft.iconFontSize = DEFAULT_ICON_FONT
  draft.iconColor = ''
})

function selectPreset(preset: { iconText: string; iconColor: string }): void {
  draft.iconText = preset.iconText
  draft.iconColor = preset.iconColor
}

function useAutoIcon(): void {
  draft.iconText = ''
  draft.iconColor = ''
}

function submit(): void {
  const engine = normalizeCustomEngine(draft, allEngines(state.settings.customEngines))
  if (!engine) {
    error.value = t('drawer.search.customInvalid')
    return
  }
  state.settings.customEngines.push(engine)
  // 添加完直接切过去，和官网「添加即选中」一致
  state.settings.searchEngine = engine.id
  emit('update:open', false)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="open" class="mask" @click.self="emit('update:open', false)">
        <aside class="panel" role="dialog" aria-modal="true" :aria-label="t('addEngine.title')">
          <header class="head">
            <span>{{ t('addEngine.title') }}</span>
            <button class="close" type="button" :aria-label="t('common.close')" @click="emit('update:open', false)">×</button>
          </header>

          <div class="body">
            <div class="tabs" role="tablist">
              <button
                type="button"
                role="tab"
                :class="{ on: tab === 'default' }"
                :aria-selected="tab === 'default'"
                @click="tab = 'default'"
              >
                {{ t('addEngine.tab.default') }}
              </button>
              <button
                type="button"
                role="tab"
                :class="{ on: tab === 'custom' }"
                :aria-selected="tab === 'custom'"
                @click="tab = 'custom'"
              >
                {{ t('addEngine.tab.custom') }}
              </button>
            </div>

            <label class="field">
              <span>{{ t('drawer.search.customName') }}</span>
              <input v-model="draft.name" class="ui-input block" maxlength="16" @keyup.enter="submit" />
            </label>
            <label class="field">
              <span>{{ t('drawer.search.customUrl') }}</span>
              <input v-model="draft.url" class="ui-input block" spellcheck="false" @keyup.enter="submit" />
            </label>

            <div class="field">
              <span>{{ t('addEngine.pickIcon') }}</span>
              <div class="icon-preview">
                <EngineIcon :engine="preview" :size="48" />
                <span class="icon-note">{{ isAutoIcon ? t('addEngine.iconAuto') : t('addEngine.iconManual') }}</span>
              </div>
            </div>

            <div v-if="tab === 'default'" class="presets">
              <button
                type="button"
                class="preset auto"
                :class="{ on: isAutoIcon }"
                :aria-label="t('addEngine.iconAuto')"
                @click="useAutoIcon"
              >
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.7" />
                  <path d="M3 12h18M12 3c2.6 2.4 4 5.5 4 9s-1.4 6.6-4 9c-2.6-2.4-4-5.5-4-9s1.4-6.6 4-9Z" stroke="currentColor" stroke-width="1.5" />
                </svg>
              </button>
              <button
                v-for="preset in PRESETS"
                :key="preset.iconText"
                type="button"
                class="preset"
                :class="{ on: draft.iconText === preset.iconText && draft.iconColor === preset.iconColor }"
                :style="{ background: preset.iconColor }"
                :aria-label="preset.iconText"
                @click="selectPreset(preset)"
              >
                {{ preset.iconText }}
              </button>
            </div>

            <template v-else>
              <label class="field">
                <span>{{ t('addEngine.iconText') }}</span>
                <input v-model="draft.iconText" class="ui-input block" maxlength="2" />
              </label>

              <div class="field">
                <div class="field-head">
                  <span>{{ t('addEngine.fontSize') }}</span>
                  <b>{{ draft.iconFontSize }}</b>
                </div>
                <input
                  v-model.number="draft.iconFontSize"
                  class="slider block"
                  type="range"
                  :min="ICON_FONT_MIN"
                  :max="ICON_FONT_MAX"
                />
              </div>

              <div class="field">
                <span>{{ t('addEngine.color') }}</span>
                <div class="swatches">
                  <button
                    v-for="color in SWATCHES"
                    :key="color"
                    type="button"
                    class="swatch"
                    :class="{ on: draft.iconColor === color }"
                    :style="{ background: color, color: color }"
                    :aria-label="color"
                    @click="draft.iconColor = color"
                  />
                </div>
              </div>
            </template>

            <p v-if="error" class="error">{{ error }}</p>
            <button
              type="button"
              class="confirm"
              :disabled="state.settings.customEngines.length >= MAX_CUSTOM_ENGINES"
              @click="submit"
            >
              {{ t('addEngine.confirm') }}
            </button>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  justify-content: flex-end;
  background: rgba(0, 0, 0, 0.34);
}

.panel {
  display: flex;
  width: min(380px, 92vw);
  height: 100%;
  flex-direction: column;
  background: var(--surface-raised, #fff);
  border-inline-start: 1px solid var(--border, rgba(0, 0, 0, 0.1));
  box-shadow: var(--shadow-float, 0 12px 40px rgba(0, 0, 0, 0.2));
  color: var(--text, #1c1c1e);
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 58px;
  padding: 0 20px;
  border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.1));
  font-size: 16px;
  font-weight: 600;
}

.close {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  color: var(--text-dim, #8e8e93);
  font-size: 20px;
  line-height: 1;
}

.close:hover {
  background: var(--surface-2, rgba(0, 0, 0, 0.06));
  color: var(--text, #1c1c1e);
}

.body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 20px 28px;
}

.tabs {
  display: flex;
  gap: 22px;
  margin-bottom: 20px;
  border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.1));
}

.tabs button {
  padding: 0 0 10px;
  border-bottom: 2px solid transparent;
  color: var(--text-dim, #8e8e93);
  font-size: 13px;
}

.tabs button.on {
  border-bottom-color: var(--accent, #4f7cff);
  color: var(--accent, #4f7cff);
  font-weight: 600;
}

.field {
  display: block;
  margin-bottom: 17px;
  color: var(--text-soft, #636366);
  font-size: 12.5px;
}

.field > span {
  display: block;
  margin-bottom: 7px;
}

.ui-input {
  height: 36px;
  padding: 0 10px;
  border-radius: 9px;
  border: 1px solid var(--border, rgba(0, 0, 0, 0.14));
  background: var(--surface-2, rgba(0, 0, 0, 0.04));
  color: var(--text, #1c1c1e);
  font-size: 13px;
  font-family: inherit;
}

.ui-input:focus {
  outline: none;
  border-color: var(--accent, #4f7cff);
}

.field-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 8px;
}

.field-head b {
  color: var(--accent, #4f7cff);
  font-variant-numeric: tabular-nums;
}

.slider {
  width: 100%;
  accent-color: var(--accent, #4f7cff);
}

.icon-preview {
  display: flex;
  align-items: center;
  gap: 12px;
}

.icon-note {
  color: var(--text-dim, #8e8e93);
  font-size: 12px;
}

.presets {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 9px;
  margin-bottom: 18px;
}

.preset {
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 1;
  border-radius: 12px;
  color: #fff;
  font-size: 16px;
  font-weight: 700;
  transition: transform 0.14s ease, box-shadow 0.14s ease;
}

.preset:hover {
  transform: translateY(-2px);
}

.preset.on {
  box-shadow: 0 0 0 2px var(--accent, #4f7cff), 0 0 0 4px var(--surface-raised, #fff);
}

.preset.auto {
  background: var(--surface-2, rgba(0, 0, 0, 0.06));
  color: var(--text-soft, #636366);
}

.preset svg {
  width: 22px;
  height: 22px;
}

.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
}

.swatch {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
}

.swatch.on {
  box-shadow: 0 0 0 2px var(--surface-raised, #fff), 0 0 0 4px currentColor;
}

.error {
  margin: 0 0 12px;
  color: #ef4444;
  font-size: 12px;
}

.confirm {
  width: 100%;
  height: 40px;
  border-radius: 10px;
  background: var(--accent, #4f7cff);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
}

.confirm:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.16s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
