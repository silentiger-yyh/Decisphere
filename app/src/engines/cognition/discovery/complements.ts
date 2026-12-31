import { setImmediate as pause } from 'node:timers/promises'
import type { Matrix, Comparison } from '../../memory/neighbors.ts'
import type { StoredBatch } from './reading.ts'

export const norm = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, '')
export type RoleMatch = { probes: string[]; concepts: string[]; weight: number }
export type CrossSearch = Comparison & { complements?: RoleMatch[] }
type Side = { term: string; ids: string[]; vector: Float32Array }
type Hit = { id: number; similarity: number }
const insert = (hits: Hit[], id: number, similarity: number) => {
  if (hits.length >= 3 && hits[2].similarity >= similarity) return
  let n = hits.length
  while (n > 0 && hits[n - 1].similarity < similarity) n--
  hits.splice(n, 0, { id, similarity })
  if (hits.length > 3) hits.length = 3
}
// Search in both directions across different fields. A probe that resembles
// hundreds of other questions can still be the best question for a concept.
// The CPU matrix is tiled. No extra model calls and no generated text in
// evidence slots. Keep the field-specific source IDs (not the joint index).
export async function complementMatches(
  records: StoredBatch[],
  points: Map<string, Float32Array>,
  matrix: Matrix,
  current: () => boolean,
) {
  const queries = new Map<string, Set<string>>(),
    concepts = new Map<string, Set<string>>()
  const add = (map: Map<string, Set<string>>, term: string, id: string) => {
    const key = norm(term)
    if (!points.has(key)) return
    const ids = map.get(key) ?? new Set<string>()
    ids.add(id)
    map.set(key, ids)
  }
  let count = 0
  for (const batch of records)
    if (batch.phase === '通读')
      for (const f of batch.facets) {
        count++
        if (f.probe) add(queries, f.probe, f.source)
        add(concepts, f.concept, f.source)
      }
  const max = Math.max(24, Math.ceil(Math.sqrt(count)))
  const side = (entries: Map<string, Set<string>>): Side[] =>
    [...entries.keys()]
      .sort()
      .filter(k => entries.get(k)!.size <= max)
      .map(term => ({ term, ids: [...entries.get(term)!], vector: points.get(term)! }))
  const q = side(queries),
    c = side(concepts)
  const forward = q.map(() => [] as Hit[]),
    reverse = c.map(() => [] as Hit[])
  let clock = performance.now()
  for (let x = 0; x < q.length; x += 192) {
    const left = q.slice(x, x + 192)
    for (let y = 0; y < c.length; y += 1024) {
      if (!current()) throw Error('已停止')
      const right = c.slice(y, y + 1024)
      const scores = await matrix.compare(
        left.map(e => e.vector),
        right.map(e => e.vector),
      )
      if (scores.length !== left.length * right.length) throw Error('互补检索未完成')
      for (let i = 0; i < left.length; i++)
        for (let j = 0; j < right.length; j++) {
          const score = Math.round(scores[i * right.length + j] * 100000) / 100000
          if (!Number.isFinite(score) || score < 0.55) continue
          const a = left[i],
            b = right[j]
          if (a.ids.length === 1 && b.ids.length === 1 && a.ids[0] === b.ids[0]) continue
          insert(forward[x + i], y + j, score)
          insert(reverse[y + j], x + i, score)
        }
      if (performance.now() - clock > 20) {
        await pause()
        clock = performance.now()
      }
    }
  }
  const results: RoleMatch[] = []
  const paired = new Set<string>()
  const emit = (i: number, j: number, similarity: number) => {
    const key = i + '|' + j
    if (paired.has(key)) return
    paired.add(key)
    const a = forward[i].findIndex(p => p.id === j),
      b = reverse[j].findIndex(p => p.id === i)
    const mutual = a >= 0 && b >= 0
    if (!mutual && similarity < 0.64) return
    if (!mutual && a !== 0 && b !== 0 && similarity < 0.67) return
    const probes = q[i].ids,
      descriptions = c[j].ids
    const weight =
      similarity +
      (mutual ? 0.09 : 0) +
      (a === 0 || b === 0 ? 0.04 : 0) +
      0.04 / (probes.length + descriptions.length)
    results.push({ probes, concepts: descriptions, weight })
  }
  for (const [i, hits] of forward.entries()) for (const h of hits) emit(i, h.id, h.similarity)
  for (const [j, hits] of reverse.entries()) for (const h of hits) emit(h.id, j, h.similarity)
  return results.sort((a, b) => b.weight - a.weight)
}
