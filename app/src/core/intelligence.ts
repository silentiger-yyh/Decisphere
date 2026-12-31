import { qualifiedName } from './meaning.ts'
import {
  analyze,
  reasonInactive,
  claimDate,
  claimCheck,
  claimNature,
  groupSources,
  evidenceSlice,
} from './engine.ts'
import { unique, makeMetric, isLevel, levels, referenced, days } from './model.ts'
import { fieldFor, normUnit } from './extract.ts'
import type { Evidence, Metric, State, Level, AiIdea, Entity } from './model.ts'

export type JobState = '排队' | '理解中' | '待授权' | '已暂停' | '失败' | '完成' | '已取消'
export type JobInfo = {
  doc: string
  state: JobState
  completed: number
  total: number
  updated: number
  message: string
  started: number
}
export type AiStatus = import('./connections.ts').ProviderStatus
export type QueueState = {
  provider: AiStatus
  enabled: boolean
  mode: string
  active: boolean
  jobs: JobInfo[]
  rev: number
  latest: number
  remaining: number
  requests: number
  tokens: number
  space: string
}
export type AiAction = 'enable' | 'disable' | 'run' | 'retry' | 'pause' | 'cancel' | 'release' | 'once'
export const batchCount = 20
export const batchChars = 40000
export const compact = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '').trim()
export const aiField = (raw: string, unit: string, ms: Metric[], context = '') => {
  const u = normUnit(unit.normalize('NFKC').trim())
  let label = qualifiedName(raw, u, context)
  if (/^(?:独立)?卧室(?:个数|数量|间数|数)?$|^居室数$/.test(label)) label = '卧室数量'
  const field = fieldFor(label, u, ms)
  return { key: field.key, unit: field.unit, label: field.label }
}
export function dropAuto(d: Evidence, sourceChanged = false): Evidence {
  if (!d.ai) return d
  const { ai, ...rest } = d
  const claims = d.claims.flatMap(c => {
    if (!c.ai) return [c]
    if (c.check === '已否定') return [c]
    if (c.inactiveAt) {
      if (sourceChanged && c.aiQuote && !d.text.includes(c.aiQuote))
        return [{ ...c, ai: undefined, aiQuote: undefined, outdated: true, check: '待核实' as const }]
      return [c]
    }
    if (c.check === '已核实') {
      if (!sourceChanged || (c.aiQuote && d.text.includes(c.aiQuote))) return [c]
      return [{ ...c, ai: undefined, aiQuote: undefined, outdated: true, check: '待核实' as const }]
    }
    if (c.ai === '新增') return []
    return [
      {
        ...c,
        ai: undefined,
        aiQuote: undefined,
        outdated: (sourceChanged && !!c.quote && !d.text.includes(c.quote)) || undefined,
      },
    ]
  })
  const edges = d.edges.flatMap(e => {
    if (!e.ai || e.check === '已否定') return [e]
    if (e.check !== '已核实') return []
    if (sourceChanged && e.quote && !d.text.includes(e.quote))
      return [{ ...e, ai: undefined, quote: undefined, check: '待核实' as const }]
    return [e]
  })
  return {
    ...rest,
    claims,
    edges,
    targets: d.targets.filter(t => !ai.targets.includes(t)),
    tags: d.tags.filter(t => !ai.tags.includes(t)),
  }
}
const more = /日照|通风|采光|面积|照明|净高|开放时长|安静|舒适|绿化|覆盖率|满意度|卧室|便利度|可用时长/
const less =
  /成本|费用|用时|通勤|等待|等候|时长|延时|耗时|噪声|噪音|步行|拥堵|排队|积水|延迟|风险|车程|房龄|时间|候梯/
