import { windowOf, scheduled } from '../../engines/cognition/discovery/conditions.ts'
import type { Finding } from '../../engines/cognition/relations.ts'
const day = 1440
const week = 7 * day
const clock = (t: number) =>
  String(Math.floor(t / 60) % 24).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0')

// Chart and explanation share the same source windows. Never re-parse the
// prose of a model answer or portray an unconfirmed inference as a schedule.
export function timeBand(f: Finding, count: number) {
  if (!['条件错开', '时间相交'].includes(f.type) || count < 2) return
  const chosen = scheduled(f.anchors.slice(0, count).map(t => t.quote))
  if (chosen.length < 2) return
  const parts = chosen.map(t => windowOf(t.text)!)
  if (parts.some(p => !p)) return
  const distinct = parts.some(p => p.day !== parts[0].day)
  const late = parts.some(p => p.end > day)
  const calendar =
    (distinct && !late) || parts.some(p => p.end - p.start >= day || (p.days?.length ?? 1) > 1)
  const slots = parts.map((s, i) => {
    const offset = late && s.day === 0 && parts.some(p => p.day === 6 && p.end > day) ? week : 0
    return {
      n: chosen[i].n,
      caption: s.label,
      start: s.day * day + s.start + offset,
      end: s.day * day + s.end + offset,
      point: !s.label.includes('–') && s.end - s.start === 1,
    }
  })
  const low = Math.min(...slots.map(s => s.start)),
    high = Math.max(...slots.map(s => s.end))
  if (calendar || high - low > day) {
    const ticks = [...'一二三四五六日'].map((d, i) => ({ x: (i + 0.5) / 7, label: '周' + d }))
    return {
      ticks,
      weekly: true as const,
      rows: slots.map((s, i) => {
        const positions = parts[i].days ?? [parts[i].day]
        return {
          n: s.n,
          caption: s.caption,
          spans: [] as { x: number; width: number }[],
          dots: [
            ...new Set(positions.flatMap(pos => [pos, ...(parts[i].end > day ? [(pos + 1) % 7] : [])])),
          ].map(pos => ({ x: (pos + 0.5) / 7 })),
        }
      }),
    }
  }
  const step = [15, 30, 60, 120, 180, 240, 360].find(t => t * 4 >= high - low + 24) ?? 480
  const aligned = Math.floor(((high + low) / 2 - 2 * step) / step) * step
  const start = Math.max(0, Math.min(low, Math.max(aligned, Math.ceil((high - 4 * step) / 10) * 10)))
  const ticks = Array.from({ length: 5 }, (_, i) => ({ x: i / 4, label: clock(start + step * i) }))
  return {
    ticks,
    weekly: false as const,
    rows: slots.map(s => ({
      n: s.n,
      caption: s.caption,
      dots: s.point ? [{ x: (s.start - start) / (4 * step) }] : [],
      spans: s.point ? [] : [{ x: (s.start - start) / (4 * step), width: (s.end - s.start) / (4 * step) }],
    })),
  }
}

export function markedQuote(quote: string, via: string[]) {
  const ranges: { left: number; right: number }[] = []
  for (const key of via) {
    if (!key || key === '语义近邻') continue
    const start = quote.toUpperCase().indexOf(key.toUpperCase())
    if (start >= 0) ranges.push({ left: start, right: start + key.length })
  }
  const parts: { body: string; mark: boolean }[] = []
  let offset = 0
  for (const r of ranges.sort((a, b) => a.left - b.left || b.right - a.right)) {
    if (r.left < offset) continue
    if (r.left > offset) parts.push({ body: quote.slice(offset, r.left), mark: false })
    parts.push({ body: quote.slice(r.left, r.right), mark: true })
    offset = r.right
  }
  if (offset < quote.length) parts.push({ body: quote.slice(offset), mark: false })
  return parts
}
