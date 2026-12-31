import { z } from 'zod'
import { previewReview, reviewQueue } from '../../core/review.ts'
import { decide } from '../../engines/decision/index.ts'
import { LocalError } from '../persistence/storage.ts'
import type { Snapshot } from './project.ts'
import { dateInput } from './intake.ts'

const reviewInput = z.object({
  decisions: z
    .array(
      z.object({
        id: z.string().max(220),
        status: z.enum(['已核实', '已否定']),
        date: dateInput.default(''),
      }),
    )
    .min(1)
    .max(12),
})
export function pendingReview(p: Snapshot, offset: number) {
  const queue = reviewQueue(p.decision.result)
  const rows = queue.slice(offset, offset + 12).map(t => ({
    id: t.id,
    doc: t.doc.id,
    name: p.decision.result.entities.get(t.c.target)?.name || t.title,
    value: t.c.label + '   ' + t.value,
    check: t.problem || t.info,
    source: t.doc.source,
    date: t.date,
    nature: t.nature,
    quote: t.c.aiQuote || t.c.quote || t.doc.text.slice(0, 220),
    blocked: !!t.problem || !t.date,
  }))
  return {
    rows,
    total: queue.length,
    prev: offset ? Math.max(0, offset - 12) : -1,
    next: offset + 12 < queue.length ? offset + 12 : -1,
  }
}
export function review(p: Snapshot, raw: unknown) {
  const { decisions } = reviewInput.parse(raw)
  const choices = Object.fromEntries(decisions.map(d => [d.id, d]))
  const before = p.decision.result
  const queue = reviewQueue(before)
  if (decisions.length !== Object.keys(choices).length) throw new LocalError('同一观测不能重复确认。')
  const selected = queue.filter(q => Object.hasOwn(choices, q.id))
  if (selected.length !== decisions.length) throw new LocalError('核对范围发生变化，请刷新后再试。', 409)
  if (
    selected.some(t => choices[t.id].status === '已核实' && (t.problem || (!t.date && !choices[t.id].date)))
  )
    throw new LocalError('请先核对城市、对象与日期。')
  const { put, after, confirmed, rejected } = previewReview(before, selected, choices)
  const next = decide(after.source, p.rev + 1, { date: p.date })
  const title = '核实 ' + confirmed + ' 条，否定 ' + rejected + ' 条'
  const info =
    next.result.firstKey === before.firstKey
      ? '领先项不变。'
      : '领先项从 ' + (before.headline || '暂无') + ' 变为 ' + (next.result.headline || '暂无') + '。'
  const old = new Map(before.rows.map(r => [r.entity.id, r]))
  const diff = next.result.visible.flatMap(t => {
    const prev = old.get(t.entity.id)
    if (!prev || (prev.gate === t.gate && prev.match === t.match && t.rank === prev.rank)) return []
    return [
      t.entity.name +
        '   ' +
        prev.match +
        ' → ' +
        t.match +
        '   ' +
        (prev.gate === t.gate ? '' : prev.gate + ' → ' + t.gate),
    ]
  })
  const message = [
    title + '。只会修改勾选的观测，原文保留。',
    p.decision.basis + ' → ' + next.basis + '。' + info,
    ...diff.slice(0, 4),
  ].join('\n')
  return { message, change: { put, title } }
}
