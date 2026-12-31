import type { Comparison } from '../../memory/neighbors.ts'

export type Alignment = { a: string; b: string; score: number; gap: number; reciprocal: boolean }
export function alignConcepts(table: Comparison) {
  const { width, hashes, ids, scores } = table
  const rows = hashes.map((_, i) => {
    const items: { key: number; value: number }[] = []
    for (let j = 0; j < width; j++) {
      const pos = i * width + j
      if (ids[pos] < 0) break
      items.push({ key: ids[pos], value: scores[pos] / 100000 })
    }
    return items
  })
  const pairs = new Map<string, Alignment>()
  const baseline = (i: number, peer: number) => {
    const context = rows[i].filter(t => t.key !== peer).slice(0, 5)
    return context.length ? context.reduce((n, v) => n + v.value, 0) / context.length : 0.5
  }
  // A distinct mutual neighbor can be more useful than a high cosine in a
  // repetitive topic. Local contrast is a routing signal, never a fact.
  for (const [i, x] of rows.entries()) {
    for (const [rank, p] of x.slice(0, 3).entries()) {
      const j = p.key
      const key = i < j ? i + ':' + j : j + ':' + i
      if (pairs.has(key)) continue
      const reverse = rows[j].findIndex(t => t.key === i)
      const reciprocal = reverse >= 0 && reverse < 3
      const gap = p.value - (baseline(i, j) + baseline(j, i)) / 2
      const outlier = reciprocal && rank < 2 && reverse < 2 && gap >= 0.085 && p.value >= 0.5
      // Reserve an encounter for strict mutual firsts even in a dense
      // vocabulary. This changes who gets compared, never what is concluded.
      const mutualFirst = rank === 0 && reverse === 0 && p.value > 0
      if (!mutualFirst && !outlier && p.value < 0.62) continue
      const score = p.value + gap * 0.7 + (mutualFirst ? 0.15 : reciprocal ? 0.08 : 0)
      pairs.set(key, { a: hashes[i], b: hashes[j], score, gap, reciprocal })
    }
  }
  return [...pairs.values()].sort((p, q) => q.score - p.score)
}
