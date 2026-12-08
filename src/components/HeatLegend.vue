<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../i18n'
import { levelColor } from '../lib/color'
import { activeHabits, resolvedTheme, surfaceBase } from '../store/habito'

const baseColor = computed(() => {
  if (activeHabits.value.length === 1) return activeHabits.value[0].color
  return resolvedTheme.value === 'dark' ? '#8f7bff' : '#6c5ce7'
})

function cellColor(level: number): string {
  if (level === 0) return 'var(--cell-empty)'
  return levelColor(baseColor.value, level, surfaceBase.value)
}
</script>

<template>
  <div class="legend" :title="t('common.legend')">
    <span>{{ t('common.less') }}</span>
    <i v-for="level in [0, 1, 2, 3, 4]" :key="level" :style="{ background: cellColor(level) }" />
    <span>{{ t('common.more') }}</span>
  </div>
</template>

<style scoped>
.legend {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: none;
  font-size: 11px;
  color: var(--text-dim);
}

.legend i {
  width: 11px;
  height: 11px;
  border-radius: 3px;
}
</style>
