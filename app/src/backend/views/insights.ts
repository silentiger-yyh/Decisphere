import { z } from 'zod'
import { unique } from '../../core/model.ts'
import { unassigned } from '../application/edit.ts'
import { studies, displayIdea, displayStudy } from './investigations.ts'
import type { Snapshot, Cognition } from '../application/project.ts'
import type { ResearchService } from '../application/research.ts'
import type { Projects } from '../application/project.ts'

export function combined(sid: string, p: Snapshot, g: Cognition, research: ResearchService) {
  const { result, ...status } = research.read(sid)
  const reports = [...(result?.links || []), ...g.links, ...(g.highlights ?? [])].sort(
    (a, b) => b.priority - a.priority,
  )
  const ideas = p.decision.candidates
  const investigations = studies(p, g.atlas, result)
  const findings = reports.map(f => {
    const study = investigations.byLink.get(f)
    return study ? { ...f, possibleSubjects: study.affected, study: displayStudy(p, study) } : f
  })
  const uniqueIdeas = [...investigations.candidates.values()].filter(
    x => !ideas.some(t => t.metric.key === x.metric.key),
  )
  const candidates = [
    ...uniqueIdeas,
    ...ideas.map(c => {
      const proposal = investigations.candidates.get(c.metric.key)
      if (!proposal || c.adopted || !proposal.metric.inspiration) return c
      return {
        ...c,
        metric: { ...c.metric, inspiration: proposal.metric.inspiration },
        examples: [...proposal.examples, ...c.examples],
        question: proposal.question,
      }
    }),
  ]
  return { status, findings, candidates }
}
const browse = z.object({
  offset: z.number().int().nonnegative().default(0),
  tab: z.enum(['总览', '指标', '对象', '三维关系']).default('总览'),
  q: z.string().trim().max(100).default(''),
  type: z.string().max(100).default(''),
})
export function insights(projects: Projects, sid: string, research: ResearchService, input: unknown = {}) {
  const { offset: requested, tab, q, type } = browse.parse(input)
  const p = projects.get(sid),
    g = projects.cognition(sid)
  const { status, findings, candidates } = combined(sid, p, g, research)
  const a = p.decision.result
  const groups = unique(findings.map(t => t.type))
  const taken = new Set(p.decision.scope.metrics.map(t => t.key))
  const name = (id: string) => a.entities.get(id)?.name || ''
  const ranks = new Map(a.rows.map(t => [t.entity.id, t]))
  const brief = groups.map(type => ({ type, count: findings.filter(t => t.type === type).length }))
  const uncovered = p.active.filter(t => !t.claims.length && !t.edges.length && !t.targets.length)
  const objects = a.nodes
    .filter(e => !q || [e.name, ...e.aliases, name(e.parent), e.kind].some(n => n.includes(q)))
    .sort(
      (x, y) => Number(ranks.has(y.id)) - Number(ranks.has(x.id)) || x.name.localeCompare(y.name, 'zh-CN'),
    )
  const show = tab === '总览' && type ? findings.filter(t => t.type === type) : findings
  const total = tab === '对象' ? objects.length : tab === '指标' ? candidates.length : show.length
  const size = tab === '对象' ? 24 : 12
  const offset = Math.min(requested, Math.max(0, Math.floor((total - 1) / size) * size))
  const preview = candidates.filter(c => !c.adopted).slice(0, 4)
  const ideas = tab === '指标' ? candidates.slice(offset, offset + size) : tab === '总览' ? preview : []
  const links = tab === '总览' ? show.slice(offset, offset + size) : []
  const entities = tab === '对象' ? objects.slice(offset, offset + size) : []
  return {
    status,
    brief,
    ready: g.ready,
    discovery: projects.discovery?.peek(sid)?.stats,
    reach: g.reach,
    themes: g.themes.length,
    total,
    offset,
    from: total ? offset + 1 : 0,
    to: Math.min(total, offset + size),
    next: total > offset + size ? offset + size : -1,
    prev: offset ? Math.max(0, offset - size) : -1,
    recheck: unassigned(p).length,
    context:
      p.s.docs.length +
      ' 份资料   /   ' +
      p.chains +
      ' 条有效来源链   /   ' +
      g.themes.length +
      ' 个语义主题   /   ' +
      a.nodes.length +
      ' 个对象',
    count: candidates.filter(c => !c.adopted).length,
    trial: taken.size,
    unassigned: uncovered.length,
    links: links.map(f => ({
      ...f,
      references: f.anchors.length,
      names: f.subjects.map(name).filter(Boolean).slice(0, 3).join('、'),
    })),
    ideas: ideas.map(c => displayIdea(c, p)),
    objects: entities.map(t => ({
      id: t.id,
      name: t.name,
      kind: t.kind,
      parent: name(t.parent),
      state: t.generated ? '待确认归属' : t.status,
      score: ranks.get(t.id)?.match || '',
      documents: a.byEntity.get(t.id)?.length || 0,
    })),
    gaps: uncovered.slice(0, 10).map(d => ({ doc: d.id, title: d.title, text: d.text.slice(0, 120) })),
  }
}
