export function toKey(date: Date): string {
  const y = date.getFullYear()
  const m = `${date.getMonth() + 1}`.padStart(2, '0')
  const d = `${date.getDate()}`.padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function fromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

export function startOfWeek(date: Date, weekStart: 0 | 1): Date {
  const cursor = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const diff = (cursor.getDay() - weekStart + 7) % 7
  return addDays(cursor, -diff)
}

/** 生成按列排布的周网格：每列 7 天，最后一列包含 end 所在的那一周 */
export function buildWeeks(end: Date, weekCount: number, weekStart: 0 | 1): Date[][] {
  const lastWeekStart = startOfWeek(end, weekStart)
  const firstWeekStart = addDays(lastWeekStart, -(weekCount - 1) * 7)
  const weeks: Date[][] = []
  for (let w = 0; w < weekCount; w++) {
    const column: Date[] = []
    for (let i = 0; i < 7; i++) column.push(addDays(firstWeekStart, w * 7 + i))
    weeks.push(column)
  }
  return weeks
}

export interface MonthLabel {
  /** 该月 1 号所在的列索引 */
  index: number
  /** 1-12 */
  month: number
}

/**
 * 在包含「1 号」的那一列打上月份标签，避免相邻标签过密。
 * 末尾留白不足的列不打标签（如跨年时最后一列才出现的 1 月），否则文字会撑出网格。
 */
export function monthLabels(weeks: Date[][], minGap = 3, tail = 2): MonthLabel[] {
  const labels: MonthLabel[] = []
  weeks.forEach((week, index) => {
    if (index > weeks.length - 1 - tail) return
    const first = week.find(day => day.getDate() === 1)
    if (!first) return
    const previous = labels[labels.length - 1]
    if (previous && index - previous.index < minGap) return
    labels.push({ index, month: first.getMonth() + 1 })
  })
  return labels
}

export interface MonthBlock {
  key: string
  year: number
  /** 1-12 */
  month: number
  /** 当月 1 号之前的空位数量（按周起始对齐） */
  lead: number
  days: Date[]
}

/** 最近 count 个月（含当月），升序 */
export function recentMonths(today: Date, count: number, weekStart: 0 | 1): MonthBlock[] {
  const blocks: MonthBlock[] = []
  for (let offset = count - 1; offset >= 0; offset--) {
    const first = new Date(today.getFullYear(), today.getMonth() - offset, 1)
    const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
    const days: Date[] = []
    for (let day = 1; day <= lastDay; day++) {
      days.push(new Date(first.getFullYear(), first.getMonth(), day))
    }
    blocks.push({
      key: toKey(first),
      year: first.getFullYear(),
      month: first.getMonth() + 1,
      lead: (first.getDay() - weekStart + 7) % 7,
      days,
    })
  }
  return blocks
}
