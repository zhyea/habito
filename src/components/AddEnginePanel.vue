<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import EngineIcon from './EngineIcon.vue'
import { engineDescription, engineLabel, t } from '../i18n'
import { fileToIconDataUrl } from '../lib/image'
import {
  DEFAULT_ICON_FONT,
  ICON_FONT_MAX,
  ICON_FONT_MIN,
  MAX_CUSTOM_ENGINES,
  SEARCH_ENGINES,
  allEngines,
  isLocalIcon,
  normalizeAddedEngines,
  normalizeCustomEngine,
  type CustomEngineInput,
  type SearchEngine,
} from '../lib/search'
import { state } from '../store/habito'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>()

type Tab = 'default' | 'custom'
type IconMode = 'color' | 'local'

const tab = ref<Tab>('default')
const iconMode = ref<IconMode>('color')
const error = ref('')
const helpOpen = ref(false)

/** 颜色圆点：前 8 个是预设，最后一个彩虹圆点调系统取色器 */
const SWATCHES = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#5856d6', '#ff2d55']
const DEFAULT_ICON_COLOR = SWATCHES[0]

const draft = reactive({
  name: '',
  url: '',
  icon: '',
  iconText: '',
  iconFontSize: DEFAULT_ICON_FONT,
  iconColor: DEFAULT_ICON_COLOR,
})

const fileInput = ref<HTMLInputElement | null>(null)
const colorInput = ref<HTMLInputElement | null>(null)

const isCustomColor = computed(() => !SWATCHES.includes(draft.iconColor))
const customFull = computed(() => state.settings.customEngines.length >= MAX_CUSTOM_ENGINES)

/** 纯色图标实时预览：复刻最终落到引擎条上的样子（无文字时是纯色块） */
const preview = computed<SearchEngine>(() => ({
  id: 'preview',
  name: draft.name.trim() || '?',
  url: 'https://preview.test/?q=%s',
  color: draft.iconColor,
  glyph: '',
  custom: true,
  icon: iconMode.value === 'local' ? draft.icon || undefined : undefined,
  iconText: iconMode.value === 'color' ? draft.iconText.trim().slice(0, 2) || undefined : undefined,
  iconFontSize: draft.iconFontSize,
  iconColor: iconMode.value === 'color' ? draft.iconColor : undefined,
}))

function resetDraft(): void {
  tab.value = 'default'
  iconMode.value = 'color'
  error.value = ''
  helpOpen.value = false
  draft.name = ''
  draft.url = ''
  draft.icon = ''
  draft.iconText = ''
  draft.iconFontSize = DEFAULT_ICON_FONT
  draft.iconColor = DEFAULT_ICON_COLOR
}

watch(() => props.open, open => {
  if (open) resetDraft()
})

watch(tab, () => {
  error.value = ''
})

function isAdded(id: string): boolean {
  return state.settings.addedEngines.includes(id)
}

/** 默认页点「添加」：只加入引擎列表，不改当前选中的引擎；按钮随即变「已添加」 */
function addBuiltin(id: string): void {
  if (isAdded(id)) return
  state.settings.addedEngines = normalizeAddedEngines([...state.settings.addedEngines, id])
}

function chooseLocalIcon(): void {
  // 已经选过本地图片且当前不在本地模式时只切回预览；要换图再点一次
  if (draft.icon && iconMode.value !== 'local') {
    iconMode.value = 'local'
    error.value = ''
    return
  }
  fileInput.value?.click()
}

async function onIconFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    draft.icon = await fileToIconDataUrl(file, 128)
    iconMode.value = 'local'
    error.value = ''
  } catch {
    error.value = t('addEngine.iconError')
  }
}

function syncCustomColor(event: Event): void {
  draft.iconColor = (event.target as HTMLInputElement).value
}

