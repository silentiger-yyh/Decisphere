import { investigations } from '../../engines/cognition/investigations.ts'
import type { Investigation } from '../../engines/cognition/investigations.ts'
import type { Candidate } from '../../engines/cognition/indicators.ts'
import type { Synthesis } from '../../engines/cognition/synthesis.ts'
import type { Atlas } from '../../engines/cognition/discovery/atlas.ts'
import type { Snapshot } from '../application/project.ts'
import { impact } from '../../engines/decision/impact.ts'
import { field } from './decision.ts'

type Research = ReturnType<typeof investigations>
const localCache = new WeakMap<Snapshot, { atlas: Atlas; local: Research }>()
export function studies(p: Snapshot, atlas?: Atlas, model?: Synthesis) {
  const result: Research = model?.links.length
    ? investigations(p.s, p.decision.result, undefined, model)
    : { byLink: new Map(), candidates: new Map() }
  if (!atlas) return result
  let old = localCache.get(p)
  if (old?.atlas !== atlas) {
    old = { atlas, local: investigations(p.s, p.decision.result, atlas) }
    localCache.set(p, old)
  }
  const byLink = new Map([...old.local.byLink, ...result.byLink])
  atlas.highlights.forEach((link, i) => {
    const entry = old!.local.byLink.get(atlas.highlightTrails[i])
    if (entry) byLink.set(link, entry)
  })
  return {
    byLink,
    candidates: new Map([...old.local.candidates, ...result.candidates]),
  }
}

export function pendingIdeas(p: Snapshot, atlas?: Atlas, model?: Synthesis) {
  const suggestions = studies(p, atlas, model).candidates
  return new Set(
    [...p.decision.candidates, ...suggestions.values()].filter(c => !c.adopted).map(c => c.metric.key),
  ).size
}

export function displayIdea(c: Candidate, p: Snapshot) {
  const active = p.decision.scope.metrics.some(m => m.key === c.metric.key)
  const needsRule = !c.adopted && (c.metric.inspiration || c.direction === '先调查')
  return {
    ...c,
    metric: { ...field(c.metric), ...(needsRule ? { ideal: '', worst: '', weight: '' } : {}) },
    stage: c.adopted
      ? '已采用'
      : active
        ? p.decision.scope.comparison?.kind === '局部'
          ? '局部试算'
          : '试算中'
        : c.trial
          ? '可比较'
          : c.coverage && c.coverage.observed >= 2
            ? '局部线索'
            : '待验证',
    reserved: p.decision.scope.held.find(t => t.key === c.metric.key)?.reason || '',
  }
}
export function displayStudy(p: Snapshot, study?: Investigation) {
  if (!study) return
  const { candidate, affected, ...rest } = study
  return {
    ...rest,
    impact: impact(p.decision.result, study),
    candidate: candidate ? displayIdea(candidate, p) : undefined,
    targets: p.decision.result.rows
      .filter(r => affected.includes(r.entity.id))
      .slice(0, 4)
      .map(r => ({ id: r.entity.id, name: r.entity.name })),
  }
}
