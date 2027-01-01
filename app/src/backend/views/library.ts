import { z } from 'zod'
import { sources, types, checks, unique, fmt, kinds } from '../../core/model.ts'
import { measurementMethod, claimDate, claimCheck, reasonInactive, claimNature } from '../../core/engine.ts'
import {
  savedTabs,
  emptyFilters,
  archiveResults,
  terms,
  freshness,
  reviewDate,
} from '../../core/archive.ts'
import { savedSearches, editions } from '../persistence/editions.ts'
import type { Projects, Snapshot } from '../application/project.ts'
import { getDocument } from '../application/edit.ts'
import { key, small, dateInput } from '../application/intake.ts'
import { LocalError } from '../persistence/storage.ts'

const conditions = z.object({
  q: small.max(220),
  tag: small,
  source: small,
  metric: small,
  filter: z.enum(savedTabs),
  nat: z.enum(types).or(z.literal('')),
  channel: z.enum(sources).or(z.literal('')),
  target: small,
  manual: z.enum(['有效', '无效', '']),
  basis: z.enum(['收集日', '发生日']),
  from: dateInput,
  to: dateInput,
  month: small.max(12),
})
const browse = z.object({
  filters: conditions.partial().default({}),
  offset: z.number().int().nonnegative().default(0),
  semantic: z.boolean().default(true),
})
export function libraryMetadata(p: Snapshot) {
  const all = new Map(p.s.entities.map(x => [x.id, x]))
  const entities = [...all.values()].map(e => ({ id: e.id, name: e.name, kind: e.kind }))
  const metrics = new Map(
    [...p.s.profile.metrics, ...p.decision.candidates.map(c => c.metric)].map(m => [m.key, m.label]),
  )
  return {
    entities,
    fields: Array.from(metrics, ([id, name]) => ({ id, name })),
    tags: unique(p.s.docs.flatMap(d => d.tags))
      .sort()
      .slice(0, 500),
    tabs: savedTabs,
    sources,
    natures: types,
    checks,
    kinds,
    places: unique(p.s.docs.map(d => d.source)).slice(0, 300),
  }
}
export async function library(projects: Projects, sid: string, raw: unknown) {
  const p = projects.get(sid),
    { filters, offset, semantic } = browse.parse(raw)
  const f = conditions.parse({ ...emptyFilters, ...filters })
  if (f.from && f.to && f.from > f.to) throw new LocalError('请检查筛选日期。')
  const search = archiveResults(p.archive.records, { ...f, subset: null })
  const candidate =
    semantic && f.q ? archiveResults(p.archive.records, { ...f, q: '', subset: null }) : search
  const ranked =
    semantic && f.q
      ? await projects.memory.search(sid, f.q, 75, new Set(candidate.results.map(v => v.row.d.id)))
      : []
  const exact = new Set(search.results.map(v => v.row.d.id)),
    chains = new Set<string>()
  const hits = ranked.filter(hit => {
    const chain = p.archive.chains.group.get(hit.doc) || hit.doc
    const novel = !chains.has(chain)
    chains.add(chain)
    return exact.has(hit.doc) || (novel && hit.similarity !== null)
  })
  const hitMap = new Map(hits.map(x => [x.doc, x]))
  const byId = new Map(candidate.results.map(v => [v.row.d.id, v]))
  const merged = hits.length
    ? [
        ...search.results,
        ...hits.flatMap(hit => (!exact.has(hit.doc) && byId.has(hit.doc) ? [byId.get(hit.doc)!] : [])),
      ]
    : search.results
  const items = merged.slice(offset, offset + 30).map(({ row, date }) => {
    const d = row.d,
      hit = hitMap.get(d.id)
    const text = hit?.text || d.text
    const start = hit?.start || 0
    const index =
      terms(f.q)
        .map(term => text.toLowerCase().indexOf(term))
        .find(i => i >= 0) ?? 0
    const at = Math.max(0, index - 40)
    const preview =
      (at || start ? '…' : '') +
      text.slice(at, at + 152).replace(/\s+/g, ' ') +
      (start + at + 152 < d.text.length ? '…' : '')
    return {
      id: d.id,
      title: d.title,
      date,
      source: d.source,
      check: d.check,
      active: !d.inactiveAt,
      status: row.status.label || d.check,
      due: row.status.due,
      tags: d.tags.slice(0, 5),
      nature: d.nature,
      targets: row.ids
        .map(id => p.decision.result.entities.get(id)?.name)
        .filter(Boolean)
        .slice(0, 3)
        .join('、'),
      preview,
      reasons: hit?.reasons.join(' · ') || (f.q ? '原文 / 属性匹配' : ''),
      offset: start + at,
      chain: row.chain,
      claims: d.claims.length,
    }
  })
  const saved = savedSearches(projects.store, sid)
  return {
    ...libraryMetadata(p),
    rows: items,
    saved,
    offset,
    filters: f,
    total: merged.length,
    prev: offset ? Math.max(0, offset - 30) : -1,
    next: offset + items.length < merged.length ? offset + items.length : -1,
    count:
      '共 ' +
      merged.length +
      ' 份' +
      (items.length ? '   ·   ' + (offset + 1) + '–' + (offset + items.length) : '') +
      (hits.some(h => !exact.has(h.doc)) ? '   ·   含语义相近资料' : ''),
    months: search.buckets.slice(0, 40).map(([month, n]) => ({ name: month + ' (' + n + ')', id: month })),
    web: p.s.feeds.map(t => ({
      id: t.id,
      name: t.name,
      enabled: t.auto,
      url: t.url,
      status: t.error || (t.last ? new Date(t.last).toLocaleString('zh-CN') + ' 已核对' : '尚未核对'),
    })),
  }
}
export function sourceView(projects: Projects, sid: string, args: unknown) {
  const { id, rev } = z.object({ id: key, rev: z.number().int().positive().optional() }).parse(args)
  const p = rev ? projects.historical(sid, rev) : projects.get(sid)
  const d = getDocument(p, id)
  const metrics = new Map(p.s.profile.metrics.map(m => [m.key, m]))
  const a = p.decision.result
  const seen = p.archive.chains,
    chain = seen.members.get(seen.group.get(id)!) || []
  const timeline = editions(projects.store, sid, { id }).results
  const feed = p.s.feeds.find(t => t.url === d.url)
  const effects = a.rows.flatMap(r =>
    r.cells
      .filter(c => c.used.some(x => x.doc.id === d.id))
      .map(
        c => r.entity.name + ' · ' + c.metric.label + ' · ' + (c.val === null ? c.flag : fmt(c.lo) + ' 分'),
      ),
  )
  const observations = d.claims.map((c, index) => ({
    index,
    condition: c.condition,
    conditionName: a.entities.get(c.condition)?.name || '',
    target: c.target,
    name: a.entities.get(c.target)?.name || c.target,
    key: c.key,
    label: c.label,
    value: c.value,
    unit: c.unit,
    quote: c.aiQuote || c.quote,
    tree: c.tree,
    status: reasonInactive(d, p.date, c) || claimCheck(d, c),
    check: claimCheck(d, c),
    active: !c.inactiveAt,
    nature: claimNature(d, c),
    date: claimDate(d, c),
    observedOn: c.observedOn || '',
    until: c.until || '',
    review: reviewDate(d, c, metrics.get(c.key)) || '',
    how: measurementMethod(c),
  }))
  return {
    ...libraryMetadata(p),
    discoveries: rev ? 0 : (projects.discovery?.peek(sid)?.pathsByDoc.get(d.id)?.length ?? 0),
    id: d.id,
    title: d.title,
    text: d.text,
    source: d.source,
    origin: d.origin,
    independent: d.independent || '',
    tags: d.tags.join('、'),
    nature: d.nature,
    channel: d.channel,
    check: d.check,
    date: d.date,
    until: d.until,
    active: !d.inactiveAt,
    localOnly: !!d.localOnly,
    note: d.inactiveNote || '',
    memo: d.memo,
    url: d.url,
    files: d.files,
    observations,
    timeline,
    feed: feed?.id || '',
    watch: !!feed?.auto,
    validity: freshness(d, metrics, p.date).label || '有效',
    target: d.targets.length === 1 ? d.targets[0] : '',
    targetNames: d.targets.map(id => a.entities.get(id)?.name).join('、'),
    summary: d.ai?.summary || '',
    effects: rev ? [] : effects.slice(0, 14),
    chain: chain.length,
    lineage: {
      label: seen.suspected.has(seen.group.get(id)!)
        ? '含疑似转载'
        : chain.length > 1
          ? '同一来源链'
          : d.independent
            ? '本人确认独立核实'
            : d.channel === '实地考察'
              ? '现场记录'
              : '来源独立性未知',
      note:
        (seen.reasons.get(id) ?? []).join('、') ||
        d.independent ||
        '未发现直接的同源证据，仍可能共用上游。',
      links: chain
        .filter(k => k !== id)
        .slice(0, 4)
        .map(k => ({ id: k, title: p.lookup.get(k)?.title, role: (seen.reasons.get(k) ?? []).join('、') })),
      warning:
        chain.length > 1
          ? '按整条来源链保守计数。保留各条原文和相反读数，资料库也包含已停用的历史版本。'
          : '',
    },
    plans: a.nodes.filter(e => e.kind === '规划').map(e => ({ id: e.id, name: e.name })),
    keys: p.s.profile.metrics.map(m => ({ id: m.key, name: m.label + ' (' + m.unit + ')' })),
    edited: !!rev,
  }
}
export function entityView(p: Snapshot, raw: unknown) {
  const { id } = z.object({ id: small.default('') }).parse(raw)
  const e = p.s.entities.find(v => v.id === id)
  if (id && !e) throw new LocalError('当前对象不存在。')
  return {
    id,
    name: e?.name || '',
    kind: e?.kind || '小区',
    parent: e?.parent || '',
    status: e?.status || '比较中',
    note: e?.note || '',
    pauseReason: e?.pause?.why || '',
    lat: e?.point?.lat ?? '',
    lon: e?.point?.lon ?? '',
    aliases: e?.aliases.join('、') || '',
    kinds,
    generated: e?.generated || false,
    parents: p.s.entities.filter(t => t.id !== id).map(n => ({ id: n.id, name: n.name })),
    statuses: ['比较中', '重点关注', '暂放', '背景'],
  }
}