function submit(): void {
  const payload: CustomEngineInput = iconMode.value === 'local'
    ? { name: draft.name, url: draft.url, icon: draft.icon }
    : {
      name: draft.name,
      url: draft.url,
      iconText: draft.iconText,
      iconFontSize: draft.iconFontSize,
      iconColor: draft.iconColor,
    }
  if (iconMode.value === 'local' && !isLocalIcon(draft.icon)) {
    error.value = t('addEngine.iconRequired')
    return
  }
  const engine = normalizeCustomEngine(payload, allEngines(state.settings.customEngines, state.settings.addedEngines))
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
            <span class="title">{{ t('addEngine.title') }}</span>
            <button class="close" type="button" :aria-label="t('common.close')" @click="emit('update:open', false)">×</button>
          </header>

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

          <!-- 默认：内置引擎目录，已添加的显示绿色对勾与「已添加」 -->
          <div v-if="tab === 'default'" class="body is-default" role="tabpanel">
            <ul class="catalog">
              <li v-for="engine in SEARCH_ENGINES" :key="engine.id" class="engine-card">
                <div class="card-head">
                  <span class="card-icon">
                    <EngineIcon :engine="engine" :size="40" />
                    <span v-if="isAdded(engine.id)" class="badge" aria-hidden="true">
                      <svg viewBox="0 0 16 16" fill="none">
                        <path d="M3.5 8.5 6.8 11.6 12.5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
                      </svg>
                    </span>
                  </span>
                  <span class="card-name">{{ engineLabel(engine) }}</span>
                </div>
                <p class="card-desc">{{ engineDescription(engine) }}</p>
                <div class="card-foot">
                  <button v-if="isAdded(engine.id)" class="card-btn" type="button" disabled>
                    {{ t('addEngine.added') }}
                  </button>
                  <button v-else class="card-btn" type="button" @click="addBuiltin(engine.id)">
                    {{ t('search.engine.add') }}
                  </button>
                </div>
              </li>
            </ul>
            <p class="catalog-end">{{ t('addEngine.noMore') }}</p>
          </div>

          <!-- 自定义：名称 / 网址 / 纯色或本地图标 -->
          <div v-else class="body" role="tabpanel">
            <div class="form">
              <label class="field">
                <span class="field-label">{{ t('addEngine.nameLabel') }}</span>
                <input
                  v-model="draft.name"
                  class="input-underline"
                  maxlength="16"
                  :placeholder="t('addEngine.namePlaceholder')"
                />
              </label>

              <div class="field">
                <span class="field-label row">
                  {{ t('addEngine.urlLabel') }}
                  <button
                    type="button"
                    class="help"
                    :aria-label="t('addEngine.urlHelp')"
                    :aria-expanded="helpOpen"
                    @click="helpOpen = !helpOpen"
                  >?</button>
                </span>
                <p v-if="helpOpen" class="help-text">{{ t('addEngine.urlHelp') }}</p>
                <textarea
                  v-model="draft.url"
                  class="url-box"
                  rows="2"
                  spellcheck="false"
                  :placeholder="t('addEngine.urlPlaceholder')"
                />
              </div>

              <div class="field">
                <span class="field-label">{{ t('addEngine.pickIcon') }}</span>
                <div class="icon-picker">
                  <button
                    type="button"
                    class="icon-choice"
                    :class="{ on: iconMode === 'color' }"
                    :aria-pressed="iconMode === 'color'"
                    @click="iconMode = 'color'"
                  >
                    <span class="choice-box tinted">
                      <EngineIcon :engine="preview" :size="48" />
                    </span>
                    <span class="choice-label">{{ t('addEngine.iconPlain') }}</span>
                  </button>
                  <button
                    type="button"
                    class="icon-choice"
                    :class="{ on: iconMode === 'local' }"
                    :aria-pressed="iconMode === 'local'"
                    @click="chooseLocalIcon"
                  >
                    <span class="choice-box local">
                      <img v-if="draft.icon" :src="draft.icon" alt="" />
                      <svg v-else viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
                      </svg>
                    </span>
                    <span class="choice-label">{{ t('addEngine.iconLocal') }}</span>
                  </button>
                  <input ref="fileInput" class="sr-input" type="file" accept="image/*" @change="onIconFile" />
                </div>
              </div>

              <div v-if="iconMode === 'color'" class="icon-config">
                <label class="mini-field">
                  <span class="mini-label">{{ t('addEngine.iconText') }}</span>
                  <input
                    v-model="draft.iconText"
                    class="input-underline"
                    maxlength="2"
                    :placeholder="t('addEngine.iconTextPlaceholder')"
                  />
                </label>

                <div class="mini-field">
                  <span class="mini-label">{{ t('addEngine.fontSize') }}</span>
                  <div class="slider-row">
                    <input
                      v-model.number="draft.iconFontSize"
                      class="ui-range"
                      type="range"
                      :min="ICON_FONT_MIN"
                      :max="ICON_FONT_MAX"
                      :aria-label="t('addEngine.fontSize')"
                    />
                    <span class="slider-value">{{ draft.iconFontSize }}</span>
                  </div>
                </div>

                <div class="mini-field">
                  <span class="mini-label">{{ t('addEngine.color') }}</span>
                  <div class="swatches">
                    <button
                      v-for="color in SWATCHES"
                      :key="color"
                      type="button"
                      class="swatch"
                      :class="{ on: draft.iconColor.toLowerCase() === color }"
                      :style="{ background: color }"
                      :aria-label="color"
                      @click="draft.iconColor = color"
                    >
                      <svg v-if="draft.iconColor.toLowerCase() === color" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path d="M3.5 8.5 6.8 11.6 12.5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      class="swatch rainbow"
                      :class="{ on: isCustomColor }"
                      :aria-label="t('addEngine.customColor')"
                      @click="colorInput?.click()"
                    >
                      <svg v-if="isCustomColor" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path d="M3.5 8.5 6.8 11.6 12.5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
                      </svg>
                    </button>
                    <input
                      ref="colorInput"
                      class="sr-input"
                      type="color"
                      :value="draft.iconColor"
                      @input="syncCustomColor"
                    />
                  </div>
                </div>
              </div>

              <p v-if="error" class="error">{{ error }}</p>

              <div class="actions">
                <button type="button" class="confirm" :disabled="customFull" @click="submit">
                  {{ t('addEngine.confirm') }}
                </button>
                <button type="button" class="cancel" @click="emit('update:open', false)">
                  {{ t('addEngine.cancel') }}
                </button>
              </div>
            </div>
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
  /* 高于设置抽屉（80/81）：从抽屉点「+ 添加」打开时面板必须盖在抽屉之上 */
  z-index: 85;
  display: flex;
  justify-content: flex-end;
  background: rgba(0, 0, 0, 0.34);
}

