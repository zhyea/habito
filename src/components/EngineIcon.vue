<script setup lang="ts">
import { computed } from 'vue'
import { hasManualIcon, isBundledIcon, isLocalIcon, type SearchEngine } from '../lib/search'

const props = withDefaults(defineProps<{ engine: SearchEngine; size?: number }>(), { size: 22 })

/** 随包图标（内置引擎）或本地图片（自定义引擎）：直接渲染，不发起任何网络请求 */
const localIcon = computed(() => {
  if (isLocalIcon(props.engine.icon) || isBundledIcon(props.engine.icon)) return props.engine.icon
  return ''
})
/** 手动文字 / 纯色图标 */
const manual = computed(() => !localIcon.value && hasManualIcon(props.engine))

/** 手动图标没填文字时是纯色块，不再用名称首字兜底 */
const manualText = computed(() => props.engine.iconText?.trim() ?? '')
const manualFontSize = computed(() => {
  const base = props.engine.iconFontSize ?? 30
  return Math.max(9, Math.min(props.size * 0.92, Math.round(props.size * base / 36)))
})
</script>

<template>
  <span
    class="engine-icon"
    :style="{
      width: `${size}px`,
      height: `${size}px`,
      borderRadius: `${Math.max(5, Math.round(size * 0.27))}px`,
      background: localIcon ? 'transparent' : manual ? (engine.iconColor || engine.color) : engine.color,
      borderColor: localIcon ? 'transparent' : 'rgba(0, 0, 0, 0.07)',
    }"
    aria-hidden="true"
  >
    <img v-if="localIcon" :src="localIcon" alt="" decoding="async" />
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
