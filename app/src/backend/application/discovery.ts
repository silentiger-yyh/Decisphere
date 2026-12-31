import { complementMatches } from '../../engines/cognition/discovery/complements.ts'
import type { StoredBatch } from '../../engines/cognition/discovery/reading.ts'
import { nearest } from '../../engines/memory/neighbors.ts'
import { explore } from '../../engines/cognition/discovery/atlas.ts'
import type { Exploration, Atlas } from '../../engines/cognition/discovery/atlas.ts'
import type { Matrix, NeighborCache } from '../../engines/memory/neighbors.ts'
import type { MemoryEngine } from '../../engines/memory/index.ts'
import type { Snapshot } from './project.ts'

type Revision = { state: Exploration; atlas?: Atlas; task?: Promise<void> }
export class DiscoveryIndex {
  private matrix: Matrix
  private cache: NeighborCache
  private entries = new Map<string, Revision>()
  private tasks = new Set<Promise<void>>()
  private closed = false
  constructor(matrix: Matrix, cache: NeighborCache) {
    this.matrix = matrix
    this.cache = cache
  }
  refresh(space: string, p: Snapshot, memory: MemoryEngine) {
    if (this.closed) return
    const entry: Revision = { state: { ready: false, stage: '正在组织原文', error: '', done: 0, total: 0 } }
    this.entries.set(space, entry)
    const current = () => !this.closed && this.entries.get(space) === entry
    const run = async () => {
      await memory.drain(space)
      if (!current()) return
      const atlas = await explore({
        space,
        model: memory.status(space).model,
        date: p.date,
        docs: p.active,
        entities: p.s.entities,
        groups: p.decision.result.group,
        vectors: () => memory.vectors(space),
        matrix: this.matrix,
        cache: this.cache,
        current,
        onProgress: state => {
          entry.state = state
        },
      })
      if (!current()) return
      entry.atlas = atlas
      entry.state = {
        stage: atlas.fault ? '原文分析完成' : '关联分析完成',
        done: atlas.stats.pairs,
        total: atlas.stats.pairs,
        ready: true,
        error: atlas.fault,
      }
    }
    const task = run()
      .catch(() => {
        if (current())
          entry.state = {
            ...entry.state,
            ready: false,
            stage: '分析中断',
            error: '本轮全库关联尚未完成。可重试，不会沿用旧结果。',
          }
      })
      .finally(() => this.tasks.delete(task))
    this.tasks.add(task)
    entry.task = task
  }
  async compareConcepts(
    memory: MemoryEngine,
    descriptions: string[],
    current: () => boolean,
    records: StoredBatch[],
  ) {
    if (descriptions.length < 2) return
    const points = await memory.conceptVectors(descriptions, current)
    const rows = await nearest(points, this.matrix, undefined, () => {}, current, 8)
    const complements = await complementMatches(records, points, this.matrix, current)
    return { ...rows, complements }
  }
  status(space: string): Exploration {
    return (
      this.entries.get(space)?.state ?? { stage: '等待分析', done: 0, total: 0, ready: false, error: '' }
    )
  }
  peek(space: string) {
    return this.entries.get(space)?.atlas
  }
  async wait(space: string) {
    const entry = this.entries.get(space)
    await entry?.task
    if (this.entries.get(space) === entry) return entry?.atlas
  }
  forget(space: string) {
    this.entries.delete(space)
  }
  async close() {
    this.closed = true
    this.entries.clear()
    await Promise.allSettled(this.tasks)
    await this.matrix.close?.()
  }
}
