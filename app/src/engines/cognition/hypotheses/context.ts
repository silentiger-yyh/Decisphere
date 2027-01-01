import type { LanguagePlan } from './cooccurrence.ts'
import type { Expression, Hit } from './language.ts'
import type { Unit } from './partition.ts'
import { prioritizeGroups } from './representation.ts'
import { cmp, policy } from './calibration.ts'

const edge = /[\s，。！？：；,.;:!?、｜|]/
function phrase(h: Hit, term: Expression) {
  const pos = h.at - h.start
  return (
    h.quote
      .slice(Math.max(0, pos - 12), pos)
      .split(edge)
      .at(-1)! +
    (h.literal ?? term.word) +
    h.quote
      .slice(pos + (h.literal ?? term.word).length, pos + (h.literal ?? term.word).length + 12)
      .split(edge)[0]
  )
}

// A rarer expression can be a modifier of either member of a much more
// frequent pair. Its apparent association across records may be due to the
// occurrence of those terms in its own clause. Count it as context of the
// first pair, not as an additional independent discovery. No holdout scores
// or validation snippets can affect this choice.
function contextOf(t: Expression, margin: number, anchor: LanguagePlan, training: Set<string>) {
  if (
    t === anchor.a ||
    t === anchor.b ||
    margin + policy.perBand > Math.min(anchor.train.left, anchor.train.right)
  )
    return false
  const cues = [anchor.a, anchor.b].flatMap(v => v.cues ?? [v.word])
  if (cues.some(c => c === t.word)) return false
  let dependent = 0,
    independent = 0
  for (const [id, h] of t.hits) {
    if (!training.has(id)) continue
    const scope = phrase(h, t)
    if (cues.some(c => scope.includes(c))) dependent++
    else if (++independent >= policy.perBand || independent > margin * 0.1) return false
  }
  return dependent >= margin * 0.9
}

export function distinctPairs(proposals: LanguagePlan[], strata: Map<string, Unit[]>) {
  const selected: LanguagePlan[] = []
  const used = new Map<string, Set<Expression>>()
  const cache = new Map<LanguagePlan, Map<Expression, boolean>>()
  const train = new Map([...strata].map(([k, units]) => [k, new Set(units.map(u => u.id))]))
  let nested = 0
  const ordered = proposals.sort((a, b) => b.priority - a.priority || cmp(a.key, b.key))
  const limited = new Set(ordered.slice(0, policy.words))
  const order = prioritizeGroups(ordered, policy.words)
  const breakdown = new Map<
    string,
    { name: string; units: number; candidates: number; selected: number; deferred: number }
  >()
  for (const p of ordered) {
    if (!breakdown.has(p.stratum))
      breakdown.set(p.stratum, {
        name: p.stratum,
        units: p.train.total,
        candidates: 0,
        selected: 0,
        deferred: 0,
      })
    breakdown.get(p.stratum)!.candidates++
  }
  for (const p of order) {
    if (selected.length >= policy.words) break
    const protectedTerms = used.get(p.stratum) ?? new Set<Expression>()
    const subordinate = (t: Expression, n: number) => {
      if (protectedTerms.has(t)) return false
      for (const ref of selected) {
        if (ref.stratum !== p.stratum) continue
        const seen = cache.get(ref)!
        if (!seen.has(t)) seen.set(t, contextOf(t, n, ref, train.get(p.stratum)!))
        if (seen.get(t)) return true
      }
      return false
    }
    if (subordinate(p.a, p.train.left) || subordinate(p.b, p.train.right)) {
      nested++
      breakdown.get(p.stratum)!.deferred++
      continue
    }
    selected.push(p)
    breakdown.get(p.stratum)!.selected++
    cache.set(p, new Map())
    protectedTerms.add(p.a).add(p.b)
    used.set(p.stratum, protectedTerms)
  }
  selected.sort((a, b) => b.priority - a.priority || cmp(a.key, b.key))
  return {
    plans: selected,
    nested,
    dropped: proposals.length - selected.length - nested,
    outsideHead: selected.filter(p => !limited.has(p)).length,
    groups: [...breakdown.values()],
  }
}

// No strong pair is needed for this control. A reporting expression may
// introduce several *unrelated* concepts. Require both variation to its
// right and the lack of standalone uses in discovery, never in the holdout.
export function reportingPrefixes(terms: Expression[], training: Set<string>) {
  const index = new Map<string, Expression>()
  const max = 16
  for (const t of terms) if (t.word.length <= max) index.set(t.word, t)
  return terms.filter(t => {
    if (t.cues || t.word.length > max) return false
    let withCore = 0,
      free = 0
    const tails = new Map<string, number>()
    for (const [id, h] of t.hits) {
      if (!training.has(id)) continue
      const at = h.at - h.start
      const right = h.quote.slice(at + t.word.length - 1, at + t.word.length + 12).split(edge)[0]
      let found: Expression | undefined
      for (let i = 0; i < right.length - 1; i++)
        for (let j = i + 2; j <= right.length; j++) {
          const next = index.get(right.slice(i, j))
          if (!next || next === t || next.count < t.count + policy.perBand || !next.hits.has(id)) continue
          if (!found || found.count < next.count) found = next
        }
      if (found) {
        withCore++
        tails.set(found.word, (tails.get(found.word) ?? 0) + 1)
      } else if (++free >= policy.perBand || free > t.count * 0.1) return false
    }
    return withCore >= t.count * 0.9 && [...tails.values()].filter(n => n >= 2).length >= 2
  })
}
