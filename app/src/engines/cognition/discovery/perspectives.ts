import { setImmediate as pause } from 'node:timers/promises'
import { dot, normalize } from '../../memory/contract.ts'
import { nearest } from '../../memory/neighbors.ts'
import type { Matrix, Neighbors, Comparison } from '../../memory/neighbors.ts'
import type { StoredBatch } from './reading.ts'
import { norm } from './complements.ts'

export type JointBasis = '双向问题' | '相近提问'
export type JointCandidate = { a: string; b: string; strength: number; basis?: JointBasis }
type Vector = Float32Array
type View = {
  source: string
  quote: Vector
  topic: Vector
  probe: Vector
  condition?: Vector
  weight: number
  wording: Set<string>
  distinct: number
}

function combine(view: View) {
  const v = new Float32Array(view.topic.length)
  for (let i = 0; i < v.length; i++)
    v[i] = view.topic[i] + view.quote[i] + view.probe[i] + 0.5 * (view.condition?.[i] ?? 0)
  return dot(v, v) > 0 ? normalize(v) : undefined
}

// A statement may be a useful answer to a question even though neither ranks
// among the other's closest words. Search a second, passage-level space built
// only from already authorized annotations. Repeated templates are covered by
// the existing routes. Never turn a retrieval score into an observation.
export async function comparePerspectives(
  records: StoredBatch[],
  points: Map<string, Vector>,
  matrix: Matrix,
  current: () => boolean,
  memo?: { previous?: Neighbors; result?: Comparison },
) {
  const terms = new Map<string, Set<string>>()
  const facets = records.filter(r => r.phase === '通读').flatMap(r => r.facets)
  for (const f of facets)
    for (const s of [f.concept, f.condition, f.probe ?? '']) {
      const k = norm(s)
      if (k.length < 2) continue
      const set = terms.get(k) ?? new Set<string>()
      set.add(f.source)
      terms.set(k, set)
    }
  const gramCounts = new Map<string, number>()
  const views = new Map<string, View>(),
    vectors = new Map<string, Vector>()
  for (const f of facets) {
    if (!current()) throw Error('已停止')
    const keys = [f.concept, f.probe ?? '', f.condition].map(norm)
    const distinct = Array.from(new Set(keys.filter(k => terms.has(k))))
    // Require the equivalent of two informative fields. A different sentence
    // ending on ten thousand copies of the same form must not buy ten thousand slots.
    const weight = distinct.reduce((n, k) => n + 1 / Math.sqrt(terms.get(k)!.size), 0)
    if (distinct.filter(k => terms.get(k)!.size <= 2).length < 2) continue
    const topic = points.get(keys[0]),
      probe = points.get(keys[1]),
      condition = points.get(keys[2]),
      quote = points.get(norm(f.quote))
    if (!topic || !probe || !quote || keys[0] === keys[1]) continue
    const wording = new Set<string>()
    for (const field of [...keys, norm(f.quote)])
      for (let i = 1; i < field.length; i++) wording.add(field.slice(i - 1, i + 1))
    const v = {
      source: f.source,
      topic,
      quote,
      probe,
      condition,
      weight: weight / distinct.length,
      wording,
      distinct: 0,
    }
    const vector = combine(v)
    if (!vector) continue
    const id = [f.source, ...keys, norm(f.quote)].join('\n')
    views.set(id, v)
    vectors.set(id, vector)
  }
  // Near-duplicate forms often change just a time or a number, making
  // entire fields unique. Scope this test to the additional complementary
  // channel. Timelines, conflicts and regular retrieval still see every form.
  for (const v of views.values()) for (const g of v.wording) gramCounts.set(g, (gramCounts.get(g) ?? 0) + 1)
  for (const v of views.values()) {
    v.distinct =
      views.size < 40
        ? 1
        : [...v.wording].filter(g => gramCounts.get(g)! <= 2).length / Math.max(1, v.wording.size)
    v.wording.clear()
  }
  const table = await nearest(vectors, matrix, memo?.previous, () => {}, current, 8)
  if (memo) memo.result = table
  const scores = new Map<string, JointCandidate>()
  const rows = table.hashes.map(k => views.get(k)!)
  // Local similarity scaling. Repeated forms can be extremely close to
  // hundreds of interchangeable neighbors. Ask how exceptional this pair
  // is for both participants, not just how high their cosine is.
  const neighborhoods = rows.map((_, i) => {
    let count = 0,
      sum = 0
    for (let k = 0; k < table.width; k++) {
      const slot = i * table.width + k,
        j = table.ids[slot]
      if (j < 0) break
      if (rows[i].source === rows[j].source) continue
      count++
      sum += table.scores[slot] / 100000
    }
    return count >= 4 ? sum / count : undefined
  })
  const response = (x: View, y: View) =>
    Math.max(dot(x.probe, y.topic), dot(x.probe, y.quote), y.condition ? dot(x.probe, y.condition) : 0)
  // In a dense neighborhood even reciprocal nearest passages can have a
  // small absolute margin. Hold the candidate out of its own reference set.
  // A common generic question, tied with another neighbor, is not distinctive.
  function rivals(i: number, j: number) {
    let count = 0,
      out = 0,
      into = 0,
      best = -Infinity
    const x = rows[i]
    for (let k = 0; k < table.width; k++) {
      const other = table.ids[i * table.width + k]
      if (other < 0) break
      const y = rows[other]
      if (y.source === x.source || y.source === rows[j].source) continue
      out += response(x, y)
      into += response(y, x)
      best = Math.max(best, dot(x.probe, y.probe))
      count++
    }
    if (count >= 4) return { out: out / count, into: into / count, best }
  }
  function relativeMatch(
    i: number,
    j: number,
    q: number,
    r: number,
    mutual: boolean,
  ): JointBasis | undefined {
    const x = rivals(i, j),
      y = rivals(j, i)
    if (!x || !y) return
    if (mutual && q > x.out && r > y.out) return '双向问题'
    if (
      dot(rows[i].probe, rows[j].probe) > Math.max(x.best, y.best) + 1e-6 &&
      (q > Math.max(x.out, y.into) || r > Math.max(y.out, x.into))
    )
      return '相近提问'
  }
  let clock = performance.now()
  for (const [i, x] of rows.entries()) {
    if (!current()) throw Error('已停止')
    if (performance.now() - clock > 20) {
      await pause()
      clock = performance.now()
    }
    for (let k = 0; k < table.width; k++) {
      const pos = i * table.width + k,
        j = table.ids[pos]
      if (j < 0) break
      const y = rows[j]
      if (x.source === y.source || Math.max(x.distinct, y.distinct) < 0.15) continue
      const similarity = table.scores[pos] / 100000
      if (similarity < 0.56) continue
      const q = response(x, y),
        r = response(y, x)
      const support = Math.max(dot(x.topic, y.quote), dot(x.quote, y.topic), dot(x.topic, y.topic))
      // Two signals are required. Similar boilerplate questions alone cannot nominate a pair.
      const reverse = table.ids.subarray(j * table.width, (j + 1) * table.width).indexOf(i)
      if (reverse < 0 && k > 1) continue
      const left = neighborhoods[i],
        right = neighborhoods[j]
      const contrast = left === undefined || right === undefined ? 0 : similarity - (left + right) / 2
      const corroborated = Math.max(q, r) >= 0.55 && Math.min(q, r) >= 0.4 && support >= 0.49
      // A need can be answered by a bulletin that asks no reciprocal question.
      // For mutual best matches with local separation, use the mean response
      // and a lower bound on the weaker side. Avoid rewarding a lone keyword.
      const plausible = Math.min(q, r) >= 0.3 && (q + r) / 2 >= 0.45 && support >= 0.35
      const mutual = k === 0 && reverse === 0
      const distinctive = mutual && contrast > 0.04 && plausible
      if (Math.min(x.distinct, y.distinct) < 0.15 && !distinctive) continue
      let basis: JointBasis | undefined
      if (!corroborated && !distinctive) {
        if (!plausible || k > 1 || contrast <= 0) continue
        basis = relativeMatch(i, j, q, r, mutual)
        if (!basis) continue
      }
      const strength =
        2 * contrast +
        0.17 * similarity +
        (0.13 * (q + r)) / 2 +
        0.1 * support +
        (reverse >= 0 ? 0.05 : 0) +
        (distinctive ? 0.08 : 0) +
        0.04 * Math.min(x.weight, y.weight)
      const [a, b] = [x.source, y.source].sort()
      const key = a + '|' + b
      const saved = scores.get(key)
      if (
        !saved ||
        (saved.basis && !basis) ||
        (Boolean(saved.basis) === Boolean(basis) && strength > saved.strength)
      )
        scores.set(key, { a, b, strength, ...(basis ? { basis } : {}) })
    }
  }
  const proposals = [...scores.values()].sort(
    (x, y) =>
      Number(!!x.basis) - Number(!!y.basis) ||
      y.strength - x.strength ||
      x.a.localeCompare(y.a) ||
      x.b.localeCompare(y.b),
  )
  return { proposals, pairs: table.pairs, views: rows.length }
}
