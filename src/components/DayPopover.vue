<script setup lang="ts">
import { computed } from 'vue'
import { formatDateLabel, formatNumber, t } from '../i18n'
import { activeHabits, bump, countOf, state, totalOn } from '../store/habito'
import { todayKey } from '../composables/useToday'

const props = defineProps<{ dateKey: string | null; rect: DOMRect | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const label = computed(() => (props.dateKey ? formatDateLabel(props.dateKey) : ''))
/** 列表、合计、格子同口径：筛选到单个习惯时只统计它 */
const total = computed(() => (props.dateKey ? totalOn(props.dateKey) : 0))
/** 未筛选时的全习惯合计；筛选时作为对照单独显示，不与列表混淆 */
const allTotal = computed(() => {
  if (!props.dateKey) return 0
  const record = state.records[props.dateKey]
  if (!record) return 0
  return state.habits.reduce((sum, habit) => sum + (record[habit.id] ?? 0), 0)
})
const filtered = computed(
  () => activeHabits.value.length === 1 && state.habits.length > 1 && !!state.settings.activeHabitId,
)
// 「今天」徽标随共享日期刷新；弹窗选中的日期本身不随跨日改变
const isToday = computed(() => !!props.dateKey && props.dateKey === todayKey.value)

const popStyle = computed<Record<string, string>>(() => {
  const rect = props.rect
  const width = 288
  if (!rect) return { left: '-9999px', top: '-9999px', width: `${width}px` }
  const height = 62 + activeHabits.value.length * 40 + 56 + (filtered.value ? 18 : 0)
  const left = Math.min(Math.max(12, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 12)
  const below = rect.bottom + 10 + height < window.innerHeight - 12
  const top = below ? rect.bottom + 10 : Math.max(12, rect.top - height - 10)
  return { left: `${left}px`, top: `${top}px`, width: `${width}px` }
})

function step(habitId: string, delta: number): void {
  if (!props.dateKey) return
  bump(habitId, props.dateKey, delta)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="pop">
      <div v-if="dateKey" class="shade" @click.self="emit('close')">
        <div class="pop" :style="popStyle" role="dialog" :aria-label="t('popover.title')">
          <header class="head">
            <div>
              <h3>{{ label }}</h3>
              <p>
                <span v-if="isToday" class="today-tag">{{ t('common.today') }}</span>
                {{ t('popover.summary', { n: formatNumber(total) }) }}
                <span v-if="filtered" class="filter-tag">{{ t('calendar.only', { name: activeHabits[0].name }) }}</span>
              </p>
              <p v-if="filtered" class="all-total">{{ t('popover.allSummary', { n: formatNumber(allTotal) }) }}</p>
            </div>
            <button class="ui-icon" :aria-label="t('common.close')" @click="emit('close')">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
              </svg>
            </button>
          </header>

          <ul v-if="activeHabits.length" class="list">
            <li v-for="habit in activeHabits" :key="habit.id">
              <i class="dot" :style="{ background: habit.color }" />
              <span class="name">{{ habit.name }}</span>
              <button class="step" :disabled="countOf(habit.id, dateKey) === 0" @click="step(habit.id, -1)">−</button>
              <b class="num" :class="{ zero: countOf(habit.id, dateKey) === 0 }">{{ countOf(habit.id, dateKey) }}</b>
              <button class="step" @click="step(habit.id, 1)">+</button>
            </li>
          </ul>
          <p v-else class="empty">{{ t('popover.empty') }}</p>

          <footer class="foot">
            <span class="hint">{{ t('common.esc') }}</span>
            <button class="ui-btn primary" @click="emit('close')">{{ t('common.done') }}</button>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.shade {
  position: fixed;
  inset: 0;
  z-index: 70;
}

.pop {
  position: fixed;
  padding: 14px 16px 12px;
  border-radius: 16px;
  background: var(--surface-raised);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-float);
  animation: pop-in 0.16s cubic-bezier(0.22, 1, 0.36, 1);
}

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border);
}

h3 {
  font-size: 14px;
  font-weight: 600;
}

.head p {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--text-dim);
}

.today-tag,
.filter-tag {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.head .all-total {
  margin-top: 3px;
  font-size: 11px;
  color: var(--text-dim);
}

.list {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
}

.list li {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 3px;
  flex: none;
}

.name {
  flex: 1;
  font-size: 13px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.num {
  width: 26px;
  text-align: center;
  font-size: 13.5px;
  font-variant-numeric: tabular-nums;
}

.num.zero {
  color: var(--text-dim);
  font-weight: 400;
}

.step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  flex: none;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text-soft);
  font-size: 15px;
  line-height: 1;
  transition: background 0.14s ease, color 0.14s ease;
}

.step:hover:not(:disabled) {
  background: var(--surface-3);
  color: var(--text);
}

.step:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.empty {
  padding: 14px 2px;
  font-size: 12.5px;
  color: var(--text-dim);
}

.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--border);
}

.hint {
  font-size: 11px;
  color: var(--text-dim);
}

.pop-enter-active,
.pop-leave-active {
  transition: opacity 0.14s ease;
}

.pop-enter-from,
.pop-leave-to {
  opacity: 0;
}

@keyframes pop-in {
  from {
    transform: scale(0.96) translateY(4px);
    opacity: 0;
  }
  to {
    transform: none;
    opacity: 1;
  }
}
</style>
