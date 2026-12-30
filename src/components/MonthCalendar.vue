<script setup lang="ts">
import { computed } from 'vue'
import { fromKey, recentMonths, toKey } from '../lib/date'
import { formatDateLabel, formatMonthTitle, formatNumber, t, weekdayShort } from '../i18n'
import { readableOn } from '../lib/color'
import { dayColor, sumBetween, sumOn } from '../lib/heat'
import { activeHabits, state, surfaceBase } from '../store/habito'
import { useHeatTip } from '../composables/useHeatTip'
import { todayKey as sharedTodayKey } from '../composables/useToday'
import HabitChips from './HabitChips.vue'
import HeatLegend from './HeatLegend.vue'
import HeatTip from './HeatTip.vue'

const props = defineProps<{ monthCount?: number }>()

const emit = defineEmits<{ (e: 'pick', payload: { dateKey: string; rect: DOMRect }): void }>()

/** 日期跟随共享的 todayKey（午夜 / 重新可见时刷新），不再自己起定时器 */
const now = computed(() => fromKey(sharedTodayKey.value))
const todayKey = computed(() => sharedTodayKey.value)

const weekHead = computed(() =>
  Array.from({ length: 7 }, (_, index) => weekdayShort(index + state.settings.weekStart)),
)

const blocks = computed(() =>
  recentMonths(now.value, props.monthCount ?? 12, state.settings.weekStart).map(block => {
    const cells = block.days.map(date => {
      const key = toKey(date)
      const future = key > todayKey.value
      return {
        key,
        day: date.getDate(),
        // 未来日期不显示颜色、不参与月合计与区间合计
        color: future ? null : dayColor(key, activeHabits.value, state.records, surfaceBase),
        sum: future ? 0 : sumOn(key, activeHabits.value, state.records),
        future,
        today: key === todayKey.value,
      }
    })
    const total = cells.reduce((sum, cell) => sum + cell.sum, 0)
    return { ...block, cells, total }
  }),
)

/** 与分享图「整页日历」视图同一区间：最早月份 1 号 → 今天；未来记录不计入 */
const rangeTotal = computed(() => {
  const start = blocks.value[0]?.key ?? todayKey.value
  return sumBetween(activeHabits.value, state.records, start, todayKey.value)
})

const subtitle = computed(() => {
  const count = props.monthCount ?? 12
  const who =
    activeHabits.value.length === 1
      ? t('calendar.only', { name: activeHabits.value[0].name })
      : t('calendar.combined', { n: formatNumber(activeHabits.value.length) })
  return [
    t('calendar.range', { n: count }),
    t('graph.total', { n: formatNumber(rangeTotal.value) }),
    who,
  ].join(' · ')
})

const { tip, rows: tipRows, show: showTip, hide: hideTip } = useHeatTip()

function pickDay(key: string, event: MouseEvent): void {
  if (key > todayKey.value) return
  const target = event.currentTarget as HTMLElement
  hideTip()
  emit('pick', { dateKey: key, rect: target.getBoundingClientRect() })
}
</script>

<template>
  <section class="cal-card glass">
    <header class="head">
      <div class="meta">
        <h2>{{ t('calendar.title') }}</h2>
        <p class="sub">{{ subtitle }}</p>
      </div>
      <HeatLegend />
    </header>

    <HabitChips class="chips" />

    <div class="months-wrap">
      <div class="months">
        <article v-for="block in blocks" :key="block.key" class="month">
          <header class="month-head">
            <span class="title">{{ formatMonthTitle(block.year, block.month) }}</span>
            <span class="total">{{ formatNumber(block.total) }}</span>
          </header>

          <div class="week-head">
            <span v-for="(label, index) in weekHead" :key="index">{{ label }}</span>
          </div>

          <div class="days">
            <i v-for="pad in block.lead" :key="`pad-${pad}`" class="pad" />
            <button
              v-for="cell in block.cells"
              :key="cell.key"
              class="day"
              :class="{ future: cell.future, today: cell.today, filled: cell.color }"
              :style="cell.color ? { background: cell.color } : undefined"
              :disabled="cell.future"
              :aria-label="t('common.dayAria', { date: formatDateLabel(cell.key), n: formatNumber(cell.sum) })"
              @mouseenter="showTip(cell.key, $event)"
              @mouseleave="hideTip"
              @focus="showTip(cell.key, $event)"
              @blur="hideTip"
              @click="pickDay(cell.key, $event)"
            >
              <span class="num" :style="{ color: cell.color ? readableOn(cell.color) : 'var(--text-dim)' }">
                {{ cell.day }}
              </span>
            </button>
          </div>
        </article>
      </div>
    </div>

    <HeatTip :tip="tip" :rows="tipRows" :today-key="todayKey" />
  </section>
</template>

<style scoped>
.cal-card {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding: 22px 30px 20px;
  animation: rise 0.4s cubic-bezier(0.22, 1, 0.36, 1);
}

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
}

h2 {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.sub {
  margin-top: 3px;
  font-size: 12px;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}

.chips {
  margin: 14px 0 4px;
}

.months-wrap {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 8px 2px;
  scrollbar-width: thin;
}

.months-wrap::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.months-wrap::-webkit-scrollbar-thumb {
  background: var(--track);
  border-radius: 4px;
}

.months {
  display: grid;
  flex: none;
  width: 100%;
  margin: auto 0;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 24px 20px;
}

.month {
  min-width: 0;
}

.month-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-soft);
  white-space: nowrap;
}

.total {
  font-size: 10.5px;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}

.week-head {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 3px;
  margin-bottom: 4px;
}

.week-head span {
  font-size: 9px;
  text-align: center;
  color: var(--text-dim);
}

.days {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 3px;
}

.pad,
.day {
  aspect-ratio: 1;
}

.day {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border-radius: 4px;
  background: var(--surface-2);
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}

.day:hover:not(:disabled) {
  transform: scale(1.14);
  z-index: 2;
  box-shadow: 0 4px 14px rgba(18, 18, 40, 0.3);
}

.day:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.num {
  font-size: 10px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.day.today {
  box-shadow: 0 0 0 1.5px var(--accent);
}

.day.future {
  opacity: 0.3;
  pointer-events: none;
}

@keyframes rise {
  from {
    opacity: 0;
    transform: scale(0.99);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (max-width: 1239px) {
  .months {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@media (max-width: 899px) {
  .months {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
