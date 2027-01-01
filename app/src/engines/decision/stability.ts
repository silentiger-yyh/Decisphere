import { tieShare, utility } from '../../core/engine.ts'
import type { Analysis, Row } from '../../core/engine.ts'
import { fmt } from '../../core/model.ts'
import type { Metric } from '../../core/model.ts'
import type { Scope } from './cohort.ts'

type Crossing = { share: number; id: string; name: string }
type Interval = { key: string; label: string; current: number; lower?: Crossing; upper?: Crossing }
type Endpoint = {
  removed: string
  leader: string
  name: string
  score: number
  margin: number
  axes: string[]
  inversions: number
  tied: boolean
}
const eps = 1e-7

// Intersect every challenger's winning half-space in a single coordinate.
// Comparing just the runner-up misses changes caused by a different specialist.
function intervals(left: Row, rows: Row[]) {
  const bands: Interval[] = []
  for (const [i, c] of left.cells.entries()) {
    if (!c.weight || c.weight >= 1) continue
    const band: Interval = { key: c.metric.key, label: c.metric.label, current: c.weight }
    for (const r of rows) {
      if (r === left) continue
      const other = r.cells[i]
      if (other.metric.key !== c.metric.key) throw Error('试算指标顺序不一致')
      const p = tieShare(left.lo - r.lo, c, other)
      if (!p) continue
      const item = { share: p.share, id: r.entity.id, name: r.entity.name }
      if (p.firstWinsAbove) {
        if (!band.lower || p.share > band.lower.share) band.lower = item
      } else if (!band.upper || p.share < band.upper.share) band.upper = item
    }
    bands.push(band)
  }
  return bands
}

// Count strict reversals, excluding ties on either scale, in O(n log n).
// Insert earlier, strictly higher scores into a prefix-count tree on the
// new scale. This avoids materializing pairs in large projects.
export function rankReversals(items: { before: number; after: number }[]) {
  const values = items.map(x => x.after).sort((a, b) => a - b)
  const sorted = [...items].sort((a, b) => b.before - a.before)
  const lower = (v: number) => {
    let lo = 0,
      hi = values.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (values[mid] < v) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  const counts = new Uint32Array(items.length + 1)
  let j = 0,
    total = 0
  for (const row of sorted) {
    while (j < sorted.length && sorted[j].before > row.before + eps) {
      const pos = lower(sorted[j++].after) + 1
      for (let x = pos; x < counts.length; x += x & -x) counts[x]++
    }
    for (let x = lower(row.after - eps); x > 0; x -= x & -x) total += counts[x]
  }
  return total
}

// Only compare complete linear trials. Removing one *object* changes all
// endpoints it supported. This is not a source retraction or a re-read.
function leaveOneOut(a: Analysis, metrics: Metric[]) {
  const result: Endpoint[] = []
  if (a.ready.length < 3 || metrics.length < 2 || metrics.some(m => m.half !== undefined)) return result
  const columns = metrics.map(m => a.metrics.findIndex(v => v.key === m.key))
  if (columns.some(i => i < 0)) return result
  const rows = a.ready
  const edge = new Map<Row, Map<number, Metric>>()
  for (const i of columns) {
    const m = a.metrics[i]
    const higher = m.ideal > m.worst
    const sorted = rows.map(r => ({ r, v: r.cells[i].val! })).sort((a, b) => a.v - b.v)
    const last = sorted.length - 1
    if (sorted[0].v !== Math.min(m.ideal, m.worst) || sorted[last].v !== Math.max(m.ideal, m.worst))
      return result
    for (const end of [0, last]) {
      const low = sorted[end === 0 ? 1 : 0].v,
        high = sorted[end === last ? last - 1 : last].v
      const r = sorted[end].r
      if (r === a.leader || sorted[end].v === sorted[end === 0 ? 1 : last - 1].v) continue
      if (!edge.has(r)) edge.set(r, new Map())
      edge.get(r)!.set(i, { ...m, ideal: higher ? high : low, worst: higher ? low : high })
    }
  }
  for (const [removed, edits] of edge) {
    // Flat columns become non-discriminating. A full re-evaluation of
    // eligibility would be needed before stating a score in that case.
    if ([...edits.values()].some(x => x.ideal === x.worst)) continue
    const value = (r: Row) => {
      let score = r.lo
      for (const [i, m] of edits) {
        const c = r.cells[i]
        score += utility(m, c.val!) * c.weight - c.lo
      }
      return score
    }
    const base = value(a.leader!)
    let best = base,
      top = a.leader!,
      tied = false
    const ranking = [{ before: a.leader!.lo, after: base }]
    for (const r of rows) {
      if (r === removed || r === a.leader) continue
      const score = value(r)
      ranking.push({ before: r.lo, after: score })
      if (score > best + eps) {
        best = score
        top = r
        tied = false
      } else if (Math.abs(score - best) <= eps) tied = true
    }
    const inversions = rankReversals(ranking)
    if (inversions || tied)
      result.push({
        tied,
        inversions,
        removed: removed.entity.id,
        leader: top.entity.id,
        name: top.entity.name,
        score: best,
        margin: best - base,
        axes: [...edits.values()].map(m => m.label),
      })
  }
  return result.sort((a, b) => b.margin - a.margin)
}

export function trialSensitivity(a: Analysis, scope: Scope) {
  const count = scope.metrics.length
  if (count < 2 || !a.leader || a.tie || a.ready.length < 2) return
  if (a.ready.some(r => Math.abs(r.hi - r.lo) > eps || r.cells.some(c => c.weight > 0 && c.val === null)))
    return
  const bands = intervals(a.leader, a.ready)
  const options = bands.flatMap(b =>
    [b.lower, b.upper].flatMap(x =>
      x ? [{ ...x, metric: b.label, current: b.current, distance: Math.abs(x.share - b.current) }] : [],
    ),
  )
  const nearest = options.sort((a, b) => a.distance - b.distance || a.metric.localeCompare(b.metric))[0]
  const endpoints = scope.comparison?.covered === a.ready.length ? leaveOneOut(a, scope.metrics) : []
  const flips = endpoints.filter(c => !c.tied && c.leader !== a.leader!.entity.id)
  const largest = [...endpoints].sort((p, q) => q.inversions - p.inversions)[0]
  const text = nearest
    ? '在可排序对象中固定端点，其余权重同比调整。「' +
      nearest.metric +
      '」从 ' +
      fmt(nearest.current * 100, 2) +
      '% 变为约 ' +
      fmt(nearest.share * 100, 2) +
      '% 时，首位和「' +
      nearest.name +
      '」同分。'
    : ''
  const change = flips[0] ?? largest
  const warning = change
    ? '保持指标及权重，移出「' +
      a.entities.get(change.removed)!.name +
      '」后重定端点，' +
      (change.inversions ? change.inversions + ' 对候选的先后会对调，' : '') +
      (change.tied
        ? '会出现首位并列。'
        : change.leader === a.leader.entity.id
          ? '首位不变。'
          : '「' + change.name + '」会领先。')
    : ''
  return { bands, flips, endpoints, nearest, text, warning }
}
