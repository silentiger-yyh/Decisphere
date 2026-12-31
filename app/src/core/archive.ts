import { day, days, referenced, unique, ancestors } from './model.ts'
import type { Evidence, Claim, State, Metric } from './model.ts'
import { claimCheck, claimDate, reasonInactive, groupSources } from './engine.ts'

export type Edition = {
  id: string
  rev: number
  at: number
  title: string
  action: string
  preview: string
  source: string
  date: string
  off: boolean
  removed: boolean
  check: Evidence['check']
}
export type TimeBasis = '收集日' | '发生日'
export type Filters = {
  q: string
  filter: string
  tag: string
  nat: string
  channel: string
  target: string
  manual: string
  source: string
  metric: string
  basis: TimeBasis
  month: string
  from: string
  to: string
  subset: Set<string> | null
}
export type SearchConditions = Omit<Filters, 'subset'>
export type SavedSearch = { id: string; name: string; conditions: SearchConditions }
export const savedTabs = [
  '全部资料',
  '待核实',
  '已核实',
  '已否定',
  '观测待核',
  '未关联',
  '同源',
  '过期',
  '复核提醒',
  '日期待补',
] as const
export const emptyFilters: Filters = {
  q: '',
  filter: '全部资料',
  tag: '',
  nat: '',
  channel: '',
  target: '',
  manual: '',
  source: '',
  metric: '',
  basis: '收集日',
  month: '',
  from: '',
  to: '',
  subset: null,
}
export function collectionDate(d: Evidence) {
  const date = new Date(d.addedAt)
  return isNaN(date.getTime()) ? '' : day(0, date)
}
export function validity(d: Evidence, on: boolean, at = Date.now(), note = ''): Evidence {
  return {
    ...d,
    inactiveAt: on ? undefined : d.inactiveAt || at,
    inactiveNote: on ? undefined : note.trim().slice(0, 500) || d.inactiveNote,
  }
}
const shift = (date: string, offset: number) => {
  const value = new Date(Date.parse(date) + offset * 86400000)
  return Number.isNaN(value.getTime()) || value.getUTCFullYear() > 9999
    ? ''
    : value.toISOString().slice(0, 10)
}
const minimum = (values: string[]) => values.filter(Boolean).sort()[0] || ''
export function reviewDate(d: Evidence, c: Claim, m?: Metric) {
  const stamp = claimDate(d, c),
    end = c.until ?? d.until
  return minimum([end, stamp && m?.maxAge ? shift(stamp, m.maxAge) : ''])
}
export function freshness(d: Evidence, metrics: Map<string, Metric>, asOf: string) {
  const dates: string[] = [],
    verified: string[] = []
  let expired = 0,
    undated = 0,
    count = 0
  const off = !!d.inactiveAt || d.check === '已否定'
  for (const c of d.claims) {
    if (c.inactiveAt || claimCheck(d, c) === '已否定' || c.condition) continue
    const date = claimDate(d, c)
    if (date && date <= asOf && claimCheck(d, c) === '已核实') verified.push(date)
    if (date > asOf) continue
    count++
    if (!date) undated++
    const until = reviewDate(d, c, metrics.get(c.key))
    if (until && until < asOf) expired++
    else if (until) dates.push(until)
  }
  if (!d.claims.length && d.check === '已核实' && d.date && d.date <= asOf) verified.push(d.date)
  if (!count && d.until && d.until >= asOf) dates.push(d.until)
  const next = minimum(dates)
  const soon = !off && !!next && days(next, asOf) <= 7
  const late = !off && (!!expired || (!!d.until && d.until < asOf))
  const missing = !off && (!!undated || (!count && !d.date))
  const label = off
    ? reasonInactive(d, asOf)
    : late
      ? expired && expired < count
        ? '部分过期'
        : '已过期'
      : soon
        ? '7 天内到期'
        : missing
          ? '发生日待补'
          : reasonInactive(d, asOf)
  return {
    label,
    late,
    soon,
    missing,
    next,
    last: verified.sort().at(-1) || '',
    due: late || soon,
    expired,
  }
}
export const norm = (s: string) => s.normalize('NFKC').toLowerCase()
export const terms = (q: string) => unique(norm(q).trim().split(/\s+/).filter(Boolean))
export function archiveIndex(s: State, asOf: string) {
  const entities = new Map(s.entities.map(e => [e.id, e]))
  const metrics = new Map(s.profile.metrics.map(m => [m.key, m]))
  const chains = groupSources(s.docs, true)
  const records = s.docs.map(d => {
    const ids = referenced(d)
    const lineage = new Map(
      ids.map(k => {
        const e = entities.get(k)
        return [k, e ? ancestors(e, entities).map(t => t.id) : [k]] as const
      }),
    )
    const targets = unique([...lineage.values()].flat())
    const created = collectionDate(d)
    const occurred = unique([d.date, ...d.claims.map(c => claimDate(d, c))].filter(Boolean))
      .sort()
      .reverse()
    const fields: [string, string][] = [
      ['标题', d.title],
      ['正文', d.text],
      ['来源', [d.source, d.url, d.origin, d.channel, d.nature, ...d.files.map(f => f.name)].join(' ')],
      ['备注', [d.memo, d.inactiveNote].join(' ')],
      ['标签', d.tags.join(' ')],
      [
        '对象',
        targets
          .flatMap(k => {
            const e = entities.get(k)
            return e ? [e.name, ...e.aliases] : []
          })
          .join(' '),
      ],
      ['观测', d.claims.map(c => [c.label, c.value + c.unit, c.quote, c.aiQuote].join(' ')).join(' ')],
      ['关系', d.edges.map(e => [e.verb, e.quote, e.note].join(' ')).join(' ')],
      [
        'AI 摘要',
        [d.ai?.summary, ...(d.ai?.ideas ?? []).map(t => [t.label, t.reason, t.question].join(' '))].join(
          ' ',
        ),
      ],
      ['日期', [created, ...occurred, d.until].join(' ')],
    ]
    const sections = fields
      .filter(([, v]) => v.trim())
      .map(([label, value]) => ({ label, value, text: norm(value) }))
    const status = freshness(d, metrics, asOf)
    const chain = chains.members.get(chains.group.get(d.id)!)?.length || 1
    return { d, targets, ids, lineage, created, occurred, sections, status, chain }
  })
  return { records, chains }
}
export type ArchiveRow = ReturnType<typeof archiveIndex>['records'][number]
export function archiveResults(records: ArchiveRow[], f: Filters) {
  const query = terms(f.q)
  const months = new Map<string, number>()
  const results: { row: ArchiveRow; date: string }[] = []
  for (const row of records) {
    const { d, ids, chain, targets, sections, created, occurred, status } = row
    if (
      (f.subset && !f.subset.has(d.id)) ||
      (f.tag && !d.tags.includes(f.tag)) ||
      (f.nat && f.nat !== d.nature) ||
      (f.channel && f.channel !== d.channel) ||
      (f.target && !targets.includes(f.target)) ||
      (f.source && d.source !== f.source) ||
      (f.manual && (f.manual === '无效') !== !!d.inactiveAt)
    )
      continue
    // An article can quote an old price alongside a recent measurement.
    // When a metric is selected, date filters apply to its own observations.
    const matches = f.metric
      ? d.claims.filter(
          c => c.key === f.metric && (!f.target || row.lineage.get(c.target)?.includes(f.target)),
        )
      : null
    if (matches && !matches.length) continue
    const ok =
      f.filter === '全部资料' ||
      f.filter === d.check ||
      (f.filter === '观测待核' && d.claims.some(c => !c.inactiveAt && claimCheck(d, c) === '待核实')) ||
      (f.filter === '未关联' && !ids.length) ||
      (f.filter === '同源' && chain > 1) ||
      (f.filter === '过期' && status.late) ||
      (f.filter === '复核提醒' && status.due) ||
      (f.filter === '日期待补' && status.missing)
    if (!ok || !query.every(term => sections.some(section => section.text.includes(term)))) continue
    const stamps =
      f.basis === '收集日'
        ? [created]
        : matches
          ? unique(matches.map(c => claimDate(d, c)))
              .sort()
              .reverse()
          : occurred.length
            ? occurred
            : ['']
    const dates = stamps.filter(x => (!f.from || x >= f.from) && (!f.to || (!!x && x <= f.to)))
    if (!dates.length) continue
    const buckets = unique(dates.map(t => t.slice(0, 7) || '待补'))
    for (const k of buckets) months.set(k, (months.get(k) ?? 0) + 1)
    if (f.month && !buckets.includes(f.month)) continue
    const date = f.month ? dates.find(t => (t.slice(0, 7) || '待补') === f.month)! : dates[0]
    results.push({ row, date })
  }
  results.sort((a, b) => b.date.localeCompare(a.date) || b.row.d.addedAt - a.row.d.addedAt)
  const buckets = [...months.entries()].sort(([a], [b]) =>
    a === '待补' ? 1 : b === '待补' ? -1 : b.localeCompare(a),
  )
  return { results, buckets, query }
}
export function recordChanges(docs: Evidence[], target: string, key: string, unit: string) {
  const entries = docs
    .flatMap(doc =>
      doc.claims
        .filter(c => c.target === target && c.key === key && c.unit === unit && !c.condition)
        .map(c => ({
          doc,
          c,
          date: claimDate(doc, c),
          verified:
            !doc.inactiveAt &&
            !c.inactiveAt &&
            claimCheck(doc, c) === '已核实' &&
            (c.nature ?? doc.nature) === '事实',
        })),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.doc.addedAt - a.doc.addedAt)
  const snapshots = new Map<string, Set<number>>()
  for (const { verified, c, date } of entries) {
    if (!date || !verified) continue
    if (!snapshots.has(date)) snapshots.set(date, new Set())
    snapshots.get(date)!.add(c.value)
  }
  const dates = [...snapshots.keys()]
  const previous = new Map(dates.map((date, i) => [date, dates[i + 1]]))
  return entries.map(entry => {
    const { verified, c, date } = entry
    const prior = previous.get(date)
    const base = prior ? snapshots.get(prior) : undefined
    const conflict = (snapshots.get(date)?.size || 0) > 1
    const diff = verified && !conflict && base?.size === 1 ? c.value - [...base][0] : null
    return { ...entry, diff, prior, conflict }
  })
}
export function excerpt(row: ArchiveRow, query: string[]) {
  const start = row.d.text || row.d.url || row.d.files.map(f => f.name).join('、') || '结构化观测'
  const hits = row.sections
    .map(t => ({ ...t, terms: query.filter(q => t.text.includes(q)) }))
    .filter(t => t.terms.length)
  const hit = hits.find(t => t.label === '正文') || hits.find(t => t.label !== '标题')
  const raw = hit?.value || start
  const position = hit ? hit.text.indexOf(hit.terms.at(-1)!) : 0
  const at = Math.max(0, Math.min(raw.length - 125, position - 44))
  return {
    label: hit && hit.label !== '正文' ? hit.label : '',
    text: (at ? '…' : '') + raw.slice(at, at + 144) + (raw.length > at + 144 ? '…' : ''),
  }
}
// Only warn on the board when an active score or gate could lose its support.
// Earlier snapshots remain searchable in the archive, without generating an
// extra home-page alarm for every superseded quote.
export function attention(a: import('./engine.ts').Analysis) {
  const impacts = a.visible.flatMap(row =>
    row.cells.flatMap(cell => {
      const expired = cell.flag === '过期'
      if (!expired && cell.flag !== '确定') return []
      const firm = cell.used.filter(ref => claimCheck(ref.doc, ref.claim) === '已核实' && !ref.autoScope)
      const ends = firm.map(ref => reviewDate(ref.doc, ref.claim, cell.metric))
      const end = ends.sort().at(-1) || ''
      if (!expired && (!end || ends.includes('') || days(end, a.asOf) > 7)) return []
      const gate = cell.metric.limit !== null
      const lead = a.leaders.some(t => t.entity.id === row.entity.id)
      const urgent = Number(lead) * 8 + Number(gate) * 4 + Number(expired) * 2 + cell.weight
      const next = expired ? a.asOf : shift(end, 1)
      return [{ row, cell, end, expired, gate, lead, next, urgent }]
    }),
  )
  return impacts.sort((x, y) => y.urgent - x.urgent || x.next.localeCompare(y.next))
}
