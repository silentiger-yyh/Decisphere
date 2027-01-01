import { alignConcepts } from './affinity.ts'
import type { Atlas } from './atlas.ts'
import { pack, groupFor, canGroup, limits } from './reading.ts'
import type { Roster, StoredBatch, Unit } from './reading.ts'
import { norm } from './complements.ts'
import { codes, mismatched, inconsistentScope } from './conditions.ts'
import type { JointBasis } from './perspectives.ts'
import type { CrossSearch } from './complements.ts'
export function concepts(records: StoredBatch[]) {
  const index = new Map<string, Set<string>>()
  const facets = records.filter(b => b.phase === '通读').flatMap(b => b.facets)
  const terms = new Map<string, Set<string>>()
  for (const f of facets)
    for (const word of [f.concept, f.condition, f.probe ?? '']) {
      const key = norm(word)
      if (key.length < 2) continue
      const ids = terms.get(key) ?? new Set<string>()
      ids.add(f.source)
      terms.set(key, ids)
    }
  const bound = Math.max(24, Math.ceil(Math.sqrt(facets.length)))
  // Only add quoted phrasing as an extra retrieval surface for a specific
  // concept. Generic annotations must not duplicate the raw-neighbor scan.
  for (const f of facets) {
    const fields = [f.concept, f.condition, f.probe ?? ''].filter(
      v => norm(v).length > 1 && (terms.get(norm(v))?.size ?? 0) <= bound,
    )
    if (!fields.length) continue
    for (const word of [...fields, f.quote]) {
      const key = norm(word)
      if (key.length < 2) continue
      const ids = index.get(key) ?? new Set<string>()
      ids.add(f.source)
      index.set(key, ids)
    }
  }
  return index
}
export type ReviewRoute = { ids: string[]; why: Reason; basis?: JointBasis }
export type Reason =
  | '跨批路径'
  | '互补条件'
  | '共同概念'
  | '近义概念'
  | '语义近邻'
  | '交错抽查'
  | '联合检索'
