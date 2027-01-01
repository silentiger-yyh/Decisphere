import { asState, day, referenced } from '../../core/model.ts'
import type { State } from '../../core/model.ts'
import { reasonInactive } from '../../core/engine.ts'
import { archiveIndex } from '../../core/archive.ts'
import { decide } from '../../engines/decision/index.ts'
import type { Choice } from '../../engines/decision/index.ts'
import { discoverThemes } from '../../engines/cognition/themes.ts'
import { relations } from '../../engines/cognition/relations.ts'
import { MemoryEngine } from '../../engines/memory/index.ts'
import { DiscoveryIndex } from './discovery.ts'
import type { Store } from '../persistence/storage.ts'

function snapshot(s: State, rev: number, choice: Choice = {}) {
  const decision = decide(s, rev, choice)
  const lookup = new Map(s.docs.map(d => [d.id, d]))
  const active = s.docs.filter(d => !reasonInactive(d, decision.date))
  const primary = decision.result
  const chains = new Set(active.map(d => primary.group.get(d.id))).size
  const archive = archiveIndex(s, decision.date)
  const sources = active.map(d => ({
    id: d.id,
    text: d.text,
    metadata: [
      d.title,
      d.source,
      ...d.tags,
      ...referenced(d).map(id => primary.entities.get(id)?.name),
      ...d.claims.filter(c => !reasonInactive(d, decision.date, c)).map(c => c.label),
    ]
      .filter(Boolean)
      .join(' '),
  }))
  return { s, lookup, rev, date: decision.date, decision, archive, active, chains, sources }
}
export type Snapshot = ReturnType<typeof snapshot>
export type Cognition = {
  atlas?: ReturnType<DiscoveryIndex['peek']>
  highlights?: ReturnType<typeof relations>
  themes: ReturnType<typeof discoverThemes>['topics']
  reach: string
  links: ReturnType<typeof relations>
  ready: boolean
}
export class Projects {
  readonly store: Store
  readonly memory: MemoryEngine
  readonly discovery?: DiscoveryIndex
  private cache = new Map<string, Snapshot>()
  private graphs = new Map<string, Cognition>()
  private readonly reviewDate?: string
  constructor(store: Store, memory: MemoryEngine, discovery?: DiscoveryIndex, reviewDate?: string) {
    this.reviewDate = reviewDate
    this.discovery = discovery
    this.store = store
    this.memory = memory
  }
  today() {
    return this.reviewDate ?? day()
  }
  get(sid: string) {
    const rev = this.store.get(sid).rev,
      prev = this.cache.get(sid)
    const date = this.today()
    if (prev && prev.rev === rev && prev.date === date) return prev
    const next = snapshot(asState(this.store.items(sid)), rev, { date })
    this.cache.set(sid, next)
    this.graphs.delete(sid)
    if (this.cache.size > 4) this.forget(this.cache.keys().next().value!)
    this.memory.reconcile(sid, next.sources)
    if (this.discovery) this.discovery.refresh(sid, next, this.memory)
    else void this.memory.drain(sid)
    return next
  }
  historical(sid: string, rev: number, choice: Choice = {}) {
    return snapshot(asState(this.store.items(sid, rev)), rev, {
      date: this.store.timeline(sid).find(r => r.rev === rev)?.date,
      ...choice,
    })
  }
  cognition(sid: string) {
    const p = this.get(sid)
    const previous = this.graphs.get(sid)
    const status = this.memory.status(sid)
    const ready = !status.pending
    const atlas = this.discovery?.peek(sid)
    const highlights = atlas?.highlights
    if (previous && previous.ready === ready && previous.highlights === highlights) return previous
    const report = ready ? discoverThemes(p.s, p.date, this.memory.vectors(sid, true)) : undefined
    const clusters = report?.topics ?? []
    const reach = report
      ? '扫描 ' +
        report.scanned +
        ' 段去重正文，' +
        report.inTopics +
        ' 段进入 ' +
        clusters.length +
        ' 个多来源主题。' +
        (report.proposed > clusters.length ? '按相关性展示前 40 个主题。' : '') +
        (report.exchanges ? '主题较多，近似聚类可能遗漏分散线索。' : '其余正文仍可检索。')
      : status.error || '正在建立语义索引。已提取的观测和原文可以使用。'
    const links = relations(p.s, p.decision.result, p.decision.candidates, clusters)
    const result = { themes: clusters, links, ready, reach, highlights, atlas }
    this.graphs.set(sid, result)
    return result
  }
  forget(sid: string) {
    this.discovery?.forget(sid)
    this.cache.delete(sid)
    this.graphs.delete(sid)
  }
}