export type DerivedMetric = {
  metric: Metric
  docs: Evidence[]
  values: number[]
  direction: AiIdea['direction']
  reason: string
  question: string
  quote: string
  first: Evidence
  adopted: boolean
  usable: boolean
}
export function enabledIdeas(d: Evidence, metrics: Metric[]) {
  if (!d.ai || d.inactiveAt || d.check === '已否定') return []
  if (!d.claims.some(c => !!c.inactiveAt || c.check === '已否定')) return d.ai.ideas
  const excluded = new Set(d.claims.filter(c => !!c.inactiveAt || c.check === '已否定').map(c => c.key))
  for (const c of d.claims) if (!c.inactiveAt && c.check !== '已否定') excluded.delete(c.key)
  return d.ai.ideas.filter(t => !excluded.has(aiField(t.label, t.unit, metrics).key))
}
// Remove the inactive suggestions before hiding the corresponding claims.
// Otherwise the projection could turn them back into standalone AI topics.
export function graphEvidence(s: State, strict = false, stamp = '') {
  return evidenceSlice(
    s.docs.map(d => {
      if (!d.ai) return d
      const ideas = enabledIdeas(d, s.profile.metrics)
      return ideas === d.ai.ideas ? d : { ...d, ai: { ...d.ai, ideas } }
    }),
    strict,
    stamp,
  )
}
export function aiIdeas(s: State, asOf: string) {
  const map = new Map<
    string,
    {
      name: string
      unit: string
      docs: Set<Evidence>
      items: AiIdea[]
      values: number[]
      kinds: Set<Level>
      subjects: Set<string>
    }
  >()
  const byId = new Map(s.entities.map(e => [e.id, e]))
  const ensure = (field: Pick<Metric, 'label' | 'unit' | 'key'>, doc: Evidence) => {
    if (!map.has(field.key))
      map.set(field.key, {
        name: field.label,
        unit: field.unit,
        docs: new Set(),
        items: [],
        values: [],
        kinds: new Set(),
        subjects: new Set(),
      })
    const g = map.get(field.key)!
    g.docs.add(doc)
    return g
  }
  for (const d of s.docs) {
    if (!d.ai || d.inactiveAt || d.check === '已否定') continue
    for (const c of d.claims) {
      if (
        !c.ai ||
        c.condition ||
        !c.aiQuote ||
        !d.text.includes(c.aiQuote) ||
        reasonInactive(d, asOf, c) ||
        claimNature(d, c) !== '事实' ||
        !['待核实', '已核实'].includes(claimCheck(d, c))
      )
        continue
      const g = ensure(c, d)
      const obj = byId.get(c.target)
      const m = s.profile.metrics.find(t => t.key === c.key)
      const date = claimDate(d, c)
      if (
        !obj ||
        !isLevel(obj.kind) ||
        !date ||
        (m?.maxAge && days(asOf, date) > m.maxAge) ||
        (m && (!m.levels.includes(obj.kind) || m.unit !== c.unit))
      )
        continue
      g.kinds.add(obj.kind)
      g.subjects.add(obj.id)
      g.values.push(c.value)
    }
    if (!reasonInactive(d, asOf))
      for (const topic of enabledIdeas(d, s.profile.metrics)) {
        const field = aiField(topic.label, topic.unit, s.profile.metrics)
        if (!d.text.includes(topic.quote) || field.unit !== topic.unit) continue
        ensure(field, d).items.push(topic)
      }
  }
  return Array.from(map)
    .flatMap(([key, g]) => {
      if (s.profile.ignored.includes(key)) return []
      const old = s.profile.metrics.find(m => m.key === key)
      const opts = unique(g.items.map(t => t.direction).filter(x => x !== '先调查'))
      const guess = more.test(g.name) ? '越高越好' : less.test(g.name) ? '越低越好' : '先调查'
      const direction: AiIdea['direction'] = old
        ? old.ideal > old.worst
          ? '越高越好'
          : '越低越好'
        : opts.length > 1
          ? '先调查'
          : (opts[0] ?? guess)
      const min = g.values.length ? g.values.reduce((a, b) => Math.min(a, b), Infinity) : 1
      const max = g.values.length ? g.values.reduce((a, b) => Math.max(a, b), -Infinity) : 5
      const upper = max === min ? min + Math.max(1, Math.abs(min) * 0.2) : max
      const existing = old?.enabled && (old.weight > 0 || old.limit !== null)
      const metric: Metric = old
        ? { ...old, enabled: true, weight: old.weight || 10 }
        : makeMetric(
            key,
            g.name,
            g.unit,
            direction === '越低越好' ? min : upper,
            direction === '越低越好' ? upper : min,
            10,
            {
              levels: g.kinds.size ? [...g.kinds] : [...levels],
              desc: g.items[0]?.question || '请核对单位、观测方法和测量时段。',
            },
          )
      const docs = Array.from(g.docs)
      const first = docs.find(d => d.ai!.ideas.some(i => i.quote === g.items[0]?.quote)) || docs[0]
      const quote =
        g.items[0]?.quote ||
        first.claims.find(c => c.key === key && !reasonInactive(first, asOf, c))?.aiQuote ||
        ''
      const usable =
        !!g.values.length &&
        direction !== '先调查' &&
        !!(old || (max > min && g.subjects.size > 1)) &&
        !['quote', 'sold'].includes(key)
      const reason = g.items[0]?.reason || '原文有可定位的观测，先看家庭是否在意这项差异。'
      const question = g.items[0]?.question || '确认是否和其他对象在相同时间、范围及单位下测量。'
      return [
        {
          metric,
          docs,
          values: g.values,
          direction,
          adopted: !!existing,
          usable,
          reason,
          question,
          quote,
          first,
        },
      ]
    })
    .sort(
      (x, y) =>
        Number(x.adopted) - Number(y.adopted) ||
        Number(y.usable) - Number(x.usable) ||
        y.docs.length - x.docs.length,
    )
}
export function estimate(s: State, asOf: string, level: Level = s.profile.level, discover = false) {
  const ideas = aiIdeas(s, asOf)
  const metrics = s.profile.metrics
    .filter(m => m.enabled && m.levels.includes(level) && ((!discover && m.weight > 0) || m.limit !== null))
    .map(m => (discover ? { ...m, weight: 0 } : m))
  const cold = !metrics.some(m => m.weight > 0)
  const trial = metrics.slice()
  const extra: Metric[] = []
  if (cold)
    for (const item of ideas) {
      const m = item.metric
      if (!item.usable || !m.levels.includes(level) || extra.length >= 10) continue
      const index = trial.findIndex(f => f.key === m.key)
      const withWeight = { ...m, weight: 1 }
      if (index >= 0) trial[index] = withWeight
      else trial.push(withWeight)
      extra.push(withWeight)
    }
  const result = analyze(s, { estimate: true, discovery: discover, asOf, level, metrics: trial })
  return { result, ideas, extra, cold }
}