.panel {
  display: flex;
  width: min(420px, 94vw);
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
  padding: 22px 22px 12px;
}

.title {
  font-size: 20px;
  font-weight: 500;
  letter-spacing: 0.01em;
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

.tabs {
  display: flex;
  gap: 26px;
  padding: 0 22px;
  border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.1));
}

.tabs button {
  padding: 8px 0 10px;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  color: var(--text-dim, #8e8e93);
  font-size: 14px;
}

.tabs button.on {
  border-bottom-color: var(--text, #1c1c1e);
  color: var(--text, #1c1c1e);
  font-weight: 500;
}

.body {
  flex: 1;
  overflow-y: auto;
}

.body.is-default {
  background: var(--surface-2, rgba(0, 0, 0, 0.05));
}

/* ---------- 默认引擎目录 ---------- */

.catalog {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin: 0;
  padding: 16px 16px 0;
  list-style: none;
}

.engine-card {
  padding: 16px 16px 14px;
  border-radius: 14px;
  border: 1px solid var(--border, rgba(0, 0, 0, 0.06));
  background: var(--card, #fff);
  box-shadow: 0 2px 10px rgba(18, 18, 40, 0.05);
}

.card-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.card-icon {
  position: relative;
  display: grid;
  place-items: center;
  width: 50px;
  height: 50px;
  flex: none;
  border-radius: 13px;
  background: #fff;
  box-shadow: 0 2px 8px rgba(18, 18, 40, 0.12);
}

.badge {
  position: absolute;
  right: -3px;
  bottom: -3px;
  display: grid;
  place-items: center;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  border: 2px solid #fff;
  background: #22c55e;
  color: #fff;
}

.badge svg {
  width: 10px;
  height: 10px;
}

.card-name {
  font-size: 15px;
  font-weight: 500;
  color: var(--text, #1c1c1e);
}

.card-desc {
  display: -webkit-box;
  margin: 8px 0 12px;
  overflow: hidden;
  color: var(--text-dim, #8e8e93);
  font-size: 12.5px;
  line-height: 1.55;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.card-foot {
  display: flex;
  justify-content: flex-end;
}

.card-btn {
  min-width: 78px;
  height: 32px;
  padding: 0 18px;
  border-radius: 8px;
  border: 1px solid var(--border-strong, rgba(0, 0, 0, 0.16));
  background: var(--card, #fff);
  color: var(--text-soft, #565664);
  font-size: 13px;
  transition: background 0.16s ease, border-color 0.16s ease;
}

.card-btn:hover {
  background: var(--surface-2, rgba(0, 0, 0, 0.05));
}

.card-btn:disabled {
  border-color: var(--border, rgba(0, 0, 0, 0.08));
  background: transparent;
  color: var(--text-dim, #8e8e93);
  cursor: default;
}

.catalog-end {
  padding: 18px 0 24px;
  text-align: center;
  color: var(--text-dim, #8e8e93);
  font-size: 12.5px;
}

/* ---------- 自定义引擎表单 ---------- */

.form {
  padding: 18px 22px 28px;
}

.field {
  display: block;
  margin-bottom: 20px;
}

.field-label {
  display: block;
  margin-bottom: 4px;
  color: var(--text-soft, #565664);
  font-size: 13px;
}

.field-label.row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.help {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 1px solid var(--text-dim, #8e8e93);
  color: var(--text-dim, #8e8e93);
  font-size: 10px;
  line-height: 1;
}

.help:hover {
  border-color: var(--text-soft, #565664);
  color: var(--text-soft, #565664);
}

.help-text {
  margin: 2px 0 8px;
  color: var(--text-dim, #8e8e93);
  font-size: 12px;
  line-height: 1.5;
}

.input-underline {
  width: 100%;
  height: 36px;
  padding: 0 2px;
  border: 0;
  border-bottom: 1px solid var(--border-strong, rgba(0, 0, 0, 0.16));
  background: transparent;
  color: var(--text, #1c1c1e);
  font-size: 13.5px;
  outline: none;
  transition: border-color 0.16s ease;
}

.input-underline::placeholder {
  color: var(--text-dim, #8e8e93);
}

.input-underline:focus {
  border-bottom-color: var(--accent, #10b981);
}

.url-box {
  display: block;
  width: 100%;
  min-height: 68px;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--border-strong, rgba(0, 0, 0, 0.16));
  background: var(--card, #fff);
  color: var(--text, #1c1c1e);
  font-size: 13.5px;
  line-height: 1.5;
  outline: none;
  resize: none;
  transition: border-color 0.16s ease;
}

.url-box::placeholder {
  color: var(--text-dim, #8e8e93);
}

.url-box:focus {
  border-color: var(--accent, #10b981);
}

.icon-picker {
  display: flex;
  gap: 18px;
  margin-top: 10px;
}

.icon-choice {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  color: var(--text-soft, #565664);
  font-size: 12.5px;
}

.choice-box {
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  overflow: hidden;
  border-radius: 11px;
  transition: box-shadow 0.16s ease;
}

.choice-box.tinted {
  background: var(--surface-2, rgba(0, 0, 0, 0.05));
}

.choice-box.local {
  border: 1px dashed var(--border-strong, rgba(0, 0, 0, 0.16));
  color: var(--text-dim, #8e8e93);
}

.choice-box.local img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.choice-box.local svg {
  width: 20px;
  height: 20px;
}

.icon-choice.on .choice-box {
  outline: 2px solid var(--text-soft, #565664);
  outline-offset: 2px;
}

.icon-choice.on .choice-label {
  color: var(--text, #1c1c1e);
}

.icon-config {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 16px 16px 18px;
  border-radius: 10px;
  background: var(--surface-2, rgba(0, 0, 0, 0.05));
}

.mini-label {
  display: block;
  margin-bottom: 4px;
  color: var(--text-soft, #565664);
  font-size: 12.5px;
}

.icon-config .input-underline {
  height: 32px;
  border-bottom-color: var(--border, rgba(0, 0, 0, 0.1));
}

.slider-row {
  display: flex;
  align-items: center;
  gap: 14px;
  height: 32px;
}

.slider-row .ui-range {
  flex: 1;
  accent-color: var(--text-soft, #565664);
}

.slider-value {
  min-width: 22px;
  text-align: right;
  color: var(--text, #1c1c1e);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.swatches {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
}

.swatch {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  color: #fff;
  transition: transform 0.14s ease;
}

.swatch:hover {
  transform: scale(1.08);
}

.swatch svg {
  width: 14px;
  height: 14px;
  filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.25));
}

.swatch.rainbow {
  background: conic-gradient(from 0deg, #ff3b30, #ff9500, #ffcc00, #34c759, #00c7be, #007aff, #5856d6, #ff2d55, #ff3b30);
}

.sr-input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.error {
  margin: 0 0 12px;
  color: #ef4444;
  font-size: 12px;
}

.actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 22px;
}

.confirm,
.cancel {
  width: 100%;
  height: 42px;
  border-radius: 8px;
  font-size: 14px;
  transition: filter 0.16s ease, background 0.16s ease;
}

.confirm {
  background: var(--search-submit-bg, #1c1c1e);
  color: var(--search-submit-fg, #fff);
}

.confirm:hover {
  filter: brightness(1.12);
}

.confirm:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.cancel {
  background: var(--surface-2, rgba(0, 0, 0, 0.05));
  color: var(--text-soft, #565664);
}

.cancel:hover {
  background: var(--surface-3, rgba(0, 0, 0, 0.09));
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
