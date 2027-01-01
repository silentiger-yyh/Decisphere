import { createHash } from 'node:crypto'
import { segments } from '../../memory/index.ts'
import type { State, Evidence } from '../../../core/model.ts'
import type { Corpus } from './corpus.ts'
import type { Atlas } from './atlas.ts'
import type { ReviewRoute } from './recombine.ts'
import type { Trail } from './trails.ts'
import type { Synthesis, Facet, PlannedExcerpts } from '../synthesis.ts'
import type { Finding } from '../relations.ts'

export type Unit = { id: string; doc: Evidence; text: string; chain: string; start: number; hash: string }
export type Batch = { phase: PlannedExcerpts['phase']; items: Unit[] }
export type StoredBatch = {
  id: string
  phase: Batch['phase']
  keys: string[]
  facets: Facet[]
  // Optional on historical pages. Store excerpt IDs and the original routing
  // decision only. A later retrieval plan cannot reconstruct this provenance.
  routes?: ReviewRoute[]
  result: Synthesis
  usage: number
  date: string
}
export const digest = (...values: unknown[]) =>
  createHash('sha256').update(JSON.stringify(values)).digest('hex')
export function basis(s: State, mode: string) {
  return digest('cross-read.4', mode, s.profile.city, s.profile.goals.slice(0, 500))
}
export type Roster = ReturnType<typeof roster>
export function roster(corpus: Corpus, mask: (text: string) => string) {
  const units = new Map<string, Unit>()
  const byDoc = new Map<string, Unit[]>()
  const bySegment = new Map<number, Unit>()
  const blocked = new Set<string>()
  for (const e of corpus.all) if (e.doc.localOnly) blocked.add(e.hash)
  const short = new Set<string>(),
    privateDocs = new Set<string>()
  const seen = new Map<string, Unit>()
  const skipped = new Map<string, { why: string; representative?: string }>()
  let repeated = 0
  const segmentsByDoc = new Map<string, typeof corpus.all>()
  for (const e of corpus.all) {
    const list = segmentsByDoc.get(e.doc.id) ?? []
    list.push(e)
    segmentsByDoc.set(e.doc.id, list)
  }
  for (const parts of segmentsByDoc.values()) {
    const { doc, chain } = parts[0]
    if (doc.localOnly || parts.some(t => blocked.has(t.hash))) {
      privateDocs.add(doc.id)
      skipped.set(doc.id, {
        why: doc.localOnly
          ? '这份资料已设为仅本地，未安排模型送读。'
          : '与仅本地资料有相同段落，整份暂不外发。',
      })
      continue
    }
    // Redact before splitting. A contact number straddling a boundary must
    // never survive in either overlapping window.
    const redacted = mask(doc.text)
    const safe = redacted === doc.text ? parts : segments(redacted)
    const revision = digest(
      doc.id,
      chain,
      doc.text,
      doc.date,
      doc.until,
      doc.check,
      doc.nature,
      doc.claims,
      doc.targets,
      doc.edges,
    )
    const available: Unit[] = []
    let duplicate: Unit | undefined
    for (const part of safe) {
      if (
        part.text.trim().length < 5 ||
        part.text.replace(/\[(?:链接|邮箱|证件号|手机号)已隐藏\]/g, '').trim().length < 5
      ) {
        short.add(doc.id)
        continue
      }
      if (seen.has(part.hash)) {
        repeated++
        duplicate ??= seen.get(part.hash)
        continue
      }
      const id = digest(revision, part.start, part.hash)
      const item = { id, doc, chain, text: part.text, start: part.start, hash: part.hash }
      seen.set(part.hash, item)
      available.push(item)
      units.set(id, item)
    }
    if (!available.length) {
      skipped.set(
        doc.id,
        duplicate
          ? { why: '当前资料不单独送读，重复段落按一份正文处理。', representative: duplicate.doc.id }
          : { why: '脱敏后没有长度达到 5 个字符的段落。' },
      )
      continue
    }
    byDoc.set(doc.id, available)
    const contents = new Map(available.map(u => [u.hash, u]))
    let nearest = 0
    for (const p of parts) {
      while (
        nearest + 1 < available.length &&
        Math.abs(available[nearest + 1].start - p.start) < Math.abs(available[nearest].start - p.start)
      )
        nearest++
      const u = contents.get(p.hash) ?? (redacted !== doc.text ? available[nearest] : undefined)
      if (u) bySegment.set(p.id, u)
    }
  }
  return {
    units,
    byDoc,
    bySegment,
    skipped,
    eligible: byDoc.size,
    privateDocs: privateDocs.size,
    repeated,
    short: short.size,
    chains: new Set([...units.values()].map(u => u.chain)).size,
  }
}
export function usable(history: StoredBatch[], list: Roster) {
  const valid = history.filter(
    b =>
      b.keys.length >= 2 &&
      b.keys.every(key => list.units.has(key)) &&
      new Set(b.keys.map(id => list.units.get(id)!.chain)).size === b.keys.length,
  )
  const read = new Set(valid.filter(b => b.phase === '通读').flatMap(b => b.keys))
  return valid.filter(b => b.phase === '通读' || b.keys.every(k => read.has(k)))
}
export const limits = { perCall: 42, chars: 9800 }
export const canGroup = (items: Unit[]) =>
  items.length <= limits.perCall &&
  items.reduce((n, u) => n + u.text.length, 0) <= limits.chars &&
  new Set(items.map(u => u.chain)).size === items.length
