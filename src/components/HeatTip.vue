<script setup lang="ts">
import { formatDateLabel, t } from '../i18n'
import type { TipAnchor, TipRow } from '../composables/useHeatTip'

defineProps<{
  tip: TipAnchor | null
  rows: TipRow[]
  todayKey: string
}>()
</script>

<template>
  <Teleport to="body">
    <div
      v-if="tip"
      class="tip"
      :style="{
        left: `${tip.left}px`,
        top: `${tip.top}px`,
        transform: tip.below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
      }"
    >
      <div class="tip-date">
        {{ formatDateLabel(tip.key) }}
        <span v-if="tip.key === todayKey" class="badge">{{ t('common.today') }}</span>
      </div>
      <ul v-if="rows.length">
        <li v-for="row in rows" :key="row.id">
          <i :style="{ background: row.color }" />
          <span class="tip-name">{{ row.name }}</span>
          <b>{{ row.count }}</b>
        </li>
      </ul>
      <div v-else class="tip-empty">{{ t('common.emptyRecord') }}</div>
    </div>
  </Teleport>
</template>

<style scoped>
.tip {
  position: fixed;
  z-index: 90;
  min-width: 168px;
  padding: 9px 11px;
  border-radius: 12px;
  background: var(--surface-raised);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-float);
  font-size: 12px;
  pointer-events: none;
  animation: tip-in 0.12s ease;
}

.tip-date {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-bottom: 6px;
  margin-bottom: 6px;
  border-bottom: 1px solid var(--border);
  font-weight: 600;
}

.badge {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 10px;
  font-weight: 600;
}

ul {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin: 0;
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-soft);
}

li i {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 2px;
}

.tip-name {
  flex: 1;
}

li b {
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.tip-empty {
  font-size: 11.5px;
  color: var(--text-dim);
}

@keyframes tip-in {
  from {
    opacity: 0;
    transform: translate(-50%, -100%) scale(0.96);
  }
}
</style>
