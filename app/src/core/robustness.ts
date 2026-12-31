import { analyze, reasonInactive, utility, passes } from './engine.ts'
import type { Analysis, Cell, Row } from './engine.ts'
import { day, unique } from './model.ts'
import type { Scenario, State, Metric } from './model.ts'

const EPS = 1e-7
// Find minimal component-wise changes to the family gates. Minutes never convert into money.
export type Relaxation = { rows: Row[]; changes: Cell[]; deltas: Map<string, number> }
export function minimalRelaxations(a: Analysis): Relaxation[] {
  if (a.visible.some(r => r.gate === '通过')) return []
  const frontier: Relaxation[] = []
  function le(x: Map<string, number>, y: Map<string, number>) {
    for (const [key, dx] of x) if (dx > (y.get(key) ?? 0)) return false
    return true
  }
  for (const row of a.visible) {
    if (row.pending.length || !row.blocked.length) continue
    const deltas = new Map(row.blocked.map(c => [c.metric.key, Math.abs(c.metric.limit! - c.val!)]))
    const smaller = frontier.find(f => le(f.deltas, deltas))
    if (smaller) {
      if (le(deltas, smaller.deltas)) smaller.rows.push(row)
      continue
    }
    for (let i = frontier.length - 1; i >= 0; i--) if (le(deltas, frontier[i].deltas)) frontier.splice(i, 1)
    frontier.push({ deltas, rows: [row], changes: row.blocked })
  }
  return frontier.sort((x, y) => x.changes.length - y.changes.length)
}
export function trialLimits(sc: Scenario, f: Relaxation): Scenario {
  const values = new Map(f.changes.map(c => [c.metric.key, c.val!]))
  return {
    ...sc,
    metrics: sc.metrics.map(m => (values.has(m.key) ? { ...m, limit: values.get(m.key)! } : m)),
  }
}

