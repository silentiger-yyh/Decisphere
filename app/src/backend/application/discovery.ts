import { complementMatches } from '../../engines/cognition/discovery/complements.ts'
import { comparePerspectives } from '../../engines/cognition/discovery/perspectives.ts'
import type { StoredBatch } from '../../engines/cognition/discovery/reading.ts'
import { nearest } from '../../engines/memory/neighbors.ts'
import { explore } from '../../engines/cognition/discovery/atlas.ts'
import type { Exploration, Atlas } from '../../engines/cognition/discovery/atlas.ts'
import type { CrossMemo, CrossNeighbors } from '../../engines/memory/rectangular.ts'
import type { Matrix, NeighborCache, Neighbors, Comparison } from '../../engines/memory/neighbors.ts'
import type { MemoryEngine } from '../../engines/memory/index.ts'
import type { Snapshot } from './project.ts'

type SemanticMemo = {
  model: string
  points: Map<string, Float32Array>
  terms: Neighbors
  roles?: CrossNeighbors
  joint?: Neighbors
}
export type Work = {
  terms: number
  encoded: number
  pairs: number
  computed: number
  roles: number
  joint: number
  reused: number
}
type Revision = { state: Exploration; atlas?: Atlas; task?: Promise<void> }
export class DiscoveryIndex {
  private matrix: Matrix
  private cache: NeighborCache
  private concepts = new Map<string, SemanticMemo>()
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
    space = '',
  ) {
    if (this.closed || !current()) throw Error('本轮已停止')
    if (descriptions.length < 2) {
      this.concepts.delete(space)
      return
    }
    const model = space ? memory.status(space).model : ''
    const hit = this.concepts.get(space)
    const last = hit?.model === model ? hit : undefined
    const terms = [...new Set(descriptions)]
    const missing = terms.filter(text => !last?.points.has(text))
    const fresh = missing.length
      ? await memory.conceptVectors(missing, current)
      : new Map<string, Float32Array>()
    const points = new Map<string, Float32Array>()
    for (const text of terms) {
      const vector = last?.points.get(text) ?? fresh.get(text)
      if (!vector) throw Error('概念向量缺失')
      points.set(text, vector)
    }
    const rows = await nearest(points, this.matrix, last?.terms, () => {}, current, 8)
    const roles: CrossMemo = { previous: last?.roles }
    const jointMemo: { previous?: Neighbors; result?: Comparison } = { previous: last?.joint }
    const complements = await complementMatches(records, points, this.matrix, current, roles)
    const joint = await comparePerspectives(records, points, this.matrix, current, jointMemo)
    if (this.closed || !current()) throw Error('本轮已停止')
    const pairs = rows.pairs + (roles.result?.pairs ?? 0) + joint.pairs
    const computed = rows.computed + (roles.result?.computed ?? 0) + (jointMemo.result?.computed ?? 0)
    const work: Work = {
      terms: terms.length,
      encoded: missing.length,
      pairs,
      computed,
      roles: roles.result?.computed ?? 0,
      joint: jointMemo.result?.computed ?? 0,
      reused: pairs - computed,
    }
    // Only the current vocabulary stays in process. No user text or vectors in a shared disk cache.
    // Capacity limits affect reuse only. All requested terms are always compared.
    if (space) {
      this.concepts.delete(space)
      const bytes = [...points.values()].reduce((n, v) => n + v.byteLength, 0)
      if (bytes <= 48 * 1024 * 1024 && terms.length <= 30000 && joint.views <= 30000) {
        this.concepts.set(space, {
          model,
          points,
          terms: rows,
          roles: roles.result,
          joint: jointMemo.result,
        })
        if (this.concepts.size > 2) this.concepts.delete(this.concepts.keys().next().value!)
      }
    }
    return { ...rows, complements, joint, work }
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
    this.concepts.delete(space)
    this.entries.delete(space)
  }
  async close() {
    this.closed = true
    this.entries.clear()
    this.concepts.clear()
    await Promise.allSettled(this.tasks)
    await this.matrix.close?.()
  }
}
