import type { Hit, Hint, Expression } from './language.ts'
import type { Partition } from './partition.ts'
import { cmp, policy } from './calibration.ts'

// A concept from a model is a proposal for grouping expressions. Learn a
// small, explicit query solely from grounded discovery quotations; rescan
// literal postings in the other half without using its annotations as votes.
export function aliases(part: Partition, byDoc: Map<string, Hint[]>, terms: Expression[]) {
  const concepts = new Map<string, Map<string, Set<string>>>()
  const index = new Map<string, Expression[]>()
  const training = new Set(part.units.filter(u => !u.test).map(u => u.id))
  for (const t of terms)
    for (const [id, h] of t.hits) {
      if (!training.has(id)) continue
      const words = index.get(h.doc) ?? []
      words.push(t)
      index.set(h.doc, words)
    }
  for (const u of part.units) {
    if (u.test) continue
    for (const d of u.docs) {
      const hints = [
        ...(byDoc.get(d.id) ?? []),
        ...(d.ai?.ideas ?? []).map(t => ({ quote: t.quote, concept: t.label })),
      ]
      for (const h of hints) {
        const concept = h.concept?.normalize('NFKC').trim()
        if (
          !concept ||
          !/^[\p{L}][\p{L}\d _-]{1,29}$/u.test(concept) ||
          !h.quote ||
          h.quote.trim().length < 5
        )
          continue
        const at = d.text.indexOf(h.quote)
        if (at < 0 || d.text.indexOf(h.quote, at + 1) >= 0) continue
        for (const t of index.get(d.id) ?? []) {
          const hit = t.hits.get(u.id)!
          if (hit.at < at || hit.at + t.word.length > at + h.quote.length || hit.stance !== '提及') continue
          if (!concepts.has(concept)) concepts.set(concept, new Map())
          const acc = concepts.get(concept)!
          if (!acc.has(t.word)) acc.set(t.word, new Set())
          acc.get(t.word)!.add(u.id)
        }
      }
    }
  }
  const names = new Map(terms.map(t => [t.word, t]))
  const plans: { concept: string; cues: string[]; count: number }[] = []
  for (const [concept, acc] of concepts) {
    const used = new Set<string>()
    const cues: string[] = []
    const union = new Set<string>()
    for (const ids of acc.values()) for (const id of ids) union.add(id)
    for (const [word, units] of [...acc].sort((a, b) => b[1].size - a[1].size || cmp(a[0], b[0]))) {
      // A cue must be specific to this concept, add independent objects,
      // and not amount to another spelling of an already selected substring.
      // A shared preamble cannot itself distinguish alternate expressions.
      if (units.size === union.size) continue
      if (units.size < 2 || units.size < names.get(word)!.count * 0.6) continue
      if (cues.some(w => w.includes(word) || word.includes(w))) continue
      if ([...units].filter(k => !used.has(k)).length < 2) continue
      for (const id of units) used.add(id)
      cues.push(word)
      if (cues.length === policy.cues) break
    }
    if (cues.length >= 2 && used.size >= policy.perBand && used.size <= training.size * 0.8)
      plans.push({ concept, cues, count: used.size })
  }
  const seen = new Set<string>()
  const out: Expression[] = []
  const rank = { 提及: 0, 范围待核: 1, 否定线索: 2 }
  for (const p of plans.sort((x, y) => y.count - x.count || cmp(x.concept, y.concept))) {
    const key = JSON.stringify([...p.cues].sort(cmp))
    if (seen.has(key)) continue
    seen.add(key)
    if (out.length >= policy.concepts) continue
    const hits = new Map<string, Hit>()
    for (const word of p.cues)
      for (const [id, hit] of names.get(word)!.hits) {
        const old = hits.get(id)
        if (!old || rank[hit.stance] > rank[old.stance]) hits.set(id, hit)
      }
    const count = [...hits.keys()].filter(id => training.has(id)).length
    if (count > training.size * 0.8) continue
    out.push({ word: '概念·' + p.concept, cues: p.cues, count, hits, ai: p.count })
  }
  return { terms: out, groups: concepts.size, excess: Math.max(0, seen.size - policy.concepts) }
}
export const explanation = (t: Expression) =>
  t.cues
    ? '「' +
      t.word +
      '」指原文命中「' +
      t.cues.join('」「') +
      '」中至少一种。归类基于发现组模型引文，留出只查原词，可能有歧义。'
    : ''
export const overlaps = (a: Expression, b: Expression) =>
  (a.cues ?? [a.word]).some(x => (b.cues ?? [b.word]).some(y => x.includes(y) || y.includes(x)))
