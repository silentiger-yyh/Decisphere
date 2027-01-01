import type { Unit } from './partition.ts'
import { cmp, policy } from './calibration.ts'

const ownership = (u: Unit) =>
  !u.subject
    ? '未归属来源'
    : (u.chains ?? 1) === 1
      ? '单一来源对象'
      : u.chains! <= 4
        ? '二至四条来源的对象'
        : '多来源对象'
export const groupOf = (u: Unit) => ownership(u) + ' · ' + (u.form ?? '普通叙述')

// No access to a test group, outcome or label. Local order never changes.
// One busy reporting form cannot use every slot before an unrelated set
// of observations has had a chance to nominate even its strongest pair.
function roundRobin<T>(groups: T[][], limit: number) {
  const picked: T[] = []
  for (let round = 0; picked.length < limit; round++) {
    const before = picked.length
    for (const g of groups) {
      if (round < g.length) picked.push(g[round])
      if (picked.length === limit) break
    }
    if (picked.length === before) break
  }
  return picked
}
function buckets<T>(items: T[], key: (t: T) => string) {
  const map = new Map<string, T[]>()
  for (const t of items) {
    const label = key(t)
    if (!map.has(label)) map.set(label, [])
    map.get(label)!.push(t)
  }
  return map
}
export function discoverInTurns(training: Unit[]) {
  return roundRobin([...buckets(training, groupOf).values()], training.length)
}
export function prioritizeGroups<T extends { stratum: string }>(ordered: T[], limit: number) {
  if (ordered.length <= limit) return ordered
  const byGroup = buckets(ordered, p => p.stratum)
  if (byGroup.size < 2) return ordered
  const priority = new Set(roundRobin([...byGroup.values()], Math.floor(limit / 2)))
  return [...priority, ...ordered.filter(p => !priority.has(p))]
}

type Token = { word: string; count: number; ai: number }
// Preserve the global and long-tail budgets. Protect at most half of the
// frequency list, drawing from all sufficiently variable local vocabularies.
// Repeated words consume a single position. All measurements are made again
// from original text, never from these truncated per-unit counters.
export function balanceVocabulary<T extends Token>(vocabulary: T[], records: string[][], training: Unit[]) {
  const unchanged = { ordered: vocabulary, local: 0 }
  if (vocabulary.length <= policy.expressions) return unchanged
  const byGroup = buckets(
    training.map((_, i) => i),
    i => groupOf(training[i]),
  )
  if (byGroup.size < 2) return unchanged
  const index = new Map(vocabulary.map((t, i) => [t.word, i]))
  const local: number[][] = []
  for (const [_, indices] of [...byGroup].sort(([a], [b]) => cmp(a, b))) {
    if (indices.length < 2 * policy.perBand) continue
    const counts = new Map<number, number>()
    for (const i of indices)
      for (const word of records[i]) {
        const id = index.get(word)
        if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1)
      }
    const selected = [...counts]
      .filter(
        ([, n]) => n >= policy.perBand && n <= indices.length * 0.8 && indices.length - n >= policy.perBand,
      )
      .sort(([i, a], [j, b]) => Number(!!vocabulary[j].ai) - Number(!!vocabulary[i].ai) || b - a || i - j)
      .slice(0, policy.expressions)
      .map(([i]) => i)
    if (selected.length) local.push(selected)
  }
  if (local.length < 2) return unchanged
  const selected = new Set(roundRobin(local, Math.floor(policy.expressions / 2)))
  const extra = [...selected].filter(i => i >= policy.expressions)
  if (!extra.length) return unchanged
  for (let i = 0; selected.size < policy.expressions; i++) selected.add(i)
  const head = vocabulary.filter((_, i) => selected.has(i))
  return { ordered: [...head, ...vocabulary.filter((_, i) => !selected.has(i))], local: extra.length }
}
