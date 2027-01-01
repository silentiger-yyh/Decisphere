import { roleNeighbors } from '../../memory/rectangular.ts'
import type { CrossMemo } from '../../memory/rectangular.ts'
import type { Matrix, Comparison } from '../../memory/neighbors.ts'
import type { StoredBatch } from './reading.ts'
import type { comparePerspectives } from './perspectives.ts'

export const norm = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, '')
export type RoleMatch = { probes: string[]; concepts: string[]; weight: number }
export type CrossSearch = Comparison & {
  complements?: RoleMatch[]
  joint?: Awaited<ReturnType<typeof comparePerspectives>>
}
type Side = { term: string; ids: string[]; vector: Float32Array }
// Search in both directions across different fields. A probe that resembles
// hundreds of other questions can still be the best question for a concept.
// The CPU matrix is tiled. No extra model calls and no generated text in
// evidence slots. Keep the field-specific source IDs (not the joint index).
export async function complementMatches(
  records: StoredBatch[],
  points: Map<string, Float32Array>,
  matrix: Matrix,
  current: () => boolean,
  memo?: CrossMemo,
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
  const { forward, reverse } = await roleNeighbors(q, c, matrix, current, memo)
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
