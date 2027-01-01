import { groupSources, reasonInactive, evidenceSlice } from './engine.ts'
import { referenced } from './model.ts'
import { enabledIdeas } from './topics.ts'
import type { Evidence, State, Entity } from './model.ts'
export { aiField, compact, enabledIdeas, aiIdeas } from './topics.ts'
export type { DerivedMetric } from './topics.ts'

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
