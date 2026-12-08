<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '../i18n'
import { SEARCH_ENGINES } from '../lib/search'
import { state } from '../store/habito'

const emit = defineEmits<{ (e: 'submit', query: string): void }>()

const input = ref<HTMLInputElement | null>(null)
const query = ref('')
const focused = ref(false)

const engineLabels = computed<Record<string, string>>(() => ({
  bing: t('search.engine.bing'),
  baidu: t('search.engine.baidu'),
  google: t('search.engine.google'),
  ddg: t('search.engine.ddg'),
}))

function submit(): void {
  const text = query.value.trim()
  if (!text) return
  emit('submit', text)
  query.value = ''
}

function focus(): void {
  input.value?.focus()
  input.value?.select()
}

defineExpose({ focus })
</script>

<template>
  <form class="search" :class="{ focused }" @submit.prevent="submit">
    <svg class="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="1.8" />
      <path d="M16.5 16.5 21 21" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>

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

    <kbd v-if="!query" class="hint">/</kbd>

    <select v-model="state.settings.searchEngine" class="engine" :aria-label="t('search.engine')">
      <option v-for="engine in SEARCH_ENGINES" :key="engine.id" :value="engine.id">
        {{ engineLabels[engine.id] ?? engine.name }}
      </option>
    </select>
  </form>
</template>

<style scoped>
.search {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: min(680px, 100%);
  height: 56px;
  margin: 0 auto;
  padding: 0 12px 0 18px;
  border-radius: 18px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-card);
  -webkit-backdrop-filter: blur(var(--surface-blur)) saturate(160%);
  backdrop-filter: blur(var(--surface-blur)) saturate(160%);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
  animation: rise 0.55s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.search.focused {
  border-color: var(--accent);
  box-shadow: 0 0 0 3.5px var(--accent-soft), var(--shadow-card);
}

.ico {
  width: 20px;
  height: 20px;
  flex: none;
  color: var(--text-dim);
  transition: color 0.2s ease;
}

.search.focused .ico {
  color: var(--accent);
}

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
  color: var(--text-dim);
}

.hint {
  flex: none;
  padding: 1px 7px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  color: var(--text-dim);
}

.engine {
  flex: none;
  max-width: 132px;
  height: 32px;
  padding: 0 8px;
  border-radius: 9px;
  border: 1px solid transparent;
  background: var(--surface-2);
  color: var(--text-soft);
  font-size: 12.5px;
  outline: none;
  cursor: pointer;
  transition: background 0.16s ease, color 0.16s ease;
}

.engine:hover {
  background: var(--surface-3);
  color: var(--text);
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
