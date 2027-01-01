import { policy } from './calibration.ts'
type Token = { word: string; count: number; ai: number }

// A separate nomination budget for associated words below the frequency
// cutoff. Misra-Gries reductions keep the candidate table bounded. These
// approximate counts are NEVER used for fitting a test or showing evidence.
export function longTail(vocabulary: Token[], records: string[][]) {
  const head = vocabulary.slice(0, policy.expressions)
  const base = vocabulary.length
  let reductions = 0
  if (head.length === base) return { chosen: head, promoted: 0, reductions }
  const keys = new Map(vocabulary.map((t, i) => [t.word, i]))
  const pairs = new Map<number, number>()
  for (const words of records) {
    const ids = words.flatMap(w => (keys.has(w) ? [keys.get(w)!] : [])).sort((a, b) => a - b)
    for (let j = 1; j < ids.length; j++) {
      const b = ids[j]
      if (b < policy.expressions) continue
      for (let i = 0; i < j; i++) {
        const key = ids[i] * base + b
        const previous = pairs.get(key)
        if (previous || pairs.size < policy.tailEdges) pairs.set(key, (previous ?? 0) + 1)
        else {
          reductions++
          for (const [k, n] of pairs)
            if (n === 1) pairs.delete(k)
            else pairs.set(k, n - 1)
        }
      }
    }
  }
  const picks: { a: number; b: number; strength: number }[] = []
  for (const [n, both] of pairs) {
    if (both < policy.perBand) continue
    const a = Math.floor(n / base),
      b = n % base
    const left = vocabulary[a],
      right = vocabulary[b]
    if (left.word.includes(right.word) || right.word.includes(left.word)) continue
    const lift = (both * records.length) / (left.count * right.count)
    if (lift >= 1.25) picks.push({ a, b, strength: Math.sqrt(both) * Math.log(lift) })
  }
  const selected = new Set<number>()
  for (const { a, b } of picks.sort((l, r) => r.strength - l.strength || l.a - r.a || l.b - r.b)) {
    const additions = [a, b].filter(i => i >= policy.expressions && !selected.has(i))
    if (additions.length + selected.size > policy.tailExpressions) continue
    for (const i of additions) selected.add(i)
    if (selected.size === policy.tailExpressions) break
  }
  return {
    chosen: [...head, ...[...selected].map(i => vocabulary[i])],
    promoted: selected.size,
    reductions,
  }
}
