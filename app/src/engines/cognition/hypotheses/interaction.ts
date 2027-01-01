import { asc, cmp, median, policy } from './calibration.ts'
import { horizon } from './chronology.ts'
import type { Window } from './chronology.ts'
import { fingerprint } from './partition.ts'
import type { Neighborhood } from './neighborhood.ts'
import type { Proposal, Reference } from './fit.ts'

export type Joint = {
  min: number
  max: number
  split: number
  centers: number[]
  sizes: number[]
  onlyX: number[]
  onlyZ: number[]
  baseline: '第一项' | '第二项' | '全组'
}
// Both cuts depend on the discovery input dimensions only. An interaction
// can be nominated even if neither single condition has any marginal effect.
function cut(values: number[]) {
  const a = values.sort(asc)
  let best = -1
  for (let i = 2 * policy.perBand; i <= a.length - 2 * policy.perBand; i++) {
    if (a[i] === a[i - 1]) continue
    if (best < 0 || Math.abs(i - a.length / 2) < Math.abs(best - a.length / 2)) best = i
  }
  if (best < 0) return
  return { min: a[0], max: a.at(-1)!, split: a[best - 1] }
}
const combined = (a: number[], b: number[]) => median(a.concat(b).sort(asc))
export const contrast = (c: number[]) => c[3] - c[1] - (c[2] - c[0])
export function fitJoint(samples: { x: number; z: number; y: number }[]): Reference | undefined {
  if (samples.length < 4 * policy.perBand) return
  const first = cut(samples.map(r => r.x)),
    second = cut(samples.map(r => r.z))
  if (!first || !second) return
  const bins: number[][] = [[], [], [], []]
  for (const r of samples) bins[Number(r.x > first.split) * 2 + Number(r.z > second.split)].push(r.y)
  if (bins.some(g => g.length < policy.perBand)) return
  const centers = bins.map(g => median(g.sort(asc)))
  const center = median(bins.flat().sort(asc))
  const onlyX = [combined(bins[0], bins[1]), combined(bins[2], bins[3])]
  const onlyZ = [combined(bins[0], bins[2]), combined(bins[1], bins[3])]
  let joint = 0,
    simpleX = 0,
    simpleZ = 0,
    total = 0
  for (const [idx, items] of bins.entries())
    for (const y of items) {
      joint += Math.abs(y - centers[idx])
      simpleX += Math.abs(y - onlyX[idx >> 1])
      simpleZ += Math.abs(y - onlyZ[idx % 2])
      total += Math.abs(y - center)
    }
  const simple = Math.min(total, simpleX, simpleZ)
  if (
    !simple ||
    1 - joint / simple < policy.minShift ||
    Math.abs(contrast(centers)) < (total / samples.length) * 0.2
  )
    return
  return {
    ...first,
    center,
    left: onlyX[0],
    right: onlyX[1],
    size: samples.length,
    low: bins[0].length + bins[1].length,
    gain: 1 - joint / simple,
    joint: {
      ...second,
      centers,
      sizes: bins.map(g => g.length),
      onlyX,
      onlyZ,
      baseline: simple === total ? '全组' : simple === simpleX ? '第一项' : '第二项',
    },
  }
}

export function interactions(index: Neighborhood[]) {
  const plans: Proposal[] = []
  let probes = 0,
    excluded = 0
  const total = index.reduce(
    (n, row) => n + (row.available.length * row.joint.length * (row.joint.length - 1)) / 2,
    0,
  )
  for (const { outcome, available, joint: rest } of index) {
    const count = (rest.length * (rest.length - 1)) / 2
    if (!count) continue
    // Spread a dense-table budget across outcomes. For a sparse corpus the
    // complete set is considered, including pairs with no individual effect.
    const allowed =
      total > policy.jointVisits
        ? Math.min(count, Math.max(1, Math.floor((count * policy.jointVisits) / total)))
        : count
    excluded += count - allowed
    let tried = 0
    search: for (let j = 1; j < rest.length; j++)
      for (let i = 0; i < j; i++) {
        if (tried++ >= allowed) break search
        const x = rest[i],
          z = rest[j]
        if (x.metric.key === z.metric.key) continue
        const buckets = new Map<Window, { x: number; z: number; y: number }[]>()
        for (const u of available) {
          const l = x.points.get(u.id),
            r = z.points.get(u.id),
            y = outcome.points.get(u.id)!
          if (!l || !r) continue
          const window = horizon(y, l, r)
          if (window === undefined) continue
          const rows = buckets.get(window) ?? []
          rows.push({ x: l.value, z: r.value, y: y.value })
          buckets.set(window, rows)
        }
        probes += Math.max(1, buckets.size)
        for (const [window, rows] of buckets) {
          const model = fitJoint(rows)
          if (!model) continue
          plans.push({
            cause: { type: '数值', axis: x, second: z, window },
            outcome,
            model,
            key: fingerprint('joint', x.key, z.key, outcome.key, ...(window ? [window] : [])),
            priority: model.gain * Math.sqrt(model.size),
          })
        }
      }
  }
  plans.sort((a, b) => b.priority - a.priority || cmp(a.key, b.key))
  return {
    probes,
    plans: plans.slice(0, policy.joint),
    dropped: Math.max(0, plans.length - policy.joint),
    excluded,
  }
}
