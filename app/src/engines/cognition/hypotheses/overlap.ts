import { asc, cmp, median, policy } from './calibration.ts'
import { fingerprint } from './partition.ts'
import type { Partition, Unit } from './partition.ts'
import type { Axis, Point } from './observations.ts'
import { neighborhoods } from './neighborhood.ts'

// This is a descriptive veto, separate from significance tests. A shared
// template, a legitimate definition and a copying error can look identical.
type Basis = { left: Axis; right: Axis }
type Formula = { mode: '差值' | '倍数'; value: number }
type Pair = { unit: Unit; x: Point; y: Point }
export type OverlapRow = Pair & { predicted: number | null; matches: boolean }
type Plan = Basis &
  Formula & {
    key: string
    offered: number
    fits: number
  }
const comparable = ({ left, right }: Basis, u: Unit): Pair | undefined => {
  const x = left.points.get(u.id),
    y = right.points.get(u.id)
  if (!x || !y || x.date !== y.date) return
  if (left.document && x.ref.doc.id !== y.ref.doc.id) return
  return { x, y, unit: u }
}
function assess(row: Pair, rule: Formula): OverlapRow {
  const x = row.x.value,
    y = row.y.value,
    predicted = rule.mode === '差值' ? x + rule.value : x * rule.value
  // Only compensate for machine rounding, never an empirical percentage.
  const gap = Math.abs(y - predicted)
  const tolerance = 8 * Number.EPSILON * Math.max(Math.abs(predicted), Math.abs(y))
  const valid = Number.isFinite(predicted)
  return { ...row, predicted: valid ? predicted : null, matches: valid && gap <= tolerance }
}
function varied(rows: OverlapRow[]) {
  const yes = rows.filter(r => r.matches)
  return (['x', 'y'] as const).every(k => new Set(yes.map(r => r[k].value)).size >= policy.perBand)
}
function learn(p: Basis, sample: Pair[]): Plan | undefined {
  if (sample.length < policy.minTest) return
  let best: Plan | undefined
  for (const mode of ['差值', '倍数'] as const) {
    const candidates = sample.flatMap(({ x, y }) => {
      const n = mode === '差值' ? y.value - x.value : y.value / x.value
      return Number.isFinite(n) && (mode === '差值' || n > 0) ? [n] : []
    })
    if (candidates.length < policy.perBand) continue
    const value = median(candidates.sort(asc))
    if (!Number.isFinite(value)) continue
    const checks = sample.map(row => assess(row, { mode, value }))
    const fits = checks.filter(row => row.matches).length
    if (fits < sample.length * policy.minAgreement || fits <= (best?.fits ?? 0) || !varied(checks)) continue
    best = {
      ...p,
      mode,
      value,
      offered: sample.length,
      fits,
      key: fingerprint('measurement-overlap', p.left.key, p.right.key, mode, value),
    }
  }
  return best
}
function review(plan: Plan, units: Unit[]) {
  const rows: OverlapRow[] = []
  const gaps = { left: 0, right: 0, neither: 0, unaligned: 0 }
  for (const u of units) {
    const pair = comparable(plan, u)
    if (pair) rows.push(assess(pair, plan))
    else if (plan.left.points.has(u.id)) {
      if (plan.right.points.has(u.id)) gaps.unaligned++
      else gaps.left++
    } else if (plan.right.points.has(u.id)) gaps.right++
    else gaps.neither++
  }
  rows.sort((a, b) => Number(a.matches) - Number(b.matches) || cmp(a.unit.id, b.unit.id))
  const yes = rows.filter(r => r.matches).length
  return { rows, gaps, yes, diverse: varied(rows) }
}
function screen(p: Plan, training: Unit[], holdout: Unit[]) {
  const initial = review(p, training),
    test = review(p, holdout)
  const overlap = (s: ReturnType<typeof review>) =>
    s.rows.length >=
    (s.rows.length + Math.min(s.gaps.left, s.gaps.right) + s.gaps.unaligned) * policy.minAgreement
  const status =
    test.rows.length < policy.minTest
      ? '留出不足'
      : test.yes < test.rows.length * policy.minAgreement
        ? '留出偏离'
        : !test.diverse
          ? '变化不足'
          : !overlap(initial) || !overlap(test)
            ? '同时观测不足'
            : '可能重叠'
  return { plan: p, initial, test, status, withhold: status === '可能重叠' }
}
export type Overlap = ReturnType<typeof screen>

// Fit once per unordered pair, even when both directions survive the
// neighborhood cap. Do not fit or select a second rule on the held-out data.
export function overlaps(part: Partition, axes: Axis[]) {
  const labels = new Map<string, Axis[]>()
  for (const a of axes) {
    const unit = a.metric.unit
    if (!unit.trim() || a.unlabeled || a.scope) continue
    const key = JSON.stringify([!!a.document, unit])
    const list = labels.get(key) ?? []
    list.push(a)
    labels.set(key, list)
  }
  const training = part.units.filter(u => !u.test),
    holdout = part.units.filter(u => u.test)
  const plans: Plan[] = []
  let screened = 0,
    skipped = 0
  const seen = new Set<string>()
  const groups = [...labels.values()].filter(group => group.length > 1)
  if (!groups.length) return { items: [], screened, skipped }
  const byId = new Map(training.map(u => [u.id, u]))
  // Build sparse neighborhoods by unit before imposing a neighbor cap.
  // Unrelated quantities in a wide import cannot crowd out a valid pair.
  for (const group of groups) {
    const present = new Set<Unit>()
    for (const axis of group)
      for (const key of axis.points.keys()) {
        const unit = byId.get(key)
        if (unit) present.add(unit)
      }
    const edges = neighborhoods(group, [...present])
    skipped += edges.excluded
    for (const { outcome, neighbors: options, available } of edges.list) {
      skipped += Math.max(0, options.length - policy.maxFormulaNeighbors)
      for (const other of options.slice(0, policy.maxFormulaNeighbors)) {
        const [left, right] = cmp(outcome.key, other.key) < 0 ? [outcome, other] : [other, outcome]
        const key = JSON.stringify([left.key, right.key])
        if (seen.has(key)) continue
        seen.add(key)
        screened++
        const pair = { left, right }
        const sample = available.flatMap(u => comparable(pair, u) ?? [])
        const plan = learn(pair, sample)
        if (plan) plans.push(plan)
      }
    }
  }
  plans.sort((a, b) => b.fits - a.fits || cmp(a.key, b.key))
  skipped += Math.max(0, plans.length - policy.formulas)
  return {
    items: plans.slice(0, policy.formulas).map(p => screen(p, training, holdout)),
    screened,
    skipped,
  }
}
export function duplicatesPair(t: Overlap, keys: string[]) {
  return t.withhold && keys.includes(t.plan.left.key) && keys.includes(t.plan.right.key)
}