// The second pass pairs evidence across the first pass boundaries, including
// unrelated-looking leftovers. Model-generated summaries are only routing hints.
// Only the original authorized excerpts go back to the provider.
export function recombine(
  list: Roster,
  atlas: Atlas | undefined,
  history: StoredBatch[],
  index: Map<string, Set<string>>,
  semantic?: CrossSearch,
) {
  const membership = new Map<string, Set<number>>()
  const primaries = history.filter(b => b.phase === '通读')
  for (const [i, b] of primaries.entries())
    for (const key of b.keys) {
      const ids = membership.get(key) ?? new Set<number>()
      ids.add(i)
      membership.set(key, ids)
    }
  const previous = new Set(history.filter(b => b.phase === '交叉复核').flatMap(b => b.keys))
  const routes: ReviewRoute[] = []
  const n = new Map<string, number>()
  const pairs = new Set<string>(),
    groups: Unit[][] = []
  const reasons: Record<Reason, number> = {
    跨批路径: 0,
    互补条件: 0,
    联合检索: 0,
    共同概念: 0,
    近义概念: 0,
    语义近邻: 0,
    交错抽查: 0,
  }
  const count = (id: string) => n.get(id) ?? 0
  const pair = (a: string, b: string) => (a < b ? a + '|' + b : b + '|' + a)
  const covered = (a: string, b: string) => {
    const x = membership.get(a),
      y = membership.get(b)
    if (!x || !y) return true
    for (const k of x) if (y.has(k)) return true
    return pairs.has(pair(a, b))
  }
  const scopes = new Map<string, Set<string>>()
  function scopeOf(u: Unit) {
    if (!scopes.has(u.id)) scopes.set(u.id, codes(u.text))
    return scopes.get(u.id)!
  }
  const link = (ids: string[], why: Reason, cap = 2, basis?: JointBasis) => {
    if (ids.some(id => !membership.has(id)) || ids.every(id => previous.has(id))) return false
    const items = ids.map(id => list.units.get(id))
    if (items.some(u => !u || count(u.id) >= cap) || !canGroup(items as Unit[])) return false
    if (!ids.some((a, i) => ids.slice(i + 1).some(b => !covered(a, b)))) return false
    if (ids.length === 2 && why !== '交错抽查') {
      const [x, y] = items as Unit[]
      if (mismatched(scopeOf(x), scopeOf(y)) || inconsistentScope([x.text, y.text])) return false
    }
    for (const [i, a] of ids.entries()) {
      n.set(a, count(a) + 1)
      for (const b of ids.slice(i + 1)) pairs.add(pair(a, b))
    }
    routes.push({ ids, why, ...(basis ? { basis } : {}) })
    groups.push(items as Unit[])
    reasons[why]++
    return true
  }
  if (primaries.length > 1) {
    if (atlas)
      for (const t of [...atlas.graph.routes, ...atlas.graph.direct]) {
        const items = groupFor(list, t)
        if (items.length >= t.ids.length)
          link(
            items.map(t => t.id),
            '跨批路径',
          )
      }
    // Interleave batches before pairing repeated terms. A frequent but genuinely
    // useful concept should have several partners, without a quadratic clique.
    const ordered = new Map<string, string[]>()
    for (const [key, values] of index) {
      const ids = [...values].filter(v => membership.has(v))
      if (ids.length <= Math.max(24, Math.ceil(Math.sqrt(list.units.size)))) ordered.set(key, ids)
    }
    const connect = (a: string[], b: string[], reason: Reason) => {
      for (let i = 0; i < a.length; i++) {
        const id = a[i]
        if (count(id) >= 2) continue
        const start = a === b ? Math.max(1, Math.floor(b.length / 2)) : 0
        for (let k = 0; k < Math.min(b.length, 48); k++) {
          const j = (i + start + k) % b.length
          if (link([id, b[j]], reason)) break
        }
      }
    }

    for (const ids of [...ordered.values()].sort((a, b) => a.length - b.length))
      if (ids.length >= 2) connect(ids, ids, '共同概念')
    if (semantic)
      for (const pair of alignConcepts(semantic)) {
        connect(ordered.get(pair.a) ?? [], ordered.get(pair.b) ?? [], '近义概念')
      }
    // Do not replace existing matches. Use directed probes for otherwise
    // missed items. Allow a single additional companion for a connected source
    // when it brings in an unpaired document.
    if (semantic?.complements?.length) {
      const rare = fieldSpecificity(primaries)
      const quality = (ids: string[]) => (ids.length === 1 ? (rare.get(ids[0]) ?? 0) : 0)
      const options = semantic.complements
        .map(v => ({ ...v, score: v.weight + 0.24 * Math.min(quality(v.probes), quality(v.concepts)) }))
        .sort((a, b) => b.score - a.score)
      for (const v of options)
        for (const id of v.probes) {
          if (count(id) >= 3) continue
          for (const other of v.concepts) {
            if (count(id) > 0 && count(other) > 0) continue
            if (link([id, other], '互补条件', 3)) break
          }
        }
    }
    if (semantic?.joint) {
      // At most one additional pair per 25 read passages, and one new
      // companion per participant. Never spend a slot on incompatible scope.
      const budget = Math.ceil(membership.size / 25)
      const joined = new Set<string>()
      for (const { a, b, basis } of semantic.joint.proposals) {
        if (reasons.联合检索 >= budget) break
        if (joined.has(a) || joined.has(b) || covered(a, b)) continue
        if (link([a, b], '联合检索', 3, basis)) {
          joined.add(a)
          joined.add(b)
        }
      }
    }
    if (atlas)
      for (const [source, near] of atlas.nearest) {
        const x = list.bySegment.get(source)
        if (!x || count(x.id) > 0) continue
        for (const v of near) {
          if (!v.mutual || v.score < 0.62) continue
          const y = list.bySegment.get(v.b)
          if (y && link([x.id, y.id], '语义近邻', 1)) break
        }
      }
    // Give every still-isolated unit a shot at another context. At most one
    // such match each, and never with its original batch mates.
    const left = [...membership.keys()].filter(id => count(id) === 0 && !previous.has(id))
    for (let i = 0; i < left.length; i++) {
      const a = left[i]
      if (count(a)) continue
      for (let k = 0; k < Math.min(90, left.length); k++) {
        const b = left[(i + Math.floor(left.length / 2) + k) % left.length]
        if (!count(b) && link([a, b], '交错抽查', 1)) break
      }
    }
  }
  // A last odd passage may need a second encounter with a previously
  // paired partner. Do not claim coverage if no independent partner exists.
  if (primaries.length > 1) {
    const members = [...membership.keys()].sort((a, b) => count(a) - count(b))
    // Bound temporary storage even if every primary page contains one lone
    // segment of a very long document and the same comparison partner.
    const available = [...members].reverse()
    let cursor = 0
    for (const id of members) {
      if (count(id) > 0 || previous.has(id)) continue
      for (let tries = 0; tries < available.length; tries++) {
        const partner = available[cursor++ % available.length]
        if (count(partner) >= 2 || list.units.get(id)?.chain === list.units.get(partner)?.chain) continue
        if (link([id, partner], '交错抽查')) break
      }
    }
  }
  const clusters = reviewOrder(combineGroups(groups), routes, primaries)
  return { batches: pack('交叉复核', clusters, list), reasons, paired: n.size, routes }
}

