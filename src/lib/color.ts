const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

export function normalizeHex(input: string, fallback = '#6c5ce7'): string {
  const value = (input || '').trim()
  if (!HEX_RE.test(value)) return fallback
  let hex = value.replace('#', '')
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map(char => char + char)
      .join('')
  }
  return `#${hex.toLowerCase()}`
}

export interface Rgb {
  r: number
  g: number
  b: number
}

export function hexToRgb(hex: string): Rgb {
  const value = normalizeHex(hex).slice(1)
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  }
}

function channel(value: number): string {
  return Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, '0')
}

/** weight = 1 返回 color 本身，weight = 0 返回 base */
export function mixHex(color: string, base: string, weight: number): string {
  const a = hexToRgb(color)
  const b = hexToRgb(base)
  const t = Math.min(1, Math.max(0, weight))
  return `#${channel(b.r + (a.r - b.r) * t)}${channel(b.g + (a.g - b.g) * t)}${channel(b.b + (a.b - b.b) * t)}`
}

export function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** 5 档强度（0 = 未打卡） */
export const LEVEL_WEIGHT = [0, 0.45, 0.64, 0.82, 1] as const

/**
 * 次数 → 颜色档位。以「每日目标」为基准归一化：
 * 达到目标即为最深档，超出继续维持最深。
 */
export function levelOf(count: number, goal: number): number {
  if (count <= 0) return 0
  const base = Math.max(1, Math.round(goal) || 1)
  return Math.min(4, 1 + Math.floor((count / base) * 3))
}

export function levelColor(color: string, level: number, surfaceBase: string): string {
  if (level <= 0) return 'transparent'
  const weight = LEVEL_WEIGHT[Math.min(4, Math.max(0, level))]
  return mixHex(normalizeHex(color), surfaceBase, weight)
}

/** 按权重混合多个颜色，用于「多个习惯同一天」的合成色 */
export function weightedHex(parts: Array<{ hex: string; weight: number }>): string {
  const total = parts.reduce((sum, part) => sum + part.weight, 0)
  if (!total) return '#888888'
  let r = 0
  let g = 0
  let b = 0
  parts.forEach(part => {
    const rgb = hexToRgb(part.hex)
    r += rgb.r * part.weight
    g += rgb.g * part.weight
    b += rgb.b * part.weight
  })
  return `#${channel(r / total)}${channel(g / total)}${channel(b / total)}`
}

/** 依据底色亮度挑选可读的前景色 */
export function readableOn(hex: string): string {
  const { r, g, b } = hexToRgb(hex)
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  return luminance > 0.58 ? 'rgba(20, 20, 28, 0.86)' : 'rgba(255, 255, 255, 0.94)'
}
