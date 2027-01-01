import type { Finding } from '../relations.ts'
import type { Analysis } from '../../../core/engine.ts'
import { observedPoint } from './observations.ts'
import type { Axis, Point } from './observations.ts'
import type { Partition } from './partition.ts'
import { cmp } from './calibration.ts'

type Coordinates = { id: string; x: number; y: number }

// Count all unordered pairs without constructing an O(n^2) graph.
// A prefix-sum tree holds y coordinates of strictly smaller x values.
// Equal x values enter together, equal y values enter neither direction.
// Examples come from the same sweep, not from a separate retrieval sample.
export function countOrders<T extends Coordinates>(points: readonly T[]) {
  const values = [...new Set(points.map(v => v.y))].sort((a, b) => a - b)
  const rank = new Map(values.map((v, i) => [v, i + 1]))
  const tree = new Float64Array(values.length + 1)
  const sum = (i: number) => {
    let n = 0
    for (; i > 0; i -= i & -i) n += tree[i]
    return n
  }
  const ordered = [...points].sort((a, b) => a.x - b.x || a.y - b.y || cmp(a.id, b.id))
  let rising = 0,
    falling = 0
  let min: T | undefined, max: T | undefined
  let up: [T, T] | undefined, down: [T, T] | undefined
  for (let i = 0; i < ordered.length; ) {
    let j = i
    while (j < ordered.length && ordered[j].x === ordered[i].x) {
      const row = ordered[j++]
      const k = rank.get(row.y)!
      rising += sum(k - 1)
      falling += i - sum(k)
      if (!up && min && min.y < row.y) up = [min, row]
      if (!down && max && max.y > row.y) down = [max, row]
    }
    for (; i < j; i++) {
      const row = ordered[i]
      for (let k = rank.get(row.y)!; k < tree.length; k += k & -k) tree[k]++
      if (!min || row.y < min.y) min = row
      if (!max || row.y > max.y) max = row
    }
  }
  return {
    rising,
    falling,
    tied: (points.length * Math.max(0, points.length - 1)) / 2 - rising - falling,
    up,
    down,
  }
}

type Reading = Coordinates & { name: string; first: Point; second: Point }
export type OrderCheck = {
  date: string
  x: string
  y: string
  seed: number
  higher: boolean
  available: number
  skipped: number
  matches: number
  reversals: number
  tied: number
  support?: [Reading, Reading]
  counter?: [Reading, Reading]
}

// This is a new, falsifiable question suggested by the citations. It is
// never a translation or a validation of the model's prose. There are no
// independent votes here: many pairs share an observation.
export function orderChecks(axes: Axis[], part: Partition, a: Analysis) {
  const key = (label: string, unit: string) => JSON.stringify([label, unit])
  const lookup = new Map(axes.map(axis => [key(axis.metric.key, axis.metric.unit), axis]))
  return (link: Finding, excluded: Set<string>): OrderCheck | undefined => {
    const cited = new Set<string>(),
      measures = new Map<Axis, Set<string>>()
    for (const ref of link.anchors) {
      const u = part.byDoc.get(ref.doc)
      if (!u?.subject) return
      const doc = u.docs.find(d => d.id === ref.doc)!
      const start = ref.start ?? doc.text.indexOf(ref.quote)
      if (
        start < 0 ||
        !ref.quote ||
        doc.text.slice(start, start + ref.quote.length) !== ref.quote ||
        (ref.start === undefined && doc.text.indexOf(ref.quote, start + 1) >= 0)
      )
        return
      cited.add(u.id)
      for (const c of doc.claims) {
        if (c.target !== u.subject) continue
        const axis = lookup.get(key(c.key, c.unit))
        const point = axis?.points.get(u.id)
        if (!axis || !point || point.ref.origin !== a.group.get(doc.id)) continue
        // The canonical representative can be a forwarded copy. Recheck
        // the actual citation, including offsets, date and eligibility.
        const local = observedPoint(
          { doc, claim: c, origin: point.ref.origin, skip: '' },
          axis.metric.key,
          u.subject,
          point.value,
          part,
        )
        if (
          !local ||
          local.date !== point.date ||
          local.start < start ||
          local.start + local.quote.length > start + ref.quote.length
        )
          continue
        if (!measures.has(axis)) measures.set(axis, new Set())
        measures.get(axis)!.add(u.id)
      }
    }
    // Do not choose a convenient subset of an ambiguous multi-axis claim.
    if (
      cited.size < 2 ||
      measures.size !== 2 ||
      [...measures.values()].some(ids => ids.size !== cited.size)
    )
      return
    const [first, second] = [...measures.keys()].sort((x, y) => cmp(x.key, y.key))
    if (first.metric.key === second.metric.key) return
    let date = ''
    const seed: Coordinates[] = []
    for (const id of cited) {
      const x = first.points.get(id)!,
        y = second.points.get(id)!
      if (!x.date || x.date !== y.date || (date && date !== x.date)) return
      date = x.date
      seed.push({ id, x: x.value, y: y.value })
    }
    const direction = countOrders(seed)
    if (direction.tied || (direction.rising > 0 && direction.falling > 0)) return
    const higher = !!direction.rising
    const pool: Reading[] = []
    let skipped = 0
    for (const u of part.units) {
      if (!u.subject || cited.has(u.id)) continue
      const x = first.points.get(u.id),
        y = second.points.get(u.id)
      if (
        !x ||
        !y ||
        x.date !== date ||
        y.date !== date ||
        u.docs.some(d => excluded.has(a.group.get(d.id)!))
      ) {
        skipped++
        continue
      }
      pool.push({
        id: u.id,
        name: a.entities.get(u.subject)!.name,
        x: x.value,
        y: y.value,
        first: x,
        second: y,
      })
    }
    const result = countOrders(pool)
    return {
      date,
      x: first.metric.label,
      y: second.metric.label,
      higher,
      seed: seed.length,
      available: pool.length,
      skipped,
      matches: higher ? result.rising : result.falling,
      reversals: higher ? result.falling : result.rising,
      tied: result.tied,
      support: higher ? result.up : result.down,
      counter: higher ? result.down : result.up,
    }
  }
}
