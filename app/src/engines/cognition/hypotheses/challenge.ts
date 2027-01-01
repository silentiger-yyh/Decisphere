import type { State, Evidence, Claim } from '../../../core/model.ts'
import type { Analysis } from '../../../core/engine.ts'
import { claimCheck, claimDate, claimNature, reasonInactive, isGrounded } from '../../../core/engine.ts'
import type { Finding } from '../relations.ts'
import type { Anchor } from '../indicators.ts'
import { words, scan } from './language.ts'
import type { Axis } from './observations.ts'
import { orderChecks } from './order.ts'
import type { OrderCheck } from './order.ts'
import type { Partition, Unit } from './partition.ts'
import { cmp, policy } from './calibration.ts'
import { fingerprint } from './partition.ts'

type Entry = { doc: Evidence; claim: Claim; date: string; quote: string; start: number }
type Probe = { link: Finding; terms: string[]; exclude: Set<string>; claims: Entry[] }
type Outcome = '同日冲突' | '时点不同' | '同值旁证' | '否定线索' | '交叉提及' | '范围待核'
type Extra = { kind: Outcome; anchor: Anchor }
const order: Outcome[] = ['同日冲突', '否定线索', '时点不同', '范围待核', '同值旁证', '交叉提及']
const signature = (c: Claim) => JSON.stringify([c.target, c.key, c.unit])

// Unlike statistical dossiers this path searches other reports about the
// SAME subject. Exclude every cited source chain, not the whole subject.
export function challenges(s: State, a: Analysis, links: Finding[], part: Partition, axes: Axis[]) {
  const plans: Probe[] = []
  const all = new Map<string, Evidence>(),
    entries = new Map<string, Entry[]>()
  const index = new Map<string, Entry[]>()
  const empty = { rows: [] as Challenge[], excess: 0, searched: 0 }
  if (!links.length) return empty
  const orderCheck = orderChecks(axes, part, a)
  for (const d of s.docs) {
    if (
      reasonInactive(d, a.asOf) ||
      !d.date ||
      !d.text.trim() ||
      d.claims.some(c => c.inactiveAt || c.outdated || claimCheck(d, c) === '已否定') ||
      d.edges.some(e => e.check === '已否定')
    )
      continue
    const origin = a.group.get(d.id)
    if (!origin) continue
    all.set(d.id, d)
    const items: Entry[] = []
    for (const c of d.claims) {
      const quote = c.aiQuote || c.quote,
        start = d.text.indexOf(quote)
      if (
        !quote ||
        start < 0 ||
        d.text.indexOf(quote, start + 1) >= 0 ||
        c.personal ||
        c.condition ||
        reasonInactive(d, a.asOf, c) ||
        claimNature(d, c) !== '事实' ||
        (claimCheck(d, c) !== '已核实' && !isGrounded({ claim: c, doc: d, origin, skip: '' }))
      )
        continue
      const entry = { doc: d, claim: c, date: claimDate(d, c), quote, start }
      const key = signature(c)
      if (!index.has(key)) index.set(key, [])
      index.get(key)!.push(entry)
      items.push(entry)
    }
    entries.set(d.id, items)
  }
  for (const link of links.slice(0, policy.probes)) {
    const exclude = new Set<string>(),
      claims: Entry[] = []
    const terms: string[] = []
    for (const ref of link.anchors) {
      const doc = all.get(ref.doc)
      if (!doc || !ref.quote || !doc.text.includes(ref.quote)) continue
      exclude.add(a.group.get(doc.id)!)
      const candidates = [
        ...new Set([...words(link.title)].filter(t => ref.quote.includes(t)).concat([...words(ref.quote)])),
      ].sort(
        (l, r) =>
          Number(link.title.includes(r)) - Number(link.title.includes(l)) ||
          r.length - l.length ||
          cmp(l, r),
      )
      terms.push(...candidates.slice(0, 4))
      for (const entry of entries.get(doc.id) ?? []) {
        if (
          ref.quote.includes(entry.quote) ||
          (entry.quote.includes(ref.quote) && ref.quote.includes(String(entry.claim.value)))
        )
          claims.push(entry)
      }
    }
    if (exclude.size >= 2) plans.push({ link, exclude, claims, terms: [...new Set(terms)].slice(0, 12) })
  }
  const units: Unit[] = [...all.values()]
    .sort((l, r) => cmp(l.id, r.id))
    .map(d => ({ id: d.id, subject: '', docs: [d], test: false }))
  const hits = scan(
    { units },
    plans.flatMap(p => p.terms),
  )
  const rows: Challenge[] = []
  for (const p of plans) {
    const candidates = new Map<string, Extra>()
    const offer = (kind: Outcome, anchor: Anchor) => {
      const origin = a.group.get(anchor.doc)!
      if (p.exclude.has(origin)) return
      const old = candidates.get(origin)
      if (
        !old ||
        order.indexOf(kind) < order.indexOf(old.kind) ||
        (old.kind === kind && cmp(anchor.doc, old.anchor.doc) < 0)
      )
        candidates.set(origin, { kind, anchor: { ...anchor, sourceKey: origin, role: kind } })
    }
    for (const r of p.claims) {
      for (const t of index.get(signature(r.claim)) ?? []) {
        const kind =
          r.date !== t.date ? '时点不同' : r.claim.value !== t.claim.value ? '同日冲突' : '同值旁证'
        offer(kind, {
          doc: t.doc.id,
          quote: t.quote,
          date: t.date,
          start: t.start,
          end: t.start + t.quote.length,
          role: kind,
          subject: t.doc.title,
        })
      }
    }
    const byId = new Map<string, Set<string>>()
    for (const term of p.terms)
      for (const [doc, h] of hits.get(term) ?? []) {
        if (p.exclude.has(a.group.get(doc)!)) continue
        const bucket = byId.get(doc) ?? new Set<string>()
        if (![...bucket].some(t => t.includes(term) || term.includes(t))) bucket.add(term)
        byId.set(doc, bucket)
        if (h.stance === '否定线索') offer('否定线索', h)
        if (bucket.size >= 2) offer(h.stance === '范围待核' ? '范围待核' : '交叉提及', h)
      }
    const counts = order.map(kind => ({ kind, n: 0 }))
    const examples = new Map<Outcome, Anchor[]>()
    for (const { kind, anchor } of candidates.values()) {
      counts[order.indexOf(kind)].n++
      const bucket = examples.get(kind) ?? []
      if (bucket.length < policy.maxCitations) bucket.push(anchor)
      examples.set(kind, bucket)
    }
    rows.push({
      key: fingerprint(
        'challenge',
        p.link.title,
        p.link.anchors.map(r => [r.doc, r.quote]),
      ),
      link: p.link,
      comparison: orderCheck(p.link, p.exclude),
      terms: p.terms,
      excluded: p.exclude.size,
      total: candidates.size,
      counts,
      examples: order.flatMap(k => examples.get(k) ?? []),
    })
  }
  return { rows, excess: links.length - rows.length, searched: all.size }
}
export type Challenge = {
  comparison?: OrderCheck
  key: string
  link: Finding
  terms: string[]
  excluded: number
  total: number
  counts: { kind: Outcome; n: number }[]
  examples: Anchor[]
}
