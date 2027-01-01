import type { State, Level } from '../../core/model.ts'
import { aiIdeas } from '../../core/topics.ts'
import { decide } from './index.ts'

// Keep the legacy entry point on the same evidence and cohort policies as
// the desktop. A second scoring path would silently revive held suggestions.
export function estimate(s: State, asOf: string, level: Level = s.profile.level, discover = false) {
  const state = discover
    ? { ...s, profile: { ...s.profile, metrics: s.profile.metrics.map(m => ({ ...m, weight: 0 })) } }
    : s
  const d = decide(state, 0, { level, mode: '探索', date: asOf })
  const extra = d.scope.metrics,
    active = new Set(extra.map(m => m.key))
  const ideas = aiIdeas(state, asOf).map(i => ({ ...i, usable: active.has(i.metric.key) }))
  return { result: d.result, ideas, extra, cold: !d.official.weight }
}
