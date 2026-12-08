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

/**
 * 本地图片转 dataURL：超过 maxSide 时等比缩放，并转成 JPEG 控制体积，
 * 避免把几十 MB 的原图塞进 chrome.storage.local。
 */
export async function fileToDataUrl(file: File, maxSide = 2200, quality = 0.82): Promise<string> {
  const raw = await readAsDataUrl(file)
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') return raw

  const image = await loadImage(raw)
  const longest = Math.max(image.width, image.height)
  const scale = longest > maxSide ? maxSide / longest : 1
  if (scale === 1 && raw.length < 800_000) return raw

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
