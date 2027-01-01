import { quoteLocator, type Span } from '../../core/anchors.ts'
import { exactKeys } from '../../core/model.ts'
import type { Evidence, Claim, Metric, Entity } from '../../core/model.ts'
import { timeKeys } from '../../core/housing.ts'
import { statementAt } from '../../core/statement.ts'
import { hasListingMeasures, measurementOwner } from './subject.ts'
import { observe } from './observe.ts'

// Re-read a uniquely identified statement locally. This may fill a field
// the reader attached to a spurious node, but never uses that assignment,
// a missing citation, a neighbouring paragraph, or a second copy as proof.
export function supplement(
  d: Evidence,
  entity: Entity,
  span: Span,
  claims: Claim[],
  metrics: Metric[],
  reserved: Set<string>,
) {
  if (d.nature !== '事实' || !entity.listingDoc || entity.listingDoc !== d.id) return []
  const locate = quoteLocator(d.text)
  const eligible = claims.filter(
    c =>
      c.target === entity.id &&
      c.ai === '新增' &&
      c.nature === '事实' &&
      !c.condition &&
      !c.inactiveAt &&
      c.check === '待核实',
  )
  const ranges = eligible.flatMap(c => {
    const q = locate(c.aiQuote ?? c.quote)
    if (!q || q.start < span.start || q.end > span.end || !exactKeys.includes(c.key)) return []
    const focus = statementAt(d.text, q.quote, c.value, q.start)
    if (!focus || !focus.sentence || focus.report || focus.negative || focus.forecast) return []
    const sentence = locate(focus.sentence, 2, 720)
    return sentence ? [sentence] : []
  })
  const found = observe(d.text, entity, metrics, d.source)
  // A validated subject excerpt may itself contain a self-contained record.
  // In that case we can re-extract it even if the reader emitted no usable
  // target. One fragment in a different sentence must never fill this gap.
  if (!ranges.length) {
    for (const c of found) {
      if (!exactKeys.includes(c.key) || reserved.has(c.key) || (c.nature && c.nature !== '事实')) continue
      const position = locate(c.quote)
      if (!position || position.start < span.start || position.end > span.end) continue
      const focus = statementAt(d.text, position.quote, c.value, position.start)
      if (!focus || focus.report || focus.forecast || focus.negative || !hasListingMeasures(focus.sentence))
        continue
      const fragment = locate(focus.sentence, 2, 720)
      if (!fragment) continue
      const part = d.text.slice(Math.max(fragment.start, span.start), Math.min(fragment.end, span.end))
      if (hasListingMeasures(part)) ranges.push(fragment)
    }
  }
  if (!ranges.length) return []
  const result: Claim[] = []
  for (const c of found) {
    if (
      c.extraction !== '原句' ||
      (c.nature && c.nature !== '事实') ||
      c.condition ||
      c.personal ||
      c.samples ||
      c.frequency
    )
      continue
    if (reserved.has(c.key) || (!exactKeys.includes(c.key) && !timeKeys.includes(c.key))) continue
    const q = locate(c.quote)
    if (!q || !ranges.some(b => b.start <= q.start && q.end <= b.end)) continue
    const focus = statementAt(d.text, q.quote, c.value, q.start)
    if (!focus || measurementOwner(focus.local, focus.sentence) !== 'record') continue
    if (d.until && c.observedOn && c.observedOn > d.until) continue
    if (
      /(?:小区|楼盘|整栋|项目|样板|示意|其他房源|另一个|隔壁|原价|曾经|预计|推测|希望|求购|对比)/.test(
        q.quote,
      )
    )
      continue
    if (claims.some(x => x.key === c.key) || found.some(x => x.key === c.key && x.value !== c.value))
      continue
    if (result.some(x => x.key === c.key)) continue
    result.push({ ...c, quote: q.quote, aiQuote: q.quote, ai: '新增', nature: '事实', check: '待核实' })
  }
  return result
}