// If A–B and B–C are scheduled for the same review, present A, B, C together
// rather than paying twice to send B. Keep each component small and leave two
// groups separate if a merge would put two copies of one origin in a request.
export function combineGroups(groups: Unit[][]) {
  const components = new Set<Map<string, Unit>>()
  const byUnit = new Map<string, Map<string, Unit>>()
  for (const items of groups) {
    const parents = new Set(items.flatMap(u => byUnit.get(u.id) ?? []))
    const next = new Map<string, Unit>()
    for (const component of parents) for (const [k, u] of component) next.set(k, u)
    for (const u of items) next.set(u.id, u)
    if (
      next.size > Math.min(10, limits.perCall) ||
      [...next.values()].reduce((n, u) => n + u.text.length, 0) > limits.chars ||
      new Set([...next.values()].map(u => u.chain)).size !== next.size
    ) {
      components.add(new Map(items.map(u => [u.id, u])))
      continue
    }
    for (const component of parents) components.delete(component)
    components.add(next)
    for (const id of next.keys()) byUnit.set(id, next)
  }
  return [...components].map(c => [...c.values()])
}

// Do not let the order of construction become the price of discovery.
// Round-robin independent evidence types. Within each queue prioritize more
// specific cues over frequently filled forms. Pair nomination, coverage and
// rejection rules are unchanged. These numbers never enter household scores.
function fieldSpecificity(primary: StoredBatch[]) {
  const frequencies = new Map<string, number>()
  const fields = new Map<string, string[]>()
  for (const record of primary)
    for (const f of record.facets) {
      const words = [f.probe ?? '', f.concept, f.condition].map(norm).filter(t => t.length > 1)
      const terms = fields.get(f.source) ?? []
      for (const term of words) {
        if (terms.includes(term)) continue
        terms.push(term)
        frequencies.set(term, (frequencies.get(term) ?? 0) + 1)
      }
      fields.set(f.source, terms)
    }
  const rarity = new Map(
    [...fields].map(([key, terms]) => [
      key,
      terms.reduce((s, t) => s + 1 / (frequencies.get(t) ?? 1), 0) / Math.max(1, terms.length),
    ]),
  )
  return rarity
}
export function reviewOrder(groups: Unit[][], routes: ReviewRoute[], primary: StoredBatch[]) {
  const rarity = fieldSpecificity(primary)
  const nominated = new Map<string, { why: Reason; order: number; length: number }>()
  const sequence: Reason[] = [
    '跨批路径',
    '联合检索',
    '近义概念',
    '互补条件',
    '共同概念',
    '语义近邻',
    '交错抽查',
  ]
  for (const [i, route] of routes.entries()) {
    for (const id of route.ids) {
      const prior = nominated.get(id)
      if (!prior || sequence.indexOf(route.why) < sequence.indexOf(prior.why))
        nominated.set(id, { why: route.why, order: i, length: route.ids.length })
    }
  }
  const queues = new Map(
    sequence.map(why => [why, [] as { items: Unit[]; order: number; weight: number }[]]),
  )
  for (const items of groups) {
    const reasons = items
      .map(u => nominated.get(u.id)!)
      .sort((x, y) => sequence.indexOf(x.why) - sequence.indexOf(y.why) || x.order - y.order)
    const first = reasons[0]
    const specificity = items.reduce((n, u) => n + (rarity.get(u.id) ?? 0), 0) / items.length
    const weight = (first.length >= 3 ? 2 : 0) + specificity
    queues.get(first.why)!.push({ items, weight, order: first.order })
  }
  const mixed: Unit[][] = []
  for (const q of queues.values()) q.sort((x, y) => y.weight - x.weight || x.order - y.order)
  for (let i = 0; mixed.length < groups.length; i++) {
    for (const q of queues.values()) if (i < q.length) mixed.push(q[i].items)
  }
  return mixed
}
