<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { buildWeeks, monthLabels, toKey } from '../lib/date'
import { formatDateLabel, formatMonthShort, formatNumber, t, weekdayTiny } from '../i18n'
import { dayColor, sumOn } from '../lib/heat'
import { activeHabits, countOf, state, streakOf, surfaceBase } from '../store/habito'
import { useHeatTip } from '../composables/useHeatTip'
import HabitChips from './HabitChips.vue'
import HeatLegend from './HeatLegend.vue'
import HeatTip from './HeatTip.vue'

const emit = defineEmits<{ (e: 'pick', payload: { dateKey: string; rect: DOMRect }): void }>()

const now = ref(new Date())
let clockTimer = 0

onMounted(() => {
  clockTimer = window.setInterval(() => {
    now.value = new Date()
  }, 60_000)
})

onBeforeUnmount(() => {
  window.clearInterval(clockTimer)
})

const todayKey = computed(() => toKey(now.value))
const weeks = computed(() => buildWeeks(now.value, 53, state.settings.weekStart))
const months = computed(() => monthLabels(weeks.value))

const monthSlots = computed(() => {
  const map = new Map(months.value.map(item => [item.index, formatMonthShort(item.month)]))
  return weeks.value.map((_, index) => map.get(index) ?? '')
})

const weekdayRows = computed(() =>
  Array.from({ length: 7 }, (_, index) => {
    const weekday = (index + state.settings.weekStart) % 7
    return { label: weekdayTiny(weekday), major: weekday === 1 || weekday === 3 || weekday === 5 }
  }),
)

const cells = computed(() =>
  weeks.value.map(week =>
    week.map(date => {
      const key = toKey(date)
      return {
        key,
        color: dayColor(key, activeHabits.value, state.records, surfaceBase),
        sum: sumOn(key, activeHabits.value, state.records),
        future: key > todayKey.value,
        today: key === todayKey.value,
      }
    }),
  ),
)

const rangeTotal = computed(() => {
  const start = toKey(weeks.value[0][0])
  const end = toKey(weeks.value[weeks.value.length - 1][6])
  let sum = 0
  Object.keys(state.records).forEach(key => {
    if (key < start || key > end) return
    const record = state.records[key]
    activeHabits.value.forEach(habit => {
      sum += record[habit.id] ?? 0
    })
  })
  return sum
})

const subtitle = computed(() => {
  const total = t('graph.total', { n: formatNumber(rangeTotal.value) })
  if (activeHabits.value.length === 1) {
    const habit = activeHabits.value[0]
    const streak = streakOf(habit.id)
    if (streak > 0) return `${total} · ${t('graph.streak', { n: formatNumber(streak) })}`
    return `${total} · ${t('graph.today', { n: formatNumber(countOf(habit.id, todayKey.value)) })}`
  }
  const todaySum = activeHabits.value.reduce((sum, habit) => sum + countOf(habit.id, todayKey.value), 0)
  return `${total} · ${t('graph.today', { n: formatNumber(todaySum) })}`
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
  <section class="graph-card glass">
    <header class="head">
      <div class="meta">
        <p class="sub">{{ subtitle }}</p>
      </div>
      <HeatLegend />
    </header>

    <HabitChips class="chips" />

    <div class="graph">
      <div class="wd" aria-hidden="true">
        <span v-for="(row, index) in weekdayRows" :key="index" :class="{ minor: !row.major }">{{ row.label }}</span>
      </div>

      <div class="scroller">
        <div class="inner">
          <div class="months">
            <span v-for="(text, index) in monthSlots" :key="index">{{ text }}</span>
          </div>

          <div class="weeks">
            <div v-for="(column, columnIndex) in cells" :key="columnIndex" class="week">
              <button
                v-for="cell in column"
                :key="cell.key"
                class="cell"
                :class="{ future: cell.future, today: cell.today, filled: cell.color }"
                :style="cell.color ? { background: cell.color } : undefined"
                :disabled="cell.future"
                :aria-label="t('common.cellAria', { date: formatDateLabel(cell.key), n: formatNumber(cell.sum) })"
                @mouseenter="showTip(cell.key, $event)"
                @mouseleave="hideTip"
                @focus="showTip(cell.key, $event)"
                @blur="hideTip"
                @click="pickDay(cell.key, $event)"
              />
            </div>
          </div>
        </div>
      </div>
    </div>

    <HeatTip :tip="tip" :rows="tipRows" :today-key="todayKey" />
  </section>
</template>

<style scoped>
.graph-card {
  /* 格子与月份标签共用的间距；之前未定义导致 gap 回退为 0、格子紧贴 */
  --gap: 3px;
  display: flex;
  flex-direction: column;
  padding: 22px 26px 20px;
  animation: rise 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.1s both;
}

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
}

.sub {
  margin-top: 3px;
  font-size: 12px;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}

.chips {
  margin: 15px 0 18px;
}

.graph {
  display: flex;
  align-items: stretch;
  gap: 9px;
}

.wd {
  display: grid;
  grid-template-rows: repeat(7, minmax(0, 1fr));
  gap: var(--gap);
  flex: none;
  width: 20px;
  padding-top: 22px;
  padding-bottom: 2px;
}

.wd span {
  display: flex;
  align-items: center;
  font-size: 10px;
  line-height: 1;
  color: var(--text-dim);
}

.wd span.minor {
  opacity: 0;
}

.scroller {
  flex: 1;
  min-width: 0;
  /* 宽屏下内容自适应，不预留横向滚动；只有窄屏 min-width:700px 时才放开 */
  overflow-x: hidden;
  overflow-y: hidden;
  /* 向外让出 2px 裁剪边，末列「今天」描边与 hover 放大不被切掉；负外边距抵消，网格宽度不变 */
  padding: 0 2px 2px;
  margin: 0 -2px;
}

.scroller::-webkit-scrollbar {
  height: 6px;
}

.scroller::-webkit-scrollbar-thumb {
  background: var(--track);
  border-radius: 3px;
}

.inner {
  display: flex;
  flex-direction: column;
  min-width: 100%;
}

.months {
  display: flex;
  gap: var(--gap);
  height: 17px;
  margin-bottom: 5px;
  /* 月份文字比列宽时裁掉右侧尖角，避免文字溢出把滚动容器的 scrollWidth 撑大 */
  overflow: hidden;
}

.months span {
  flex: 1;
  min-width: 0;
  font-size: 10.5px;
  line-height: 17px;
  color: var(--text-dim);
  white-space: nowrap;
}

.weeks {
  display: flex;
  gap: var(--gap);
  width: 100%;
}

.week {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--gap);
  min-width: 0;
}

.cell {
  position: relative;
  display: block;
  aspect-ratio: 1;
  padding: 0;
  border-radius: 22%;
  background: var(--cell-empty);
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}

.cell:hover:not(:disabled) {
  transform: scale(1.22);
  z-index: 2;
  box-shadow: 0 4px 14px rgba(18, 18, 40, 0.3);
}

.cell:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.cell.future {
  background: transparent;
  opacity: 0.4;
  pointer-events: none;
}

.cell.today {
  box-shadow: 0 0 0 1.5px var(--accent);
}

.cell.today:hover {
  box-shadow: 0 0 0 1.5px var(--accent), 0 4px 14px rgba(18, 18, 40, 0.3);
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (max-width: 780px) {
  .scroller {
    overflow-x: auto;
  }

  .inner {
    min-width: 700px;
  }
}
</style>
