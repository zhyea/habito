/**
 * 生成扩展图标（无第三方依赖，直接编码 PNG）。
 * 画面：紫蓝渐变圆角方块 + 3x3 热力格，模拟日历热力图。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = resolve(ROOT, 'public/icons')

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buffer) {
  let crc = -1
  for (let i = 0; i < buffer.length; i++) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ -1) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([length, body, crc])
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const STOPS = [
  { t: 0, c: [0x7c, 0x5c, 0xf6] },
  { t: 1, c: [0x4f, 0x8c, 0xff] },
]

function gradient(t) {
  const clamped = Math.min(1, Math.max(0, t))
  for (let i = 1; i < STOPS.length; i++) {
    const a = STOPS[i - 1]
    const b = STOPS[i]
    if (clamped <= b.t) {
      const k = (clamped - a.t) / (b.t - a.t || 1)
      return [0, 1, 2].map(index => a.c[index] + (b.c[index] - a.c[index]) * k)
    }
  }
  return STOPS[STOPS.length - 1].c.slice()
}

/** 圆角矩形覆盖率（超采样下做布尔判定即可） */
function insideRoundRect(x, y, size, radius) {
  if (x < 0 || y < 0 || x > size || y > size) return false
  const dx = x < radius ? radius - x : x > size - radius ? x - (size - radius) : 0
  const dy = y < radius ? radius - y : y > size - radius ? y - (size - radius) : 0
  if (dx === 0 || dy === 0) return true
  return dx * dx + dy * dy <= radius * radius
}

const CELL_ALPHA = [0.34, 0.52, 1, 0.52, 1, 0.62, 1, 0.34, 0.72]

function render(size, scale = 4) {
  const big = size * scale
  const radius = big * 0.235
  const cell = big * 0.155
  const gap = big * 0.082
  const gridSize = cell * 3 + gap * 2
  const origin = (big - gridSize) / 2

  const samples = new Float64Array(big * big * 4)

  for (let y = 0; y < big; y++) {
    for (let x = 0; x < big; x++) {
      const cx = x + 0.5
      const cy = y + 0.5
      if (!insideRoundRect(cx, cy, big, radius)) continue

      const [r, g, b] = gradient((cx / big) * 0.55 + (cy / big) * 0.45)
      let rr = r
      let gg = g
      let bb = b
      let alpha = 1

      // 3x3 热力格
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const x0 = origin + col * (cell + gap)
          const y0 = origin + row * (cell + gap)
          if (cx < x0 || cx > x0 + cell || cy < y0 || cy > y0 + cell) continue
          const a = CELL_ALPHA[row * 3 + col]
          rr = rr * (1 - a) + 255 * a
          gg = gg * (1 - a) + 255 * a
          bb = bb * (1 - a) + 255 * a
        }
      }

      const idx = (y * big + x) * 4
      samples[idx] = rr
      samples[idx + 1] = gg
      samples[idx + 2] = bb
      samples[idx + 3] = alpha
    }
  }

  const out = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const idx = ((y * scale + sy) * big + (x * scale + sx)) * 4
          const sa = samples[idx + 3]
          r += samples[idx] * sa
          g += samples[idx + 1] * sa
          b += samples[idx + 2] * sa
          a += sa
        }
      }
      const total = scale * scale
      const outIdx = (y * size + x) * 4
      out[outIdx + 3] = Math.round((a / total) * 255)
      if (a > 0) {
        out[outIdx] = Math.round(r / a)
        out[outIdx + 1] = Math.round(g / a)
        out[outIdx + 2] = Math.round(b / a)
      }
    }
  }
  return out
}

mkdirSync(OUT_DIR, { recursive: true })
for (const size of [16, 32, 48, 128]) {
  const png = encodePng(size, size, render(size))
  writeFileSync(resolve(OUT_DIR, `icon-${size}.png`), png)
  console.log(`icon-${size}.png  ${png.length} bytes`)
}