// A join across independent documents, kept separate from causal and scoring claims.
export function bridges(s: State, asOf: string) {
  const { group } = groupSources(s.docs)
  const entities = new Map(s.entities.map(e => [e.id, e]))
  const map = new Map<
    string,
    { entity: Entity; others: Set<string>; docs: Evidence[]; origins: Set<string>; verbs: Set<string> }
  >()
  for (const d of s.docs) {
    if (reasonInactive(d, asOf)) continue
    const targets = referenced(d)
    for (const id of targets) {
      const entity = entities.get(id)
      if (!entity) continue
      if (!map.has(id))
        map.set(id, { entity, others: new Set(), docs: [], origins: new Set(), verbs: new Set() })
      const entry = map.get(id)!
      entry.docs.push(d)
      entry.origins.add(group.get(d.id)!)
      for (const edge of d.edges) {
        if (edge.check === '已否定' || edge.condition) continue
        if (edge.from === id || edge.to === id) {
          entry.others.add(edge.from === id ? edge.to : edge.from)
          entry.verbs.add(edge.verb)
        }
      }
    }
  }
  return Array.from(map.values())
    .filter(t => t.docs.some(d => d.ai) && t.origins.size > 1)
    .sort(
      (a, b) => Number(b.others.size > 1) - Number(a.others.size > 1) || b.origins.size - a.origins.size,
    )
}
