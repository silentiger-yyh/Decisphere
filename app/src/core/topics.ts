import { qualifiedName } from './meaning.ts'
import { reasonInactive, claimCheck, claimNature, claimDate } from './engine.ts'
import { unique, makeMetric, isLevel, levels, days } from './model.ts'
import { definition, fieldFor, normUnit, fieldUnit } from './fields.ts'
import type { Evidence, Metric, State, Level, AiIdea } from './model.ts'
export const compact = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '').trim()
export const aiField = (raw: string, unit: string, ms: Metric[], context = '') => {
  const u = normUnit(unit.normalize('NFKC').trim())
  let label = qualifiedName(raw, u, context)
  if (/^卧室(?:个数|数量|间数|数)?$/.test(label) && /独立(?:的)?卧室/.test(context)) label = '独立卧室数量'
  const field = fieldFor(label, u, ms)
  return { key: field.key, unit: field.unit, label: field.label }
}
export type DerivedMetric = {
  metric: Metric
  docs: Evidence[]
  values: number[]
  proposals: { doc: string; idea: AiIdea }[]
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
export function aiIdeas(s: State, asOf: string) {
  const map = new Map<
    string,
    {
      name: string
      unit: string
      docs: Set<Evidence>
      items: AiIdea[]
      proposals: { doc: string; idea: AiIdea }[]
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
        proposals: [],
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
      const m = s.profile.metrics.find(t => t.key === c.key) ?? definition(c.key)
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
        if (!d.text.includes(topic.quote) || field.unit !== fieldUnit(field.key, topic.unit)) continue
        const group = ensure(field, d)
        group.items.push(topic)
        group.proposals.push({ doc: d.id, idea: topic })
      }
  }
  return Array.from(map)
    .flatMap(([key, g]) => {
      if (s.profile.ignored.includes(key)) return []
      const old = s.profile.metrics.find(m => m.key === key)
      const opts = unique(g.items.map(t => t.direction))
      const existing = old?.enabled && (old.weight > 0 || old.limit !== null)
      const direction: AiIdea['direction'] =
        existing && old
          ? old.ideal > old.worst
            ? '越高越好'
            : '越低越好'
          : opts.length === 1
            ? opts[0]
            : '先调查'
      const min = g.values.length ? g.values.reduce((a, b) => Math.min(a, b), Infinity) : 1
      const max = g.values.length ? g.values.reduce((a, b) => Math.max(a, b), -Infinity) : 5
      const upper = max === min ? min + Math.max(1, Math.abs(min) * 0.2) : max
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
          proposals: g.proposals,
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
