import { analyze, claimCheck, claimNature, reasonInactive } from './engine.ts'
import type { Analysis, Cell, Row } from './engine.ts'
import { ancestors, referenced, unique } from './model.ts'
import type { Entity, Evidence, Item, Version } from './model.ts'

export type Step = {
  from: string
  to: string
  verb: string
  doc: Evidence
  condition: string
  pending: boolean
  note: string
  scope: boolean
}
export type Route = { end: Entity; steps: Step[] }
export function routes(a: Analysis, start: string, reverse = false) {
  const adjacency = new Map<string, Step[]>()
  const put = (s: Step) => {
    const k = reverse ? s.to : s.from
    if (s.from === s.to) return
    if (!adjacency.has(k)) adjacency.set(k, [])
    adjacency.get(k)!.push(s)
  }
  for (const d of a.source.docs) {
    if (a.excluded.has(a.group.get(d.id)!)) continue
    if (!reasonInactive(d, a.asOf))
      for (const e of d.edges) {
        if (e.check === '已否定') continue
        const info = {
          doc: d,
          condition: e.condition,
          pending: (e.check ?? d.check) !== '已核实' || d.nature !== '事实',
          note: e.note,
          scope: false,
        }
        put({ ...info, from: e.from, to: e.to, verb: e.verb })
        if (e.condition && e.condition !== e.from)
          put({ ...info, from: e.condition, to: e.to, verb: '制约「' + e.verb + '」' })
      }
    for (const c of d.claims) {
      if (!c.condition || reasonInactive(d, a.asOf, c)) continue
      put({
        from: c.condition,
        to: c.target,
        doc: d,
        condition: c.condition,
        scope: false,
        verb: '改变' + c.label,
        note: c.quote || c.value + c.unit,
        pending: claimCheck(d, c) !== '已核实' || claimNature(d, c) !== '事实',
      })
    }
  }
  // Only explicitly inheritable observations can extend a route to a descendant.
  for (const r of a.rows)
    for (const c of r.cells)
      for (const ref of c.refs) {
        const { claim: k, doc: d } = ref
        if (
          !k.tree ||
          k.target === r.entity.id ||
          a.excluded.has(ref.origin) ||
          reasonInactive(d, a.asOf, k)
        )
          continue
        put({
          from: k.target,
          to: r.entity.id,
          doc: d,
          verb: '沿用' + c.metric.label,
          note: k.quote,
          scope: true,
          condition: k.condition,
          pending: claimCheck(d, k) !== '已核实' || claimNature(d, k) !== '事实',
        })
      }
  // Shortest recorded paths, one per endpoint. They never act as numerical coefficients.
  const seen = new Set([start]),
    queue: { id: string; steps: Step[] }[] = [{ id: start, steps: [] }]
  const out: Route[] = []
  let limited = false
  for (let i = 0; i < queue.length; i++) {
    const { id, steps } = queue[i]
    for (const step of adjacency.get(id) ?? []) {
      const next = reverse ? step.from : step.to
      const entity = a.entities.get(next)
      if (!entity || seen.has(next)) continue
      if (steps.length >= 5) {
        limited = true
        continue
      }
      seen.add(next)
      const path = reverse ? [step, ...steps] : [...steps, step]
      queue.push({ id: next, steps: path })
      out.push({ end: entity, steps: path })
    }
  }
  return { paths: out, limited }
}

export function planImpact(a: Analysis, key: string) {
  const active = a.plans.has(key)
  const plans = active ? Array.from(a.plans).filter(x => x !== key) : [...a.plans, key]
  const after = analyze(a.source, { ...a.params, level: a.level, asOf: a.asOf, plans })
  const index = new Map(after.rows.map(r => [r.entity.id, r]))
  const effects: {
    before: Row
    after: Row
    cells: { before: Cell; after: Cell; via: Entity[]; docs: Evidence[]; changed: boolean }[]
  }[] = []
  for (const before of a.rows) {
    const next = index.get(before.entity.id)
    if (!next) continue
    const cells = before.cells.flatMap((c, i) => {
      const d = next.cells[i]
      const related = c.refs.filter(v => v.claim.condition === key)
      if (!related.length) return []
      const lineage = ancestors(before.entity, a.entities)
      const via = lineage
        .slice(0, 1 + Math.max(...related.map(t => lineage.findIndex(e => e.id === t.claim.target))))
        .reverse()
      return [
        {
          before: c,
          after: d,
          via,
          docs: unique(related.map(r => r.doc)),
          changed: c.val !== d.val || c.gate !== d.gate || c.flag !== d.flag,
        },
      ]
    })
    if (cells.length) effects.push({ before, after: next, cells })
  }
  return { after, effects, active, changed: effects.filter(e => e.cells.some(c => c.changed)).length }
}
export const reverseConditions = (a: Analysis, k: string) =>
  unique(
    a.rows
      .find(r => r.entity.id === k)
      ?.cells.flatMap(c => c.refs.map(r => r.claim.condition).filter(Boolean)) || [],
  )
export type LinkPeriod = Version & {
  to: number
  docs: number
  scenarios: number
  examples: string[]
  removed: boolean
}
// Include reference removals and edits. A reference is not evidence that a numeric score was changed.
export function trackedItem(t: Item, k: string): string {
  switch (t.type) {
    case 'evidence':
      return referenced(t).includes(k) ? '资料 · ' + t.title : ''
    case 'scenario':
      return t.plans.includes(k) ? '情景 · ' + t.name : ''
    case 'feed':
      return t.target === k ? '来源 · ' + t.name : ''
    case 'entity':
      return t.parent === k ? '下级 · ' + t.name : ''
    case 'profile':
      return t.decided === k ? '家庭结论 · ' + t.title : ''
  }
}
