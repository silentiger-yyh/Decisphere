import { cite } from '../relations.ts'
import type { Finding } from '../relations.ts'
import type { JointBasis } from './perspectives.ts'
import type { Reason } from './recombine.ts'
import type { Roster, StoredBatch, Unit } from './reading.ts'
import { unique, referenced } from '../../../core/model.ts'

const routeNotes: Record<Reason, string> = {
  跨批路径: '原文中有一条跨越通读批次的关系路径。',
  互补条件: '一段提出的问题可能由另一段的条件或对象回答。',
  共同概念: '两侧的通读标注使用了相同概念。',
  近义概念: '两侧标注用词不同，语义相近。',
  语义近邻: '两段正文的语义接近。',
  交错抽查: '在不同批次中抽取未充分比较的片段，没有预设语义联系。',
  联合检索: '综合主题、引文、问题和条件，在各自的相似资料中寻找能相互补充的一对。',
}
const relativeNotes: Record<JointBasis, string> = {
  双向问题: '两段互为最接近的候选。两边的问题与对方原文或主题的匹配度都高于各自附近的其他资料。',
  相近提问: '两段提出了相近问题，至少一边能在对方资料中找到比周围其他资料更匹配的线索。须核查原文。',
}
type Peer = { basis?: JointBasis; batch: number; reason: Reason; other: Unit; cited: boolean; size: number }

function locate(u: Unit) {
  const quote = u.doc.text.includes(u.text)
    ? u.text
    : u.text.split(/\[(?:链接|邮箱|证件号|手机号)已隐藏\]/g).sort((a, b) => b.length - a.length)[0]
  const start =
    u.doc.text.slice(u.start, u.start + quote.length) === quote ? u.start : u.doc.text.indexOf(quote)
  return { quote, start }
}

