<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { formatDayWithWeekday, t } from '../i18n'

const now = ref(new Date())
let timer = 0

onMounted(() => {
  timer = window.setInterval(() => {
    now.value = new Date()
  }, 1000)
})

onBeforeUnmount(() => {
  window.clearInterval(timer)
})

const time = computed(() => {
  const h = `${now.value.getHours()}`.padStart(2, '0')
  const m = `${now.value.getMinutes()}`.padStart(2, '0')
  return `${h}:${m}`
})

const dateLine = computed(() => formatDayWithWeekday(now.value))

const greeting = computed(() => {
  const hour = now.value.getHours()
  if (hour < 5) return t('clock.night')
  if (hour < 11) return t('clock.morning')
  if (hour < 13) return t('clock.noon')
  if (hour < 18) return t('clock.afternoon')
  return t('clock.evening')
})
</script>

<template>
  <div class="clock">
    <div class="time">{{ time }}</div>
    <div class="sub">{{ dateLine }} · {{ greeting }}</div>
  </div>
</template>

<style scoped>
.clock {
  /* 位于右上角工具栏内，紧跟两个圆形按钮 */
  padding-inline-end: 4px;
  text-align: end;
  animation: fade 0.5s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.time {
  font-size: clamp(19px, 1.6vw, 23px);
  font-weight: 400;
  line-height: 1.1;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
  color: var(--text);
  text-shadow: 0 1px 16px rgba(0, 0, 0, 0.16);
}

.sub {
  margin-top: 1px;
  font-size: 10.5px;
  line-height: 1.35;
  color: var(--text-soft);
  letter-spacing: 0.01em;
  white-space: nowrap;
}

/* 窄屏：日期问候语可能很长（德语/俄语），截断而不是撑破工具栏 */
@media (max-width: 760px) {
  .sub {
    max-width: 168px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

@keyframes fade {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
</style>
