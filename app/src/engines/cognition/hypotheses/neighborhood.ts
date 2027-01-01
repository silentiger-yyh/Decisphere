import { cmp, policy } from './calibration.ts'
import type { Unit } from './partition.ts'
import type { Axis } from './observations.ts'

export type Neighborhood = { outcome: Axis; available: Unit[]; neighbors: Axis[]; joint: Axis[] }

// Index by object, not by top-K global field frequency. Even an uncommon
// field in a separate cohort can nominate every co-observed neighbor.
// Screening counts come only from discovery groups. Fitting and validation
// always go back to all eligible rows, never the screening subset.
export function neighborhoods(axes: Axis[], training: Unit[]) {
  const byUnit = new Map(training.map(u => [u.id, { unit: u, fields: [] as number[] }]))
  const columns: Unit[][] = axes.map(() => [])
  for (const [index, axis] of axes.entries())
    for (const id of axis.points.keys()) {
      const row = byUnit.get(id)
      if (!row) continue
      row.fields.push(index)
      columns[index].push(row.unit)
    }
  let wide = 0,
    excluded = 0,
    edges = 0
  for (const { fields } of byUnit.values()) if (fields.length > policy.peersPerUnit + 1) wide++
  const list: Neighborhood[] = []
  for (const [idx, outcome] of axes.entries()) {
    const available = columns[idx]
    const counts = new Map<number, number>()
    for (const row of available) {
      const fields = byUnit.get(row.id)!.fields
      const width = Math.min(fields.length - 1, policy.peersPerUnit)
      const origin = fields.indexOf(idx)
      // Bound pathological dense tables symmetrically, including the tail
      // rather than giving every outcome the same first columns.
      for (let i = 0; i < width; i++) {
        const offset = i % 2 === 0 ? Math.floor(i / 2) + 1 : -Math.floor(i / 2) - 1
        const n = fields[(origin + offset + fields.length) % fields.length]
        if (axes[n].metric.key === outcome.metric.key) continue
        counts.set(n, (counts.get(n) ?? 0) + 1)
      }
    }
    const pairs = [...counts]
      .filter(([, n]) => n >= 2 * policy.perBand)
      .sort((a, b) => b[1] - a[1] || cmp(axes[a[0]].key, axes[b[0]].key))
    const kept = pairs.slice(0, policy.peersPerAxis)
    excluded += pairs.length - kept.length
    edges += kept.length
    const neighbors = kept.map(([n]) => axes[n])
    const joint = outcome.document
      ? []
      : kept.filter(([, n]) => n >= 4 * policy.perBand).map(([n]) => axes[n])
    available.sort((a, b) => cmp(a.id, b.id))
    list.push({ outcome, available, neighbors, joint })
  }
  return { list, wide, excluded, edges }
}
