import type { Analysis } from '../../core/engine.ts'
import type { State } from '../../core/model.ts'
import { partition } from '../cognition/hypotheses/partition.ts'
import { observations } from '../cognition/hypotheses/observations.ts'
import { overlaps as diagnose } from '../cognition/hypotheses/overlap.ts'
import { formulate, testFormula } from '../cognition/hypotheses/arithmetic.ts'
import { policy } from '../cognition/hypotheses/calibration.ts'

// A conservative overlap screen for *automatic* weights only. High
// arithmetic agreement can withhold a derived variable but never grants
// a preference or makes a scientific claim. The full study independently
// tests all formula, text and numeric hypotheses in one correction family.
export function sharedMeasurements(s: State, trial: Analysis) {
  const part = partition(s, trial)
  const { axes } = observations(
    s,
    { date: trial.asOf, level: trial.level, revision: 0, alternate: trial },
    part,
  )
  const { plans } = formulate(part, axes)
  const overlaps = new Map<string, Set<string>>()
  for (const p of plans) {
    const check = testFormula(p, part, plans.length)
    if (check.values.length < policy.minTest || check.agree < check.values.length * policy.minAgreement)
      continue
    const entry = overlaps.get(p.rate.metric.key) ?? new Set<string>()
    entry.add(p.total.metric.key)
    entry.add(p.denominator.metric.key)
    overlaps.set(p.rate.metric.key, entry)
  }
  const peers = new Map<string, Set<string>>()
  for (const {
    plan: { left, right },
    withhold,
  } of diagnose(part, axes).items) {
    if (!withhold) continue
    for (const [a, b] of [
      [left, right],
      [right, left],
    ]) {
      const prev = peers.get(a.metric.key) ?? new Set<string>()
      prev.add(b.metric.key)
      peers.set(a.metric.key, prev)
    }
  }
  return { rates: overlaps, peers }
}
