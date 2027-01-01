import type { Axis, Point } from './observations.ts'
import type { Partition } from './partition.ts'
import type { Hold } from './structure.ts'
import type { Proposal } from './fit.ts'
import { fingerprint } from './partition.ts'
import { policy, cmp } from './calibration.ts'

// A separate "what if these describe the same quantity?" experiment. The
// strict axes and their sources stay unchanged. No reporting frame can create
// a new measurement, replace a conflict, or be forwarded into preferences.
export function broaden(
  part: Partition,
  eligible: Axis[],
  direct: Axis[],
  held: Map<string, Hold>,
  adopted: Set<string>,
) {
  const empty = { axes: [] as Axis[], widened: 0, conflicts: 0 }
  if (!held.size) return empty
  const byLabel = new Map<string, Axis | null>()
  const slot = (label: string, unit: string) => JSON.stringify([label, unit])
  for (const a of eligible) {
    const k = slot(a.metric.label, a.metric.unit)
    byLabel.set(k, byLabel.has(k) ? null : a)
  }
  const accepted = new Set(direct)
  const families = new Map<Axis, Axis[]>()
  const byField = new Map<string, Axis>()
  for (const a of eligible) {
    let current: Axis | null | undefined = a
    while (current && held.has(current.metric.key)) {
      const h: Hold = held.get(current.metric.key)!
      current = byLabel.get(slot(h.shorter, h.unit))
    }
    if (
      !current ||
      current === a ||
      !accepted.has(current) ||
      !current.metric.key.startsWith('field_') ||
      adopted.has(current.metric.key)
    )
      continue
    const siblings = families.get(current) ?? [current]
    siblings.push(a)
    families.set(current, siblings)
    byField.set(a.metric.key, current)
    byField.set(current.metric.key, current)
  }
  if (!families.size) return empty

  // If several forms occur on one subject, a disagreement or a possible
  // change of meaning must never be resolved by choosing a convenient one.
  const avoid = new Map<Axis, Set<string>>()
  let conflicts = 0
  for (const u of part.units) {
    const found = new Map<Axis, string>()
    for (const d of u.docs)
      for (const c of d.claims) {
        if (c.target !== u.subject) continue
        const base = byField.get(c.key)
        if (!base) continue
        if (found.has(base) && found.get(base) !== c.key) {
          const skipped = avoid.get(base) ?? new Set<string>()
          if (!skipped.has(u.id)) conflicts++
          skipped.add(u.id)
          avoid.set(base, skipped)
        }
        found.set(base, c.key)
      }
  }
  const training = new Set(part.units.filter(u => !u.test).map(u => u.id))
  const scopes = new Map<Axis, Axis>()
  for (const [base, siblings] of families) {
    const points = new Map<string, Point>()
    let count = 0,
      via = 0,
      extra = 0
    for (const a of siblings)
      for (const [id, value] of a.points) {
        if (avoid.get(base)?.has(id)) continue
        if (training.has(id)) {
          count++
          if (a !== base) extra++
          if (value.ref.claim.ai) via++
        }
        points.set(id, a === base ? value : { ...value, variant: a.metric.label })
      }
    if (extra < policy.perBand || count - extra < policy.perBand * 2) continue
    const labels = siblings
      .slice(1)
      .map(a => a.metric.label)
      .sort(cmp)
    scopes.set(base, {
      ...base,
      key: fingerprint('scope-v1', base.key, labels),
      points,
      count,
      via,
      scope: { labels, extra, base: base.key },
    })
  }
  return { axes: scopes.size ? direct.map(a => scopes.get(a) ?? a) : [], widened: scopes.size, conflicts }
}

export function broadened(p: Proposal) {
  return p.cause.type === '数值' && !!(p.outcome.scope || p.cause.axis.scope || p.cause.second?.scope)
}