export type CoverageIndex = ReturnType<typeof coverageIndex>
// Audit the corpus against delivered excerpts, not just the findings the
// model chose to describe. Uncited, undelivered and unlinked are different.
export function coverageIndex(list: Roster, history: StoredBatch[]) {
  const sent = new Map<string, number>(),
    reviewed = new Map<string, number>()
  const firstDate = new Map<string, string>(),
    crossDate = new Map<string, string>()
  const peers = new Map<string, Peer[]>()
  const legacy = new Set<string>()
  const paired = new Set<string>()
  const together = new Set<string>()
  const citedSegments = new Set<string>()
  const cited = new Set<string>()
  const terms = new Map<
    string,
    { unit: Unit; quote: string; concept: string; condition: string; probe: string; batch: number }[]
  >()
  const tags = new Map<
    string,
    { concept: string; condition: string; quote: string; probe: string; batch: number; id: string }[]
  >()
  let cursor = 0,
    cross = 0
  for (const b of history) {
    if (b.phase === '通读') cursor++
    else cross++
    for (const key of b.keys) {
      if (b.phase === '通读' && !sent.has(key)) {
        sent.set(key, cursor)
        firstDate.set(key, b.date)
      }
      if (b.phase === '交叉复核') {
        reviewed.set(key, cross)
        crossDate.set(key, b.date)
        if (!b.routes) legacy.add(key)
      }
    }
    for (const f of b.facets) {
      const unit = list.units.get(f.source)
      if (!unit || !unit.doc.text.includes(f.quote) || !unit.text.includes(f.quote)) continue
      const name = f.concept.normalize('NFKC').replace(/\s/g, '').toLowerCase()
      const bucket = terms.get(name) ?? []
      const fields = {
        id: unit.id,
        concept: f.concept,
        condition: f.condition,
        quote: f.quote,
        probe: f.probe ?? '',
        batch: cursor,
      }
      bucket.push({ unit, ...fields })
      terms.set(name, bucket)
      const values = tags.get(unit.id) ?? []
      values.push(fields)
      tags.set(unit.id, values)
    }
    const references = b.result.links.map(link => {
      const citedHere = new Set<string>()
      for (const a of link.anchors) {
        cited.add(a.doc)
        for (const key of b.keys) {
          const unit = list.units.get(key)
          if (unit?.doc.id === a.doc && unit.text.includes(a.quote)) {
            citedSegments.add(key)
            citedHere.add(key)
          }
        }
      }
      return citedHere
    })
    if (b.phase !== '交叉复核') continue
    const available = new Set(b.keys)
    for (const route of b.routes ?? []) {
      const { ids, why } = route
      if (ids.length < 2 || !ids.every(id => available.has(id) && list.units.has(id))) continue
      // Only a single accepted finding citing the entire route counts. Two
      // separate findings, or two unrelated co-passengers, cannot qualify.
      const joint = references.some(group => ids.every(id => group.has(id)))
      for (const id of ids) {
        if (why !== '交错抽查') {
          paired.add(id)
          if (joint) together.add(id)
        }
        const selected = peers.get(id) ?? []
        for (const other of ids)
          if (other !== id)
            selected.push({
              batch: cross,
              reason: why,
              basis: route.basis,
              other: list.units.get(other)!,
              cited: joint,
              size: ids.length,
            })
        peers.set(id, selected)
      }
    }
  }
  const remaining: string[] = [],
    processed: string[] = []
  for (const [id, parts] of list.byDoc) {
    if (parts.every(u => sent.has(u.id))) processed.push(id)
    else remaining.push(id)
  }
  const clusters: Finding[] = []
  let broad = 0
  for (const samples of terms.values()) {
    const uniqueSources = new Map(samples.map(r => [r.unit.chain, r]))
    if (uniqueSources.size < 2) continue
    if (uniqueSources.size > Math.max(24, Math.ceil(Math.sqrt(list.units.size)))) {
      broad++
      continue
    }
    const entries = [...uniqueSources.values()]
    const batches = unique(entries.map(e => e.batch))
    entries.sort((a, b) => a.batch - b.batch)
    const picked =
      entries.length <= 8
        ? entries
        : Array.from({ length: 8 }, (_, i) => entries[Math.floor((i * (entries.length - 1)) / 7)])
    clusters.push({
      type: '概念联系',
      title: entries[0].concept,
      priority: batches.length > 1 ? 70 : 60,
      body:
        uniqueSources.size +
        ' 条独立来源在 ' +
        batches.length +
        ' 批通读中提到了相同概念。' +
        (entries.length > 8 ? '下方从不同批次选出 8 处原文。' : '') +
        '概念由模型归纳，仍需确认对象和适用条件。',
      action: '找出其中的不同条件与反例。确认能否用相同单位实测，再考虑用作指标。',
      subjects: unique(entries.flatMap(e => referenced(e.unit.doc))),
      anchors: picked.map(e =>
        cite(e.unit.doc, '通读第 ' + e.batch + ' 批' + (e.condition ? ' · ' + e.condition : ''), e.quote),
      ),
    })
  }
  const totals = {
    segments: list.units.size,
    eligible: list.eligible,
    chains: list.chains,
    docs: processed.length,
    delivered: sent.size,
    reviewed: reviewed.size,
    paired: paired.size,
    together: together.size,
    annotated: tags.size,
    cited: cited.size,
    withheld: list.privateDocs,
    copies: list.repeated,
    short: list.short,
    first: cursor,
    cross,
  }
  function source(id: string, requested = 0) {
    const units = list.byDoc.get(id) ?? []
    const delivered = units.filter(u => sent.has(u.id)).length
    const reviewedCount = units.filter(u => reviewed.has(u.id)).length
    const limit = 6
    const offset = Math.max(0, Math.min(requested, Math.floor((units.length - 1) / limit) * limit))
    const details = units.slice(offset, offset + limit).map((u, i) => {
      const { quote, start } = locate(u)
      const related = peers.get(u.id) ?? []
      const facets = tags.get(u.id) ?? []
      return {
        index: offset + i + 1,
        start,
        quote,
        text: u.text,
        map: sent.get(u.id) ?? 0,
        cross: reviewed.get(u.id) ?? 0,
        firstDate: firstDate.get(u.id),
        crossDate: crossDate.get(u.id),
        cited: citedSegments.has(u.id),
        pairingNote: legacy.has(u.id)
          ? '部分旧批次没有记录配对原因，无法按今天的计划补推。'
          : !related.length && reviewed.has(u.id)
            ? '记录了同批复核，未记录与本段的主动配对。'
            : '',
        matches: related.slice(0, 12).map(({ other, batch, reason, cited, size, basis }) => ({
          batch,
          reason,
          doc: other.doc.id,
          title: other.doc.title,
          explanation: basis ? relativeNotes[basis] : routeNotes[reason],
          ...locate(other),
          cited,
          group: size,
          status: cited ? '同一条研判引用了整组原文' : '本批没有同时引用整组的研判',
        })),
        more: Math.max(0, related.length - 12),
        facets,
      }
    })
    const skip = list.skipped.get(id)
    return {
      eligible: units.length,
      delivered,
      reviewed: reviewedCount,
      cited: cited.has(id),
      why: skip?.why ?? (units.length ? '' : '当前没有可送读正文，检查有效期、停用和已否定的观测。'),
      representative: skip?.representative,
      facets: details.flatMap(d => d.facets),
      details,
      offset,
      prev: offset > 0 ? Math.max(0, offset - limit) : -1,
      next: offset + limit < units.length ? offset + limit : -1,
    }
  }
  return {
    totals,
    prompts: () =>
      [...terms.values()].flatMap(group =>
        group.map(t => ({
          doc: t.unit.doc.id,
          quote: t.quote,
          concept: t.concept,
          phrases: [t.concept, t.condition, t.probe],
        })),
      ),
    clusters: clusters.sort((x, y) => y.priority - x.priority || y.anchors.length - x.anchors.length),
    remaining,
    processed,
    sent: sent.size,
    cross: reviewed.size,
    broad,
    source,
  }
}
