<script setup lang="ts">
import { t } from '../i18n'
import { toKey } from '../lib/date'
import { bump, countOf, state } from '../store/habito'
import { refreshToday, todayKey } from '../composables/useToday'

function toggle(id: string): void {
  state.settings.activeHabitId = state.settings.activeHabitId === id ? null : id
}

/**
 * 「今日 +1」：每次点击都重新取一次本地日期，并同步共享的 todayKey。
 * 页面过夜后定时器可能还没触发，不能信任挂载时拿到的日期。
 */
function addToday(id: string): void {
  refreshToday()
  bump(id, toKey(new Date()), 1)
}
</script>

<template>
  <div class="chips">
    <div
      class="chip"
      :class="{ on: !state.settings.activeHabitId }"
      role="button"
      tabindex="0"
      @click="state.settings.activeHabitId = null"
      @keydown.enter="state.settings.activeHabitId = null"
    >
      <span>{{ t('common.all') }}</span>
    </div>

    <div
      v-for="habit in state.habits"
      :key="habit.id"
      class="chip"
      :class="{ on: state.settings.activeHabitId === habit.id }"
      role="button"
      tabindex="0"
      @click="toggle(habit.id)"
      @keydown.enter="toggle(habit.id)"
    >
      <i class="dot" :style="{ background: habit.color }" />
      <span class="name">{{ habit.name }}</span>
      <span class="count">{{ countOf(habit.id, todayKey) }}</span>
      <span
        class="plus"
        role="button"
        tabindex="0"
        :aria-label="t('common.quickAdd', { name: habit.name })"
        @click.stop="addToday(habit.id)"
        @keydown.enter.stop.prevent="addToday(habit.id)"
        >+</span
      >
    </div>
  </div>
</template>

<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 6px 0 11px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text-soft);
  font-size: 12.5px;
  cursor: pointer;
  user-select: none;
  transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}

.chip:hover {
  color: var(--text);
}

.chip.on {
  background: var(--surface-raised);
  color: var(--text);
  border-color: var(--border-strong);
  box-shadow: 0 1px 4px rgba(18, 18, 40, 0.14);
}

.chip:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 3px;
}

.count {
  min-width: 12px;
  text-align: center;
  font-size: 11.5px;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}

.plus {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 6px;
  font-size: 14px;
  line-height: 1;
  color: var(--text-dim);
  transition: background 0.14s ease, color 0.14s ease;
}

.plus:hover {
  background: var(--surface-3);
  color: var(--accent);
}
</style>