type Package = { items: Unit[]; chains: Set<string>; chars: number }
// Groups (rare paths or pairs) stay together. Every unit gets a turn, including
// isolated ones. A single long document may need a repeated comparison partner.
export function pack(phase: Batch['phase'], groups: Unit[][], list: Roster) {
  if (list.chains < 2) return []
  const pages: Package[] = []
  const openAfter = new Map<string, number>()
  let first = 0
  for (const group of groups) {
    if (!group.length) continue
    const chars = group.reduce((n, t) => n + t.text.length, 0)
    if (!canGroup(group)) throw Error('证据组合超出单批限制')
    let pos = Math.max(first, ...group.map(u => openAfter.get(u.chain) ?? 0))
    while (pos < pages.length) {
      const p = pages[pos]
      if (
        chars + p.chars <= limits.chars &&
        group.length + p.items.length <= limits.perCall &&
        !group.some(u => p.chains.has(u.chain))
      )
        break
      pos++
    }
    const p = pages[pos] ?? (pages[pos] = { items: [], chars: 0, chains: new Set<string>() })
    p.chars += chars
    p.items.push(...group)
    for (const u of group) {
      p.chains.add(u.chain)
      let next = openAfter.get(u.chain) ?? 0
      while (next < pages.length && pages[next].chains.has(u.chain)) next++
      openAfter.set(u.chain, next)
    }
    while (
      first < pages.length &&
      (pages[first].chars >= limits.chars - 4 || pages[first].items.length === limits.perCall)
    )
      first++
  }
  const firstUnit = list.units.values().next().value!
  const secondUnit = [...list.units.values()].find(u => u.chain !== firstUnit.chain)!
  return pages.map(({ items }) => {
    if (items.length === 1) {
      const first = items[0].chain === firstUnit.chain ? secondUnit : firstUnit
      const partner = canGroup([items[0], first])
        ? first
        : [...list.units.values()].find(u => canGroup([items[0], u]))
      if (!partner) throw Error('单批限制不足以放入两个独立来源的摘录')
      items.push(partner)
    }
    return { phase, items }
  })
}
const priority = (r: Roster, f: Finding) => {
  const found: Unit[] = []
  for (const ref of f.anchors) {
    const options = r.byDoc.get(ref.doc)
    const unit = options?.find(u => u.text.includes(ref.quote)) ?? options?.[0]
    if (unit && !found.some(t => t.chain === unit.chain)) found.push(unit)
  }
  return found
}
export const groupFor = (list: Roster, t: Trail) => {
  if (t.ids.some(id => !list.bySegment.has(id))) return []
  return [...t.ids, ...(t.exceptions ?? [])].flatMap(id => list.bySegment.get(id) ?? [])
}
export function planFirst(
  list: Roster,
  atlas: Atlas | undefined,
  links: Finding[],
  seen: Iterable<string>,
) {
  const previous = new Set(seen)
  const taken = new Set(previous)
  const groups: Unit[][] = []
  const select = (group: Unit[], keepOne = false) => {
    const fresh = group.filter(u => !taken.has(u.id))
    if (!fresh.length) return
    // A new notice deserves its earlier context on the very first call.
    // Reuse a few already-read companions, without charging their coverage twice.
    const available = group.filter(u => !taken.has(u.id) || previous.has(u.id))
    if (!keepOne && available.length < 2) return
    if (!canGroup(available)) return
    for (const u of available) taken.add(u.id)
    groups.push(available)
  }
  if (atlas) for (const t of atlas.graph.routes) select(groupFor(list, t))
  for (const f of links.filter(f => f.priority >= 80)) select(priority(list, f).slice(0, 6))
  const priorityGroups = groups.splice(0)
  if (atlas) for (const t of atlas.graph.direct) select(groupFor(list, t))
  const directGroups = groups.splice(0)
  // An unselected passage never relies on being a high-ranked topic or a
  // search hit. Mix document order using the digest, reproducible after restarts.
  const remaining = [...list.units.values()]
    .filter(u => !taken.has(u.id))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
  // Give low-density, unconnected passages a place in early calls. Alternate
  // them with anchored paths, direct links, topic representatives and an
  // order-independent sample so a stack of similar notes cannot take every slot.
  const density = new Map<string, number>()
  if (atlas)
    for (const [id, u] of list.bySegment) {
      const entry = atlas.corpus.all[id]
      const canonical = atlas.corpus.unique.get(entry.hash)!
      const near = atlas.nearest.get(canonical.id)
      if (near) {
        const row = near.slice(0, 4)
        density.set(u.id, row.length ? row.reduce((n, s) => n + s.score, 0) / row.length : 0)
      }
    }
  const outside = remaining.filter(u => !atlas?.topics.included.has(u.doc.id) && density.has(u.id))
  outside.sort((a, b) => density.get(a.id)! - density.get(b.id)!)
  const representatives: Unit[] = []
  if (atlas)
    for (const group of atlas.topics.groups) {
      const pick = group.ids.find(id => {
        const u = list.bySegment.get(id)
        return u && !taken.has(u.id)
      })
      if (pick !== undefined) representatives.push(list.bySegment.get(pick)!)
    }
  const samples = remaining.slice()
  const take = (source: Unit[]) => {
    while (source.length) {
      const u = source.pop()!
      if (!taken.has(u.id)) {
        select([u], true)
        return
      }
    }
  }
  samples.reverse()
  representatives.reverse()
  outside.reverse()
  for (let i = 0; i < priorityGroups.length || i < directGroups.length || samples.length; i++) {
    if (priorityGroups[i]) groups.push(priorityGroups[i])
    if (directGroups[i]) groups.push(directGroups[i])
    take(outside)
    take(representatives)
    take(samples)
  }
  return pack('通读', groups, list)
}
export function summarize(history: StoredBatch[], list: Roster) {
  const annotated = new Set<string>(),
    read = new Set<string>(),
    cited = new Set<string>()
  const results: Synthesis = { links: [], ideas: [], rejected: 0 }
  const keys = new Set<string>(),
    metrics = new Set<string>()
  let usage = 0
  for (const record of history) {
    usage += record.usage
    if (record.phase === '通读') for (const key of record.keys) read.add(key)
    for (const f of record.facets) annotated.add(f.source)
    results.rejected += record.result.rejected
    if (record.result.reviews?.length) (results.reviews ??= []).push(...record.result.reviews)
    for (const l of record.result.links) {
      l.anchors.forEach(a => cited.add(a.doc))
      const key = digest(l.title, [...new Set(l.anchors.map(a => a.doc))].sort())
      if (keys.has(key)) continue
      keys.add(key)
      results.links.push(l)
    }
    for (const idea of record.result.ideas) {
      if (metrics.has(idea.metric.key)) continue
      metrics.add(idea.metric.key)
      results.ideas.push(idea)
    }
  }
  const docs = [...list.byDoc].filter(([, units]) => units.every(u => read.has(u.id))).map(([doc]) => doc)
  return { read, results, usage, docs: docs.length, annotated: annotated.size, cited: cited.size }
}
