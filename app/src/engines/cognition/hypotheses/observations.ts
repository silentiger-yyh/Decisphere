import { claimCheck, claimDate, claimNature, isGrounded, reasonInactive } from '../../../core/engine.ts'
import type { RecordRef, Analysis } from '../../../core/engine.ts'
import { categoricalLabel, possibleUnit } from '../../../core/measurement.ts'
import { definition, fieldUnit } from '../../../core/fields.ts'
import { makeMetric, fmt } from '../../../core/model.ts'
import type { State, Metric, Level } from '../../../core/model.ts'
import type { Anchor } from '../indicators.ts'
import type { Partition } from './partition.ts'
import { broaden } from './variants.ts'
import { repeatedFrames } from './structure.ts'
import { cmp, policy } from './calibration.ts'

export type StudyContext = { date: string; level: Level; revision: number; alternate: Analysis }
export type Point = {
  variant?: string
  serial?: number
  value: number
  date: string
  ref: Pick<RecordRef, 'doc' | 'origin'> & { claim: Pick<RecordRef['claim'], 'unit' | 'label' | 'ai'> }
  start: number
  quote: string
}
export type Axis = {
  scope?: { labels: string[]; extra: number; base: string }
  document?: boolean
  unlabeled?: boolean
  key: string
  metric: Metric
  points: Map<string, Point>
  count: number
  via: number
}

export function source(p: Point, name: string, role: string): Anchor {
  return {
    doc: p.ref.doc.id,
    date: p.date,
    role: role + ' · ' + p.ref.claim.label + ' ' + fmt(p.value, 4) + p.ref.claim.unit,
    start: p.start,
    end: p.start + p.quote.length,
    quote: p.quote,
    sourceKey: p.ref.origin,
    subject: name,
  }
}

export function observedPoint(r: RecordRef, key: string, id: string, value: number, part: Partition) {
  const c = r.claim,
    d = r.doc
  if (
    c.target !== id ||
    c.key !== key ||
    r.autoScope ||
    c.value !== value ||
    c.personal ||
    c.condition ||
    c.outdated ||
    claimNature(d, c) !== '事实' ||
    (claimCheck(d, c) !== '已核实' && !isGrounded(r)) ||
    part.byDoc.get(d.id)?.subject !== id ||
    (c.frequency && c.frequency.total < 5)
  )
    return
  for (const quote of [c.aiQuote, c.quote]) {
    if (!quote || !quote.trim()) continue
    const start = d.text.indexOf(quote)
    if (start < 0 || d.text.indexOf(quote, start + 1) >= 0) continue
    const date = claimDate(d, c)
    return { ref: r, value, date, serial: Date.parse(date) / 86400000, quote, start }
  }
}

// Only observed, unambiguous primitives qualify. Hypotheses have no way to
// become new primitive facts, inherit down a tree, or score their own output.
export function observations(s: State, d: StudyContext, part: Partition) {
  const axes = new Map<string, Axis>()
  const profile = new Map(s.profile.metrics.map(m => [m.key, m]))
  const ignored = new Set(s.profile.ignored)
  const a = d.alternate
  const counts = { observed: 0, rejected: 0, conflict: 0, keys: 0, dropped: 0 }
  // Derive the entire vocabulary from discovery rows alone. A label invented
  // for a held-out record cannot create a hypothesis or change a cut point.
  for (const u of part.units) {
    if (u.test || !u.subject) continue
    for (const doc of u.docs)
      for (const c of doc.claims) {
        if (
          c.target !== u.subject ||
          categoricalLabel(c.label) ||
          !possibleUnit(c.unit) ||
          ignored.has(c.key) ||
          !c.unit ||
          reasonInactive(doc, d.date, c) ||
          c.personal ||
          c.condition ||
          claimNature(doc, c) !== '事实' ||
          c.unit !== fieldUnit(c.key, c.unit)
        )
          continue
        const key = JSON.stringify([c.key, c.unit])
        if (axes.has(key)) continue
        const p = profile.get(c.key)
        const base = p ?? definition(c.key)
        if (p?.enabled === false || (base && (base.unit !== c.unit || !base.levels.includes(d.level))))
          continue
        const metric =
          p ??
          makeMetric(c.key, base?.label ?? c.label, c.unit, 1, 0, 0, {
            levels: [d.level],
            latest: base?.latest ?? true,
            maxAge: base?.maxAge ?? 0,
          })
        axes.set(key, { key, metric, points: new Map(), count: 0, via: 0 })
      }
  }
  for (const u of part.units) {
    if (!u.subject) continue
    const e = a.entities.get(u.subject)
    if (!e || e.kind !== d.level) continue
    const keys = new Set<string>()
    for (const doc of u.docs)
      for (const c of doc.claims) if (c.target === u.subject) keys.add(JSON.stringify([c.key, c.unit]))
    for (const key of keys) {
      const axis = axes.get(key)
      if (!axis) continue
      const cell = a.examine(e, axis.metric)
      if (cell.flag === '冲突') counts.conflict++
      if (cell.val === null || cell.ceiling !== undefined || cell.flag === '假设') {
        counts.rejected++
        continue
      }
      const possible = cell.used.flatMap(
        r => observedPoint(r, axis.metric.key, e.id, cell.val!, part) ?? [],
      )
      possible.sort((l, r) => cmp(r.date, l.date) || cmp(l.ref.doc.id, r.ref.doc.id) || l.start - r.start)
      const point = possible[0]
      if (!point) {
        counts.rejected++
        continue
      }
      axis.points.set(u.id, point)
      counts.observed++
      if (!u.test) {
        axis.count++
        if (point.ref.claim.ai) axis.via++
      }
    }
  }
  const qualified = [...axes.values()]
    .filter(t => t.count >= policy.perBand * 2)
    .sort((a, b) => b.count - a.count || cmp(a.key, b.key))
  counts.keys = axes.size
  const held = repeatedFrames(
    qualified.map(a => a.metric),
    new Set(profile.keys()),
  )
  const active = qualified.filter(a => !held.has(a.metric.key))
  counts.dropped = Math.max(0, active.length - policy.measures)
  const axesToTest = active.slice(0, policy.measures)
  const variants = broaden(part, qualified, axesToTest, held, new Set(profile.keys()))
  return {
    axes: axesToTest,
    variants,
    counts,
    frames: [...held.values()],
    rare: axes.size - qualified.length,
  }
}
