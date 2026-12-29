<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { faviconFor, hasManualIcon, isLocalIcon, type SearchEngine } from '../lib/search'
import { peekIcon, resolveIcon } from '../lib/engine-icons'

const props = withDefaults(defineProps<{ engine: SearchEngine; size?: number }>(), { size: 22 })

const dataUrl = ref<string | null>(null)
const src = computed(() => faviconFor(props.engine))
/** 本地图片图标独占优先级最高；其次是手动文字/纯色，再是自动 favicon */
const localIcon = computed(() => (isLocalIcon(props.engine.icon) ? props.engine.icon : ''))
const manual = computed(() => !localIcon.value && hasManualIcon(props.engine))
const showIcon = computed(() => !localIcon.value && !manual.value && !!dataUrl.value)

/** 手动图标没填文字时是纯色块，不再用名称首字兜底 */
const manualText = computed(() => props.engine.iconText?.trim() ?? '')
const manualFontSize = computed(() => {
  const base = props.engine.iconFontSize ?? 30
  return Math.max(9, Math.min(props.size * 0.92, Math.round(props.size * base / 36)))
})

let requestId = 0

/** 只取缓存里的 data URL：命中不发请求，未命中才由 resolveIcon 抓一次并落盘 */
watch(
  [src, manual, localIcon],
  async ([url, isManual, inline]) => {
    const id = ++requestId
    dataUrl.value = null
    if (isManual || inline || !url) return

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
      background: localIcon ? 'transparent' : manual ? (engine.iconColor || engine.color) : showIcon ? 'transparent' : engine.color,
      borderColor: localIcon || showIcon ? 'transparent' : 'rgba(0, 0, 0, 0.07)',
    }"
    aria-hidden="true"
  >
    <img v-if="localIcon || showIcon" :src="localIcon || dataUrl || undefined" alt="" decoding="async" />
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
