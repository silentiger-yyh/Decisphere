import { claimDate } from '../../core/engine.ts'
import type { Analysis, Cell, Row } from '../../core/engine.ts'
import { fmt } from '../../core/model.ts'
import { quoteLocator } from '../../core/anchors.ts'
import type { Candidate, Anchor } from './indicators.ts'
import type { Finding } from './relations.ts'

type Point = {
  row: Row
  extra: Cell
  anchor: Cell
  date: string
  chain: string
  doc: string
  refs: Anchor[]
}
const reading = (c: Cell) => fmt(c.val!, 4) + c.metric.unit

// Use a direct, dated, continuous original observation for each side. No
// inherited attribute, arithmetic aggregate or speculative join can stand in.
function point(row: Row, extra: Cell, anchor: Cell): Point | undefined {
  const refs: Anchor[] = []
  let doc = '',
    date = '',
    chain = ''
  for (const [i, c] of [extra, anchor].entries()) {
    if (c.val === null || !['确定', '初判'].includes(c.flag)) return
    const hit = c.used.find(
      r =>
        r.claim.value === c.val &&
        r.claim.target === row.entity.id &&
        !r.claim.condition &&
        !r.claim.samples &&
        !r.claim.frequency &&
        (!doc || doc === r.doc.id),
    )
    if (!hit) return
    const observed = claimDate(hit.doc, hit.claim)
    if (!observed || (date && observed !== date)) return
    const span = quoteLocator(hit.doc.text)(hit.claim.aiQuote || hit.claim.quote)
    if (!span) return
    date = observed
    chain = hit.origin
    doc = hit.doc.id
    refs.push({
      ...span,
      doc,
      date,
      subject: row.entity.name,
      role: (i ? '相同读数' : '局部对照') + ' · ' + c.metric.label + ' ' + reading(c),
    })
  }
  return { row, extra, anchor, date, chain, doc, refs }
}

// Bucket by an equal scored reading and date, not by a named feature or
// market. The best-ranked point is contrasted with a lower-ranked point
// which does better on the withheld axis. At most one example per axis.
export function localCounterexamples(a: Analysis, items: Candidate[]): Finding[] {
  const scored = a.metrics.filter(m => m.weight > 0)
  if (scored.length < 2 || a.ready.length < 2) return []
  const controls = new Set(scored.map(m => m.key))
  const held = items.filter(
    c =>
      c.coverage &&
      c.coverage.observed >= 2 &&
      c.coverage.observed < c.coverage.total * c.coverage.minimum &&
      !controls.has(c.metric.key) &&
      !c.adopted &&
      c.direction !== '先调查' &&
      c.metric.levels.includes(a.level),
  )
  const cases: Finding[] = []
  for (const c of held) {
    const buckets = new Map<string, Point>()
    const sign = c.direction === '越高越好' ? 1 : -1
    let best: { left: Point; right: Point; gap: number } | undefined
    for (const row of a.ready) {
      if (row.gaps.length || row.hi !== row.lo) continue
      const extra = a.examine(row.entity, c.metric)
      if (extra.val === null) continue
      for (const anchor of row.cells) {
        if (!anchor.weight || anchor.val === null) continue
        const b = point(row, extra, anchor)
        if (!b) continue
        const k = JSON.stringify([anchor.metric.key, anchor.val, b.date])
        const first = buckets.get(k)
        if (!first) {
          buckets.set(k, b)
          continue
        }
        const gap = sign * (b.extra.val! - first.extra.val!)
        if (
          first.chain === b.chain ||
          first.doc === b.doc ||
          first.row.lo <= row.hi + 1e-7 ||
          gap <= 0 ||
          (best && best.gap >= gap)
        )
          continue
        best = { left: first, right: b, gap }
      }
    }
    if (!best) continue
    const { left: x, right: y } = best
    const label = c.metric.label,
      common = x.anchor.metric.label
    cases.push({
      type: '局部反例',
      priority: 81,
      key: c.metric.key,
      subjects: [x.row.entity.id, y.row.entity.id],
      title: common + '相同，分数较高的一项在「' + label + '」上可能吃亏',
      body:
        '两份资料同为 ' +
        x.date +
        '，' +
        common +
        '均为 ' +
        reading(x.anchor) +
        '。按当前试算，' +
        x.row.entity.name +
        ' 高 ' +
        fmt(x.row.lo - y.row.lo, 2) +
        ' 分。若「' +
        label +
        '」' +
        c.direction +
        '，前者的 ' +
        reading(x.extra) +
        ' 不及 ' +
        y.row.entity.name +
        ' 的 ' +
        reading(y.extra) +
        '。这只是一对样本，原始读数仍需核对。',
      action:
        '该项仅覆盖 ' + c.coverage!.observed + ' / ' + c.coverage!.total + ' 个对象，未计分。' + c.question,
      anchors: [...x.refs, ...y.refs],
      method: '同日同值对照',
    })
  }
  return cases.sort((x, y) => x.title.localeCompare(y.title)).slice(0, 8)
}
