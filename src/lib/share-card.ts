import type { Habit, Records } from '../types'
import { LEVEL_WEIGHT, hexToRgb, mixHex } from './color'
import { buildWeeks, monthLabels, toKey } from './date'
import { dayColor } from './heat'

/**
 * 分享卡片的 Canvas 渲染。
 *
 * 这里刻意不加载用户的背景图：一是绘制要同步（navigator.share 依赖用户激活），
 * 二是本地背景图可能含隐私内容，不该被顺手分享出去。卡片用「主题底 + 习惯色光晕」，
 * 既和产品视觉同源，也不依赖任何异步资源。
 */

/** 逻辑尺寸（绘制坐标系），实际输出按 CARD_SCALE 放大 */
export const CARD_WIDTH = 1440
export const CARD_HEIGHT = 720
/**
 * 输出倍率。2x 能得到 2880×1440，但 PNG 体积约 1.5 MB；
 * 1.5x 输出 2160×1080，视觉上已足够锐利，体积只有一半左右。
 */
export const CARD_SCALE = 1.5

const PAGE_PAD = 36
const CARD_X = PAGE_PAD
const CARD_Y = PAGE_PAD
const CARD_W = CARD_WIDTH - PAGE_PAD * 2
const CARD_H = CARD_HEIGHT - PAGE_PAD * 2

const PAD = 48
const CONTENT_X = CARD_X + PAD
const CONTENT_W = CARD_W - PAD * 2
const CONTENT_RIGHT = CONTENT_X + CONTENT_W

const TITLE_BASELINE = 124
const SUBTITLE_BASELINE = 152
const MONTH_ROW_Y = 200
const GRID_Y = 226
const WEEKDAY_LABEL_W = 34
const GRID_X = CONTENT_X + WEEKDAY_LABEL_W + 8
const CELL_GAP = 5
const CELL = (CONTENT_RIGHT - GRID_X - (53 - 1) * CELL_GAP) / 53
const STATS_TOP = 448
const LEGEND_Y = 572
const FOOTER_Y = 634

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif'

function font(weight: number, size: number): string {
  return `${weight} ${size}px ${FONT_STACK}`
}

interface Palette {
  pageTop: string
  pageBottom: string
  cardFill: string
  cardBorder: string
  text: string
  textSoft: string
  textDim: string
  empty: string
  /** dayColor 混色用的基准色，必须和主题一致，否则深色格子会偏亮 */
  surfaceBase: string
  glowAlpha: number
}

function paletteOf(theme: 'light' | 'dark'): Palette {
  if (theme === 'dark') {
    return {
      pageTop: '#101016',
      pageBottom: '#1c1726',
      cardFill: 'rgba(24, 24, 30, 0.9)',
      cardBorder: 'rgba(255, 255, 255, 0.09)',
      text: '#f3f3f7',
      textSoft: '#b8b8c6',
      textDim: '#83838f',
      empty: 'rgba(255, 255, 255, 0.075)',
      surfaceBase: '#18181b',
      glowAlpha: 0.24,
    }
  }
  return {
    pageTop: '#e8eaf4',
    pageBottom: '#f9f8fc',
    cardFill: 'rgba(255, 255, 255, 0.92)',
    cardBorder: 'rgba(16, 16, 24, 0.07)',
    text: '#17171c',
    textSoft: '#565664',
    textDim: '#8b8b99',
    empty: 'rgba(118, 124, 140, 0.16)',
    surfaceBase: '#ffffff',
    glowAlpha: 0.16,
  }
}

export interface ShareCardLabels {
  title: string
  /** 日期区间，已按当前语言格式化 */
  subtitle: string
  footer: string
  less: string
  more: string
  total: string
  activeDays: string
  longestStreak: string
}

export interface ShareCardInput {
  habits: Habit[]
  records: Records
  today: Date
  weekStart: 0 | 1
  theme: 'light' | 'dark'
  /** 已按当前语言格式化好的数字 */
  values: { total: string; activeDays: string; longestStreak: string }
  labels: ShareCardLabels
  monthShort: (month: number) => string
  weekdayTiny: (weekday: number) => string
  rtl?: boolean
}

/** 自己画圆角矩形：不依赖 ctx.roundRect 的可用性 */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.arcTo(x + w, y, x + w, y + r, r)
  ctx.lineTo(x + w, y + h - r)
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
  ctx.lineTo(x + r, y + h)
  ctx.arcTo(x, y + h, x, y + h - r, r)
  ctx.lineTo(x, y + r)
  ctx.arcTo(x, y, x + r, y, r)
  ctx.closePath()
}

