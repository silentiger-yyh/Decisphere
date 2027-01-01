import { day } from '../../core/model.ts'
import {
  basis,
  roster,
  digest,
  planFirst,
  usable,
  summarize,
} from '../../engines/cognition/discovery/reading.ts'
import type { Batch, StoredBatch } from '../../engines/cognition/discovery/reading.ts'
import { recombine, concepts } from '../../engines/cognition/discovery/recombine.ts'
import { collectSegments } from '../../engines/cognition/discovery/corpus.ts'
import { prepareResearch, validateBatch } from '../../engines/cognition/synthesis.ts'
import type { Bundle } from '../../engines/cognition/synthesis.ts'
import { masked } from '../ai/reading.ts'
import type { Projects, Snapshot } from './project.ts'
import type { ResearchLedger, CrossPlan } from '../persistence/research-ledger.ts'

export const batchId = (b: Batch) => digest(b.phase, b.items.map(u => u.id).sort())
export type ResearchPlan = Awaited<ReturnType<typeof preparePlan>>
export async function preparePlan(
  space: string,
  mode: string,
  p: Snapshot,
  projects: Projects,
  ledger: ResearchLedger,
  current: () => boolean,
  reviewRead = false,
) {
  if (projects.discovery) await projects.discovery.wait(space)
  else await projects.memory.drain(space)
  if (!current()) throw Error('资料已变化')
  const atlas = projects.discovery?.peek(space)
  const g = projects.cognition(space)
  const list = roster(atlas?.corpus ?? collectSegments(p.active, p.decision.result.group, p.date), masked)
  const context = basis(p.s, mode)
  const history = usable(ledger.read(space, context), list)
  const seen = history.filter(b => b.phase === '通读').flatMap(b => b.keys)
  const pages = planFirst(list, atlas, g.links, seen)
  const partial = reviewRead && pages.length > 0
  const pending = partial ? [] : pages.slice()
  let cross: CrossPlan | undefined
  let planReused = false
  const planCross = async () => {
    if (cross || pending.length) return
    const primaries = history.filter(b => b.phase === '通读')
    const token = digest(
      context,
      'routes.11',
      projects.memory.status(space).model,
      primaries.map(b => b.id),
      atlas?.stats.unique,
      atlas?.stats.routes,
    )
    cross = ledger.lookup(space, token)
    planReused = !!cross
    if (!cross) {
      const index = concepts(primaries)
      let semantic
      let problem = ''
      try {
        if (primaries.length > 1)
          semantic = await projects.discovery?.compareConcepts(
            projects.memory,
            [...index.keys()],
            current,
            primaries,
            space,
          )
      } catch {
        problem = '当前概念语义检索中断，仍按原文线索和已有路径配对。下轮将重试。'
      }
      if (!current()) throw Error('资料已变化')
      const pairs = recombine(list, atlas, primaries, index, semantic)
      cross = {
        ...pairs,
        batches: pairs.batches.map(b => b.items.map(u => u.id)),
        semantic: !!semantic,
        work: semantic?.work,
        problem,
      }
      if (!problem) ledger.cache(space, token, cross)
    }
    const done = new Set(history.map(b => b.id))
    for (const keys of cross.batches) {
      const page: Batch = { phase: '交叉复核', items: keys.map(id => list.units.get(id)!) }
      if (!done.has(batchId(page))) pending.push(page)
    }
  }
  if (!pending.length && list.chains >= 2) await planCross()
  const ticket = digest(
    context,
    p.rev,
    p.date,
    reviewRead,
    history.map(b => b.id),
    pending.map(batchId),
  )
  const commit = (page: Batch, request: Bundle, raw: unknown, usage: number) => {
    if (!current() || page !== pending[0]) throw Error('本批资料已变化')
    const parsed = validateBatch(raw, request, p.s, page.phase)
    const keys = new Set(page.items.map(u => u.id))
    const causes =
      page.phase === '交叉复核' ? (cross?.routes.filter(t => t.ids.every(id => keys.has(id))) ?? []) : []
    for (const link of parsed.result.links) {
      const matched = new Set(link.anchors.map(a => a.doc))
      const cited = causes.filter(t => t.ids.every(id => matched.has(list.units.get(id)?.doc.id ?? '')))
      const why = [...new Set(cited.map(v => v.why))].join('、')
      link.method = page.phase + (why ? ' · ' + why : '')
    }
    const batch: StoredBatch = {
      id: batchId(page),
      phase: page.phase,
      keys: page.items.map(u => u.id),
      facets: parsed.facets.map(f => ({ ...f, source: page.items[Number(f.source.slice(1)) - 1].id })),
      ...(page.phase === '交叉复核' ? { routes: causes } : {}),
      result: parsed.result,
      usage,
      date: day(),
    }
    ledger.append(space, context, batch)
    history.push(batch)
    pending.shift()
  }
  const request = (page: Batch) => prepareResearch(p.s, p.decision, [], [], [], masked, page)
  const state = () => {
    const total = summarize(history, list)
    const read = total.read,
      reviewed = new Set(history.filter(b => b.phase === '交叉复核').flatMap(b => b.keys))
    return {
      usage: total.usage,
      result: total.results,
      coverage: {
        phase: pending[0]?.phase ?? (list.chains < 2 ? '来源不足' : partial ? '通读' : '本轮结束'),
        partial,
        unread: list.units.size - read.size,
        segments: list.units.size,
        delivered: read.size,
        docs: total.docs,
        eligible: list.eligible,
        annotated: total.annotated,
        cited: total.cited,
        withheld: list.privateDocs,
        short: list.short,
        copies: list.repeated,
        chains: list.chains,
        first: history.filter(b => b.phase === '通读').length,
        cross: history.filter(b => b.phase === '交叉复核').length,
        pending: pending.length || (partial ? pages.length : 0),
        reviewed: reviewed.size,
        reasons: cross?.reasons,
        paired: cross?.paired,
        semantic: cross?.semantic,
        work: cross?.work,
        problem: cross?.problem,
        planReused,
      },
    }
  }
  const inspect = (b: Batch, n: number, count: number) => {
    const outgoing = request(b).outgoing()
    const keys = new Map(b.items.map((u, i) => [u.id, outgoing.sources[i].key]))
    const matches: string[] = []
    if (b.phase === '交叉复核') {
      for (const r of cross?.routes ?? []) {
        if (r.ids.every(id => keys.has(id)))
          matches.push(
            r.why + (r.basis ? ' · ' + r.basis : '') + '   ' + r.ids.map(id => keys.get(id)).join(' · '),
          )
      }
    } else if (atlas) {
      const matchesById = new Set<string>()
      for (const trail of [...atlas.graph.routes, ...atlas.graph.direct]) {
        const refs = trail.ids.map(id => list.bySegment.get(id)?.id)
        if (!refs.every(id => !!id && keys.has(id))) continue
        const why = trail.kind + '   ' + refs.map(id => keys.get(id!)).join(' · ')
        if (matchesById.has(why)) continue
        matchesById.add(why)
        matches.push(why)
        if (matches.length === 36) break
      }
    }
    return {
      ...outgoing,
      matches,
      n: n + 1,
      total: count,
      prev: n > 0 ? n - 1 : -1,
      next: n < count - 1 ? n + 1 : -1,
      phase: b.phase,
    }
  }
  const preview = (limit: number, at = 0) => {
    const pages = pending.slice(0, limit)
    const chars = pages.reduce((sum, b) => sum + b.items.reduce((n, u) => n + u.text.length, 0), 0)
    const { coverage, usage } = state()
    return {
      ticket: digest(ticket, limit),
      sample: pages[at] ? inspect(pages[at], at, pages.length) : undefined,
      coverage,
      usage,
      limit,
      calls: pages.length,
      chars,
      first: pages[0]?.items.length ?? 0,
      message: pages.length
        ? (partial ? '只复核已通读的部分。仍有 ' + coverage.unread + ' 段未通读。' : '') +
          '本次最多调用 ' +
          pages.length +
          ' 次，包含约 ' +
          chars +
          ' 字脱敏摘录。提示、目标、观测和输出另计，实际费用以服务商为准。仅运行当前阶段。'
        : list.chains < 2
          ? '可送读的独立来源不足两条。'
          : partial
            ? '已通读部分暂无新的跨批配对。请取消勾选，继续通读。'
            : '没有待处理批次。新增资料后可继续。',
    }
  }
  return { ticket, state, pending, preview, commit, request, planCross }
}
