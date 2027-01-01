import { normUnit } from '../../../core/fields.ts'
import { asc, check, cmp, median, policy, signTail } from './calibration.ts'
import type { Point, Axis } from './observations.ts'
import type { Unit, Partition } from './partition.ts'
import { fingerprint } from './partition.ts'
import { neighborhoods } from './neighborhood.ts'
import { duplicatesPair } from './overlap.ts'
import type { Overlap } from './overlap.ts'
import type { ModelTest } from './fit.ts'

type Formula = {
  key: string
  rate: Axis
  denominator: Axis
  total: Axis
  power: number
  n: number
  agree: number
}
export type CheckRow = {
  unit: Unit
  rate: Point
  denominator: Point
  total: Point
  computed: number
  gap: number
}
type Inputs = Omit<Formula, 'key' | 'power' | 'n' | 'agree'>
const error = (actual: number, expected: number) => Math.abs(actual - expected) / actual
function* rows(p: Inputs, units: Unit[]) {
  for (const u of units) {
    const rate = p.rate.points.get(u.id),
      denominator = p.denominator.points.get(u.id),
      total = p.total.points.get(u.id)
    if (!rate || !denominator || !total || rate.value <= 0 || denominator.value <= 0 || total.value <= 0)
      continue
    if (rate.date !== denominator.date || total.date !== rate.date) continue
    if (
      p.rate.document &&
      (rate.ref.doc.id !== denominator.ref.doc.id || rate.ref.doc.id !== total.ref.doc.id)
    )
      continue
    yield { unit: u, rate, denominator, total }
  }
}
// The shape "a / b" suggests the denominator only. Learn the decimal
// scale from actual variation. No conversion or unit equivalence is assumed.
export function formulate(part: Partition, axes: Axis[]) {
  const plans: Formula[] = []
  let skipped = 0,
    probes = 0
  if (!axes.some(a => a.metric.unit.includes('/'))) return { plans, probes, skipped }
  const groups = neighborhoods(
    axes,
    part.units.filter(u => !u.test),
  )
  for (const { outcome: rate, neighbors, available } of groups.list) {
    const unit = rate.metric.unit.split('/')
    if (unit.length !== 2 || !unit[0] || !unit[1]) continue
    const denom = normUnit(unit[1])
    const near = neighbors.filter(t => !!t.unlabeled === !!rate.unlabeled)
    const inputs = near.filter(a => normUnit(a.metric.unit) === denom)
    const amounts = near.filter(a => normUnit(a.metric.unit) !== denom && !a.metric.unit.includes('/'))
    skipped +=
      inputs.length * amounts.length -
      Math.min(inputs.length, policy.maxFormulaNeighbors) *
        Math.min(amounts.length, policy.maxFormulaNeighbors)
    for (const denominator of inputs.slice(0, policy.maxFormulaNeighbors))
      for (const total of amounts.slice(0, policy.maxFormulaNeighbors)) {
        probes++
        const p = { rate, denominator, total }
        const sample = [...rows(p, available)]
        if (sample.length < 2 * policy.perBand) continue
        if (
          [rate, denominator, total].some(
            a => new Set(sample.map(v => a.points.get(v.unit.id)!.value)).size < 3,
          )
        )
          continue
        const power = Math.round(
          median(
            sample.map(r => Math.log10((r.rate.value * r.denominator.value) / r.total.value)).sort(asc),
          ),
        )
        if (!Number.isFinite(power) || Math.abs(power) > 9) continue
        const agree = sample.filter(
          r =>
            error(r.rate.value, (r.total.value * 10 ** power) / r.denominator.value) <= policy.relativeGap,
        ).length
        if (agree / sample.length < policy.minAgreement) continue
        const key = fingerprint('relative-error', rate.key, total.key, denominator.key, power)
        plans.push({ ...p, key, power, n: sample.length, agree })
      }
  }
  plans.sort((a, b) => b.agree - a.agree || cmp(a.key, b.key))
  return {
    plans: plans.slice(0, policy.formulas),
    skipped: skipped + Math.max(0, plans.length - policy.formulas),
    probes,
  }
}
export function testFormula(p: Formula, part: Partition, family: number) {
  const values: CheckRow[] = []
  for (const v of rows(
    p,
    part.units.filter(u => u.test),
  )) {
    const computed = (v.total.value * 10 ** p.power) / v.denominator.value
    values.push({ ...v, computed, gap: error(v.rate.value, computed) })
  }
  const agree = values.filter(v => v.gap <= policy.relativeGap).length
  // Randomize pair order by a stable identity-only hash before looking at
  // the values. Exchange the reported rates within disjoint pairs. This is a
  // diagnostic under exchangeability, not independent confirmation of facts.
  const keyed = values
    .map(r => ({ r, key: fingerprint('exchange', r.unit.id) }))
    .sort((a, b) => cmp(a.key, b.key))
  let wins = 0,
    losses = 0,
    ties = 0
  for (let i = 1; i < keyed.length; i += 2) {
    const l = keyed[i - 1].r,
      r = keyed[i].r
    const improvement = error(l.rate.value, r.computed) + error(r.rate.value, l.computed) - l.gap - r.gap
    if (Math.abs(improvement) < 1e-9) ties++
    else if (improvement > 0) wins++
    else losses++
  }
  const vote = check(
    signTail(wins, losses),
    family,
    values.length < policy.minTest || wins + losses < 6 ? '留出读数或非平局交换对不足。' : '',
    wins < losses ? '交换后误差反而更小。' : '',
    agree < values.length * policy.minAgreement ? '留出读数落在误差带内的比例不足。' : '',
  )
  values.sort((a, b) => b.gap - a.gap || cmp(a.unit.id, b.unit.id))
  return { plan: p, values, agree, wins, losses, ties, vote }
}
export type ArithmeticTest = ReturnType<typeof testFormula>
export function dependency(t: ModelTest, tests: ArithmeticTest[], checks: Overlap[] = []) {
  const { cause, outcome } = t.proposal
  if (cause.type !== '数值' || cause.window) return
  const used = [cause.axis.key, outcome.key, ...(cause.second ? [cause.second.key] : [])]
  const related = new Set<string>()
  let exact = false
  for (const { plan: p, vote } of tests) {
    if (vote.state !== '支持复现') continue
    const set = [p.total, p.denominator, p.rate]
    const count = set.filter(a => used.includes(a.key)).length
    if (count < 2) continue
    if (count === 3) exact = true
    for (const a of set) related.add(a.metric.key)
  }
  const repeated = checks.find(row => duplicatesPair(row, used))
  if (repeated) {
    const { left, right } = repeated.plan
    related.add(left.metric.key)
    related.add(right.metric.key)
    return {
      exact: true,
      keys: [...related],
      warning:
        '「' +
        left.metric.label +
        '」与「' +
        right.metric.label +
        '」存在可复算的数值重叠。请查看读数重叠中的原文，暂不据此评分。',
    }
  }
  if (related.size) return { exact, keys: [...related] }
}