function fillRound(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  color: string,
): void {
  roundRect(ctx, x, y, w, h, radius)
  ctx.fillStyle = color
  ctx.fill()
}

export function drawShareCard(ctx: CanvasRenderingContext2D, input: ShareCardInput): void {
  const { habits, records, today, weekStart, labels, values } = input
  const palette = paletteOf(input.theme)
  const rtl = input.rtl === true
  const align = rtl ? 'right' : 'left'
  const anchor = rtl ? CONTENT_RIGHT : CONTENT_X
  const todayKey = toKey(today)

  ctx.save()
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = align

  /* ---- 页面底 ---- */
  const page = ctx.createLinearGradient(0, 0, CARD_WIDTH * 0.6, CARD_HEIGHT)
  page.addColorStop(0, palette.pageTop)
  page.addColorStop(1, palette.pageBottom)
  ctx.fillStyle = page
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)

  /* ---- 习惯色光晕（没有习惯时退回品牌紫） ---- */
  const accents = (habits.length ? habits.map(habit => habit.color) : ['#6c5ce7']).slice(0, 3)
  accents.forEach((color, index) => {
    const cx = CARD_WIDTH * (index === 0 ? 0.16 : index === 1 ? 0.52 : 0.86)
    const cy = index === 2 ? CARD_HEIGHT * 0.96 : CARD_HEIGHT * 0.04
    const radius = CARD_WIDTH * 0.46
    const { r, g, b } = hexToRgb(color)
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
    glow.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${palette.glowAlpha})`)
    glow.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)
  })

  /* ---- 玻璃卡片 ---- */
  fillRound(ctx, CARD_X, CARD_Y, CARD_W, CARD_H, 30, palette.cardFill)
  roundRect(ctx, CARD_X + 0.5, CARD_Y + 0.5, CARD_W - 1, CARD_H - 1, 30)
  ctx.lineWidth = 1
  ctx.strokeStyle = palette.cardBorder
  ctx.stroke()

  /* ---- 标题 ---- */
  ctx.fillStyle = palette.text
  ctx.font = font(600, 26)
  ctx.fillText(labels.title, anchor, TITLE_BASELINE)

  ctx.fillStyle = palette.textDim
  ctx.font = font(400, 13.5)
  ctx.fillText(labels.subtitle, anchor, SUBTITLE_BASELINE)

  /* ---- 右上角：参与的习惯（筛选到单个习惯时标题已经是习惯名，不再重复） ---- */
  if (habits.length > 1) {
    ctx.font = font(500, 12)
    const items = habits.slice(0, 3).map(habit => ({
      color: habit.color,
      // 习惯名上限 12 字，卡片上再收紧一点，避免挤到标题
      name: habit.name.length > 6 ? `${habit.name.slice(0, 6)}…` : habit.name,
    }))
    const dotSize = 8
    const dotGap = 6
    const itemGap = 16
    const widths = items.map(item => dotSize + dotGap + ctx.measureText(item.name).width)
    const totalW = widths.reduce((sum, width) => sum + width, 0) + itemGap * (items.length - 1)
    const dir = rtl ? -1 : 1
    let cursor = rtl ? CONTENT_RIGHT : CONTENT_RIGHT - totalW

    items.forEach((item, index) => {
      const textX = dir > 0 ? cursor + dotSize + dotGap : cursor - dotSize - dotGap
      ctx.textAlign = dir > 0 ? 'left' : 'right'
      ctx.fillStyle = palette.textSoft
      ctx.fillText(item.name, textX, TITLE_BASELINE)
      ctx.fillStyle = item.color
      ctx.beginPath()
      ctx.arc(cursor + (dir > 0 ? dotSize / 2 : -dotSize / 2), TITLE_BASELINE - 4, dotSize / 2, 0, Math.PI * 2)
      ctx.fill()
      cursor += dir * (widths[index] + itemGap)
    })
  }

  /* ---- 热力图 ---- */
  const weeks = buildWeeks(today, 53, weekStart)
  const labelsOfMonth = monthLabels(weeks)

  ctx.font = font(400, 11)
  ctx.fillStyle = palette.textDim
  ctx.textAlign = 'left'
  labelsOfMonth.forEach(label => {
    ctx.fillText(
      input.monthShort(label.month),
      GRID_X + label.index * (CELL + CELL_GAP),
      MONTH_ROW_Y,
    )
  })

  // 星期轴：只标周一 / 周三 / 周五，与页面一致，避免 7 行文字糊成一团
  ctx.textAlign = 'right'
  for (let row = 0; row < 7; row++) {
    const weekday = (row + weekStart) % 7
    if (!(weekday === 1 || weekday === 3 || weekday === 5)) continue
    ctx.fillText(
      input.weekdayTiny(weekday),
      CONTENT_X + WEEKDAY_LABEL_W,
      GRID_Y + row * (CELL + CELL_GAP) + CELL * 0.78,
    )
  }

  const radius = Math.max(2.5, CELL * 0.22)
  weeks.forEach((week, column) => {
    week.forEach((date, row) => {
      const key = toKey(date)
      const x = GRID_X + column * (CELL + CELL_GAP)
      const y = GRID_Y + row * (CELL + CELL_GAP)

      if (key > todayKey) {
        // 未来的格子留空，但压低一档存在感
        ctx.globalAlpha = 0.4
        fillRound(ctx, x, y, CELL, CELL, radius, palette.empty)
        ctx.globalAlpha = 1
        return
      }

      const color = dayColor(key, habits, records, palette.surfaceBase)
      fillRound(ctx, x, y, CELL, CELL, radius, color ?? palette.empty)

      if (key === todayKey) {
        roundRect(ctx, x + 1, y + 1, CELL - 2, CELL - 2, Math.max(2, radius - 1))
        ctx.lineWidth = 1.6
        ctx.strokeStyle = '#8f7bff'
        ctx.stroke()
      }
    })
  })

  /* ---- 统计三栏：首尾贴边、中间居中，三栏才撑满整宽 ---- */
  const columns = [
    { value: values.total, label: labels.total },
    { value: values.activeDays, label: labels.activeDays },
    { value: values.longestStreak, label: labels.longestStreak },
  ]
  const slots = [
    { x: rtl ? CONTENT_RIGHT : CONTENT_X, align: rtl ? 'right' : 'left' },
    { x: CONTENT_X + CONTENT_W / 2, align: 'center' },
    { x: rtl ? CONTENT_X : CONTENT_RIGHT, align: rtl ? 'left' : 'right' },
  ] as const

  columns.forEach((column, index) => {
    const slot = slots[index]
    ctx.textAlign = slot.align
    ctx.fillStyle = palette.text
    ctx.font = font(600, 38)
    ctx.fillText(column.value, slot.x, STATS_TOP + 40)
    ctx.fillStyle = palette.textDim
    ctx.font = font(400, 12)
    ctx.fillText(column.label, slot.x, STATS_TOP + 66)
  })

  /* ---- 图例：少 → 多 ---- */
  const swatchColor = accents[0] ?? '#6c5ce7'
  const dir = rtl ? -1 : 1
  let cursorX = rtl ? CONTENT_RIGHT : CONTENT_X
  ctx.font = font(400, 11.5)
  ctx.fillStyle = palette.textDim
  ctx.textAlign = align
  ctx.fillText(labels.less, cursorX, LEGEND_Y)
  cursorX += dir * (ctx.measureText(labels.less).width + 8)

  const swatchSize = 12
  for (let level = 1; level <= 4; level++) {
    const color = mixHex(swatchColor, palette.surfaceBase, LEVEL_WEIGHT[level])
    fillRound(ctx, dir > 0 ? cursorX : cursorX - swatchSize, LEGEND_Y - 12, swatchSize, swatchSize, 3, color)
    cursorX += dir * (swatchSize + 4)
  }
  cursorX += dir * 4
  ctx.fillStyle = palette.textDim
  ctx.fillText(labels.more, cursorX, LEGEND_Y)

  /* ---- 底部标语 ---- */
  ctx.font = font(400, 12)
  ctx.fillStyle = palette.textDim
  ctx.textAlign = align
  ctx.fillText(labels.footer, anchor, FOOTER_Y)

  ctx.restore()
}

export function createShareCanvas(input: ShareCardInput): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = CARD_WIDTH * CARD_SCALE
  canvas.height = CARD_HEIGHT * CARD_SCALE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas-2d-unavailable')
  ctx.scale(CARD_SCALE, CARD_SCALE)
  drawShareCard(ctx, input)
  return canvas
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('encode-failed'))
    }, 'image/png')
  })
}

/** 当前环境是否支持用系统分享面板发送文件 */
export function canShareFiles(): boolean {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false
    const probe = new File([new Blob()], 'probe.png', { type: 'image/png' })
    return navigator.canShare({ files: [probe] })
  } catch {
    return false
  }
}
