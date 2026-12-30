function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('图片解码失败'))
    image.src = src
  })
}

/** 原图体积上限：超过它的矢量图直接拒绝，位图统一走画布缩放后转 JPEG */
const MAX_RAW_BYTES = 800_000

/**
 * 本地图片转 dataURL：超过 maxSide 时等比缩放，并转成 JPEG 控制体积，
 * 避免把几十 MB 的原图塞进 chrome.storage.local。
 * SVG 小图保留矢量；过大的 SVG 直接拒绝，GIF 过大时降级为静态 JPEG（首帧）。
 */
export async function fileToDataUrl(file: File, maxSide = 2200, quality = 0.82): Promise<string> {
  const raw = await readAsDataUrl(file)
  if (file.type === 'image/svg+xml') {
    if (raw.length <= MAX_RAW_BYTES) return raw
    throw new Error('图片文件过大')
  }
  if (file.type === 'image/gif' && raw.length <= MAX_RAW_BYTES) return raw

  const image = await loadImage(raw)
  const longest = Math.max(image.width, image.height)
  const scale = longest > maxSide ? maxSide / longest : 1
  if (scale === 1 && raw.length < MAX_RAW_BYTES) return raw

  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return raw
  ctx.drawImage(image, 0, 0, width, height)
  return canvas.toDataURL('image/jpeg', quality)
}

/** 图标最大 128px；超过上限的 SVG 直接拒绝，由调用方提示换图 */
const ICON_MAX_SVG_LENGTH = 512 * 1024

/**
 * 本地图标转 dataURL：等比缩进 128×128 透明画布并输出 PNG，
 * 保证体积小、保留透明通道；SVG 体积不大时保留矢量。
 */
export async function fileToIconDataUrl(file: File, size = 128): Promise<string> {
  const raw = await readAsDataUrl(file)
  if (file.type === 'image/svg+xml') {
    if (raw.length <= ICON_MAX_SVG_LENGTH) return raw
    throw new Error('图标文件过大')
  }

  const image = await loadImage(raw)
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return raw
  const scale = Math.min(size / image.width, size / image.height, 1)
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, (size - width) / 2, (size - height) / 2, width, height)
  return canvas.toDataURL('image/png')
}
