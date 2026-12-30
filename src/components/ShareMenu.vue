<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatDateLabel, formatMonthShort, formatNumber, isRtl, t, weekdayTiny } from '../i18n'
import { fromKey, toKey } from '../lib/date'
import { computeStats, shareFileName, statsRange } from '../lib/share'
import { canShareFiles, canvasToBlob, createShareCanvas, type ShareCardInput } from '../lib/share-card'
import { activeHabits, state } from '../store/habito'
import { todayKey } from '../composables/useToday'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'toast', text: string): void
}>()

const busy = ref(false)
const canShare = ref(false)

watch(
  () => props.open,
  open => {
    if (open) canShare.value = canShareFiles()
  },
  { immediate: true },
)

function close(): void {
  emit('update:open', false)
}

/** 卡片标题：筛选到单个习惯时直接用习惯名，比「我的习惯热力图」更有指向性 */
function cardTitle(): string {
  if (state.settings.activeHabitId && activeHabits.value.length === 1) {
    return activeHabits.value[0].name
  }
  return t('share.title')
}

/** 分享区间跟随当前日历视图（紧凑 53 周 / 整页 12 个月），并统一截至今天 */
const range = computed(() => {
  const today = fromKey(todayKey.value)
  return statsRange(today, state.settings.weekStart, state.settings.fullCalendar)
})

const rangeLabel = computed(() => `${formatDateLabel(range.value.startKey)} — ${formatDateLabel(range.value.endKey)}`)

/**
 * 卡片文案与数字都在这里定型，Canvas 层只负责画。
 * 这样 lib/share-card.ts 不依赖 vue / i18n，随时可以在别处复用。
 */
function buildInput(): ShareCardInput {
  const today = fromKey(todayKey.value)
  const { startKey, endKey } = range.value
  const stats = computeStats(activeHabits.value, state.records, startKey, endKey)

  return {
    habits: activeHabits.value,
    records: state.records,
    today,
    weekStart: state.settings.weekStart,
    startKey,
    values: {
      total: formatNumber(stats.total),
      activeDays: formatNumber(stats.activeDays),
      longestStreak: formatNumber(stats.longestStreak),
    },
    labels: {
      title: cardTitle(),
      subtitle: `${formatDateLabel(startKey)} — ${formatDateLabel(endKey)}`,
      footer: t('share.footer'),
      less: t('common.less'),
      more: t('common.more'),
      total: t('share.stat.total'),
      activeDays: t('share.stat.activeDays'),
      longestStreak: t('share.stat.longestStreak'),
    },
    monthShort: formatMonthShort,
    weekdayTiny,
    rtl: isRtl.value,
  }
}

function saveBlob(blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = shareFileName(toKey(new Date()))
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

async function run(mode: 'share' | 'download'): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    const canvas = createShareCanvas(buildInput())
    const blob = await canvasToBlob(canvas)

    if (mode === 'share') {
      const file = new File([blob], shareFileName(toKey(new Date())), { type: 'image/png' })
      try {
        await navigator.share({ files: [file], title: t('share.title') })
        emit('toast', t('share.msg.shared'))
        close()
        return
      } catch (error) {
        // 用户主动取消分享 → 留在菜单里，别当成失败
        if (error instanceof DOMException && error.name === 'AbortError') return
        // 系统面板调不起来 → 落到下载，不让用户空手而归
      }
    }

    saveBlob(blob)
    emit('toast', t('share.msg.saved'))
    close()
  } catch {
    emit('toast', t('share.msg.failed'))
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Transition name="pop">
    <div v-if="props.open" class="layer">
      <div class="mask" @click="close" />
      <div class="menu" role="menu" :aria-label="t('share.title')">
        <p class="range">{{ rangeLabel }}</p>
        <button v-if="canShare" class="item" role="menuitem" :disabled="busy" @click="run('share')">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M12 15V4M12 4L8.5 7.5M12 4l3.5 3.5M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>{{ t('share.menu.share') }}</span>
        </button>

        <button class="item" role="menuitem" :disabled="busy" @click="run('download')">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M12 4v11M12 15l-3.5-3.5M12 15l3.5-3.5M5 19h14"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>{{ t('share.menu.download') }}</span>
        </button>

        <p v-if="busy" class="note">{{ t('share.msg.generating') }}</p>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.layer {
  position: fixed;
  inset: 0;
  z-index: 45;
}

/* 透明遮罩只负责接收「点空白关闭」，不压暗页面 */
.mask {
  position: absolute;
  inset: 0;
}

.menu {
  position: absolute;
  top: 64px;
  inset-inline-end: 20px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 196px;
  padding: 6px;
  border-radius: 13px;
  border: 1px solid var(--border);
  background: var(--surface-raised);
  box-shadow: var(--shadow-float);
  -webkit-backdrop-filter: blur(18px) saturate(150%);
  backdrop-filter: blur(18px) saturate(150%);
}

.range {
  padding: 5px 10px 7px;
  margin-bottom: 2px;
  border-bottom: 1px solid var(--border);
  font-size: 11px;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 9px 10px;
  border-radius: 9px;
  color: var(--text-soft);
  font-size: 12.5px;
  text-align: start;
  transition: background 0.14s ease, color 0.14s ease;
}

.item:hover:not(:disabled) {
  background: var(--surface-2);
  color: var(--text);
}

.item:active:not(:disabled) {
  transform: scale(0.985);
}

.item:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.item svg {
  width: 17px;
  height: 17px;
  flex: none;
}

.note {
  padding: 6px 10px 4px;
  font-size: 11px;
  color: var(--text-dim);
}

.pop-enter-active,
.pop-leave-active {
  transition: opacity 0.16s ease;
}

.pop-enter-from,
.pop-leave-to {
  opacity: 0;
}

.pop-enter-active .menu,
.pop-leave-active .menu {
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}

.pop-enter-from .menu,
.pop-leave-to .menu {
  transform: translateY(-6px) scale(0.98);
}
</style>