export function paired(a: Row, b: Row) {
  // Correlated unknowns cannot take incompatible values in the same scenario.
  // Cancel only the exact same shared inherited observation(s), not merely two absent fields.
  let min = 0,
    max = 0
  const tied: string[] = []
  for (const c of a.cells) {
    const d = b.cells.find(t => t.metric.key === c.metric.key)
    if (!d || !c.weight) continue
    if (
      c.val === null &&
      d.val === null &&
      c.weight === d.weight &&
      c.used.length > 0 &&
      c.used.every(t => t.claim.tree) &&
      c.used.length === d.used.length &&
      c.used.every(t => d.used.some(q => q.doc.id === t.doc.id && q.claim === t.claim))
    ) {
      tied.push(c.metric.key)
      continue
    }
    min += c.lo - d.hi
    max += c.hi - d.lo
  }
  return { min, max, tied }
}
export type World = { a: Analysis; plans: string[]; name: string }
export function optionsFor(s: State, base: Partial<Scenario>) {
  const active = base.metrics || s.profile.metrics
  const relevant = new Set(
    active
      .filter(
        m =>
          m.enabled &&
          m.levels.includes(base.level || s.profile.level) &&
          (m.weight > 0 || m.limit !== null),
      )
      .map(m => m.key),
  )
  const k = unique(
    s.docs
      .filter(d => !reasonInactive(d, base.asOf || day()))
      .flatMap(d =>
        d.claims
          .filter(c => !c.inactiveAt && relevant.has(c.key))
          .map(c => c.condition)
          .filter(Boolean),
      ),
  )
  return s.entities.filter(e => k.includes(e.id))
}
export function worlds(s: State, base: Partial<Scenario>, ids: string[], clock = day()): World[] {
  const chosen = unique(ids)
  if (chosen.length > 5) throw Error('一次最多联动检验 5 个二元条件')
  const locked = (base.plans || []).filter(k => !chosen.includes(k))
  const names = new Map(s.entities.map(e => [e.id, e.name]))
  return Array.from({ length: 2 ** chosen.length }, (_, mask) => {
    const plans = unique([...locked, ...chosen.filter((_, i) => mask & (1 << i))])
    const a = analyze(s, { ...base, plans }, clock)
    const name = plans.length
      ? plans.map(k => names.get(k) || '已移除条件').join(' + ')
      : '所有可变条件关闭'
    return { a, plans, name }
  })
}
export function jointStudy(states: World[]) {
  const byObject = new Map<string, Row>()
  for (const s of states) for (const r of s.a.visible) byObject.set(r.entity.id, r)
  const empty = states.filter(s => !s.a.ready.length || !s.a.weight)
  const pending = states.filter(s => s.a.visible.some(r => r.gate !== '拦截' && r.verdict !== '可比较'))
  const outcomes = [...byObject.values()]
    .map(row => {
      const observations = states.map(s => {
        const r = s.a.visible.find(t => t.entity.id === row.entity.id)
        if (!r || r.verdict !== '可比较' || !s.a.weight) return { s, r, loss: null }
        const gaps = s.a.ready
          .filter(t => t.entity.id !== r.entity.id)
          .map(t => ({ ...paired(t, r), other: t }))
        const worst = gaps.reduce((l, g) => Math.max(l, g.max), 0)
        const best = gaps.reduce((l, g) => Math.max(l, g.min), 0)
        const strict = gaps.every(g => g.max < -EPS)
        return {
          s,
          r,
          loss: { min: best, max: worst, strict, other: gaps.sort((a, b) => b.max - a.max)[0]?.other },
        }
      })
      const usable = observations.filter(x => x.loss)
      const eligible = observations.length > 0 && usable.length === observations.length
      const upper = eligible ? usable.reduce((n, x) => Math.max(n, x.loss!.max), 0) : null
      const lower = eligible ? usable.reduce((n, x) => Math.max(n, x.loss!.min), 0) : null
      return {
        entity: row.entity,
        eligible,
        count: usable.length,
        observations,
        upper,
        lower,
        wins: usable.filter(x => x.loss!.strict && x.s.a.ready.length > 1).length,
        binding: eligible ? usable.find(x => Math.abs(x.loss!.max - upper!) < EPS) : undefined,
      }
    })
    .sort(
      (a, b) =>
        b.count - a.count ||
        (a.upper ?? Infinity) - (b.upper ?? Infinity) ||
        a.entity.name.localeCompare(b.entity.name, 'zh'),
    )
  const always = outcomes.filter(o => o.eligible)
  const best = always[0]
  const decisive = !!best && always.length > 1 && always.slice(1).every(o => o.lower! > best.upper! + EPS)
  const allResolved = !pending.length && !empty.length
  const fixedWinner =
    best && best.upper! < EPS && best.wins === states.length && allResolved ? best : undefined
  return { outcomes, always, best, decisive, empty, pending, allResolved, fixedWinner, states }
}
export function pairAcross(states: World[], left: string, right: string) {
  const values = states.flatMap(s => {
    const a = s.a.ready.find(t => t.entity.id === left)
    const b = s.a.ready.find(t => t.entity.id === right)
    return a && b && s.a.weight ? [{ ...paired(a, b), s, a, b }] : []
  })
  const low = values.reduce<(typeof values)[number] | undefined>(
    (best, v) => (!best || v.min < best.min ? v : best),
    undefined,
  )
  const high = values.reduce<(typeof values)[number] | undefined>(
    (best, v) => (!best || v.max > best.max ? v : best),
    undefined,
  )
  return {
    values,
    low,
    high,
    complete: values.length === states.length && !!values.length,
    positive: values.find(v => v.min > EPS),
    negative: values.find(v => v.max < -EPS),
  }
}
export function dependencyChecks(s: State, a: Analysis) {
  // Withhold a whole source chain in turn, keeping every other source and rule fixed.
  const keyToDocs = new Map<string, Set<string>>()
  const costs = new Map<string, number>()
  for (const r of a.visible)
    for (const c of r.cells)
      for (const v of c.used) {
        if (!keyToDocs.has(v.origin)) keyToDocs.set(v.origin, new Set())
        keyToDocs.get(v.origin)!.add(v.doc.id)
        costs.set(
          v.origin,
          Math.max(
            costs.get(v.origin) || 0,
            (r === a.leader ? 100 : 0) +
              (c.gate !== '通过' || c.metric.limit !== null ? 50 : 0) +
              c.weight * 100,
          ),
        )
      }
  const order = Array.from(keyToDocs.keys()).sort((x, y) => costs.get(y)! - costs.get(x)!)
  const limit = Math.max(4, Math.min(36, Math.floor(60000 / Math.max(1, s.docs.length))))
  const audits = order
    .slice(0, limit)
    .map(k => {
      const muted = Array.from(keyToDocs.get(k)!)
      const test = analyze(s, { muted, level: a.level, asOf: a.asOf })
      const changed = test.visible.flatMap(r => {
        const prev = a.visible.find(x => x.entity.id === r.entity.id)
        if (!prev) return []
        const cells = r.cells.filter(c => {
          const old = prev.cells.find(x => x.metric.key === c.metric.key)
          return old && (old.val !== c.val || old.flag !== c.flag || old.gate !== c.gate)
        })
        return cells.length ? [{ r, prev, cells }] : []
      })
      const flip = a.firstKey !== test.firstKey
      const gates = changed.filter(r => r.prev.gate !== r.r.gate).length
      return {
        key: k,
        ref: muted[0],
        members: a.members.get(k)?.length || 1,
        leader: test.leader,
        headline: test.headline,
        changed,
        flip,
        gates,
        impact: (flip ? 1000 : 0) + gates * 20 + changed.length,
      }
    })
    .sort((a, b) => b.impact - a.impact)
  return { audits, total: order.length }
}
export function branches(s: State, a: Analysis, r: Row, c: Cell) {
  const values = unique(c.used.map(v => v.claim.value))
  if (c.val !== null || !values.length || values.length > 10) return []
  // Resolve only this disputed quantity for the selected target; all other evidence remains unchanged.
  return values.map(value => {
    const docs = s.docs.map(d => {
      if (!c.used.some(v => v.doc.id === d.id)) return d
      const claims = d.claims.flatMap(cl => {
        if (!c.used.some(v => v.claim === cl)) return [cl]
        return cl.value === value
          ? [{ ...cl, check: '已核实' as const }]
          : [{ ...cl, check: '已否定' as const }]
      })
      return { ...d, claims }
    })
    const result = analyze(
      { ...s, docs },
      { ...a.params, metrics: a.metrics, level: a.level, asOf: a.asOf },
    )
    return {
      value,
      next: result.rows.find(t => t.entity.id === r.entity.id)!,
      leader: result.leader,
      headline: result.headline,
      ready: result.ready.length,
      shared: c.used.some(v => v.claim.tree && v.claim.target !== r.entity.id),
    }
  })
}
export function tradeStep(m: Metric, from: number, amount: number, better: boolean) {
  const end = from + Math.sign(m.ideal - m.worst) * amount * (better ? 1 : -1)
  const inside = (x: number) =>
    x >= Math.min(m.worst, m.ideal) && x <= Math.max(m.worst, m.ideal) && passes(m, x)
  if (!inside(from) || !inside(end) || amount <= 0 || !Number.isFinite(amount)) return null
  return { from, end, difference: Math.abs(utility(m, end) - utility(m, from)) }
}
export function exchange(
  first: Metric,
  second: Metric,
  stepA: number,
  stepB: number,
  startA?: number,
  startB?: number,
) {
  // Compare the actual utility change over each interval, including a curved preference.
  if (
    (first.half !== undefined && startA === undefined) ||
    (second.half !== undefined && startB === undefined)
  )
    return null
  const a =
    startA === undefined
      ? stepA / Math.abs(first.ideal - first.worst)
      : (tradeStep(first, startA, stepA, false)?.difference ?? 0) / 100
  const b =
    startB === undefined
      ? stepB / Math.abs(second.ideal - second.worst)
      : (tradeStep(second, startB, stepB, true)?.difference ?? 0) / 100
  if (
    a <= 0 ||
    b <= 0 ||
    !Number.isFinite(a + b) ||
    a > 1 ||
    b > 1 ||
    first.key === second.key ||
    first.weight + second.weight <= 0
  )
    return null
  const sum = first.weight + second.weight
  return { first: (sum * b) / (a + b), second: (sum * a) / (a + b) }
}
