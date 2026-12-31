import { cite } from '../relations.ts'
import type { Finding } from '../relations.ts'
import type { Roster, StoredBatch, Unit } from './reading.ts'
import { unique, referenced } from '../../../core/model.ts'

export type CoverageIndex = ReturnType<typeof coverageIndex>
// Audit the corpus against delivered excerpts, not just the findings the
// model chose to describe. Uncited, undelivered and unlinked are different.
export function coverageIndex(list: Roster, history: StoredBatch[]) {
  const sent = new Map<string, number>(),
    reviewed = new Map<string, number>()
  const firstDate = new Map<string, string>(),
    crossDate = new Map<string, string>()
  const citedSegments = new Set<string>()
  const cited = new Set<string>()
  const terms = new Map<
    string,
    { unit: Unit; quote: string; concept: string; condition: string; batch: number }[]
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
    for (const link of b.result.links)
      for (const a of link.anchors) {
        cited.add(a.doc)
        for (const key of b.keys) {
          const unit = list.units.get(key)
          if (unit?.doc.id === a.doc && unit.text.includes(a.quote)) citedSegments.add(key)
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
      const quote = u.doc.text.includes(u.text)
        ? u.text
        : u.text.split(/\[(?:链接|邮箱|证件号|手机号)已隐藏\]/g).sort((a, b) => b.length - a.length)[0]
      const start =
        u.doc.text.slice(u.start, u.start + quote.length) === quote ? u.start : u.doc.text.indexOf(quote)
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
    clusters: clusters.sort((x, y) => y.priority - x.priority || y.anchors.length - x.anchors.length),
    remaining,
    processed,
    sent: sent.size,
    cross: reviewed.size,
    broad,
    source,
  }
}
