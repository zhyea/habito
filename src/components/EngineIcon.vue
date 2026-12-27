<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { faviconFor, hasManualIcon, type SearchEngine } from '../lib/search'
import { peekIcon, resolveIcon } from '../lib/engine-icons'

const props = withDefaults(defineProps<{ engine: SearchEngine; size?: number }>(), { size: 22 })

const dataUrl = ref<string | null>(null)
const src = computed(() => faviconFor(props.engine))
/** 手动设置的图标优先于自动获取的 favicon；两者都没有时显示名称首字 */
const manual = computed(() => hasManualIcon(props.engine))
const showIcon = computed(() => !manual.value && !!dataUrl.value)

const manualText = computed(() => props.engine.iconText?.trim() || props.engine.glyph)
const manualFontSize = computed(() => {
  const base = props.engine.iconFontSize ?? 30
  return Math.max(9, Math.min(props.size * 0.92, Math.round(props.size * base / 36)))
})

let requestId = 0

/** 只取缓存里的 data URL：命中不发请求，未命中才由 resolveIcon 抓一次并落盘 */
watch(
  [src, manual],
  async ([url, isManual]) => {
    const id = ++requestId
    dataUrl.value = null
    if (isManual || !url) return

    const cached = peekIcon(url)
    if (cached !== undefined) {
      dataUrl.value = cached || null
      return
    }
    const result = await resolveIcon(url)
    // 引擎在等待期间被切换过，丢弃过期结果
    if (id === requestId) dataUrl.value = result
  },
  { immediate: true },
)
</script>

<template>
  <span
    class="engine-icon"
    :style="{
      width: `${size}px`,
      height: `${size}px`,
      borderRadius: `${Math.max(5, Math.round(size * 0.27))}px`,
      background: manual ? (engine.iconColor || engine.color) : showIcon ? 'transparent' : engine.color,
      borderColor: showIcon ? 'transparent' : 'rgba(0, 0, 0, 0.07)',
    }"
    aria-hidden="true"
  >
    <img v-if="showIcon" :src="dataUrl ?? undefined" alt="" decoding="async" />
    <span
      v-else
      class="glyph"
      :style="{
        color: '#fff',
        fontSize: `${manual ? manualFontSize : Math.max(9, Math.round(size * 0.46))}px`,
      }"
    >{{ manual ? manualText : engine.glyph }}</span>
  </span>
</template>

<style scoped>
.engine-icon {
  display: inline-grid;
  place-items: center;
  flex: none;
  overflow: hidden;
  border: 1px solid rgba(0, 0, 0, 0.07);
  font-style: normal;
  font-weight: 700;
  line-height: 1;
}

.engine-icon img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.glyph {
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
}
</style>
