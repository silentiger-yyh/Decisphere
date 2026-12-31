import { createHash } from 'node:crypto'
import { setImmediate as pause } from 'node:timers/promises'
import { dot } from './contract.ts'
import type { Encoder, Passage, Recall, VectorPoint } from './contract.ts'

export type Source = { id: string; text: string; metadata: string }
export type Part = { hash: string; start: number; text: string; terms: string }
export type Update = { doc: string; fingerprint: string; parts: Part[] }
export interface IndexStore {
  fingerprints(space: string): Map<string, string>
  replace(space: string, remove: string[], changes: Update[], model: string): void
  remaining(space: string, model: string): number
  pending(space: string, model: string, limit: number): Pick<Passage, 'text' | 'hash'>[]
  write(space: string, model: string, vectors: { hash: string; vector: Float32Array }[]): void
  lexical(space: string, tokens: string[], limit: number): Passage[]
  vectors(space: string, model: string, includeText?: boolean): Iterable<VectorPoint>
  passages(space: string, hashes: string[]): Passage[]
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const compact = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
const word = /[\p{Script=Han}]+|[\p{L}\d]+/gu
export function tokenize(s: string) {
  const tags: string[] = []
  for (const m of s.normalize('NFKC').toLowerCase().matchAll(word)) {
    const str = m[0]
    if (!/[\p{Script=Han}]/u.test(str) || str.length < 2) {
      tags.push(str.slice(0, 72))
      continue
    }
    for (let i = 0; i < str.length - 1; i++) tags.push(str.slice(i, i + 2))
  }
  return tags
}
export function splitSource(d: Source): Part[] {
  const tags = tokenize(d.metadata.slice(0, 850)).join(' ')
  return segments(d.text || d.metadata).map(p => ({ ...p, terms: tags + ' ' + tokenize(p.text).join(' ') }))
}

export function segments(content: string) {
  const parts: Omit<Part, 'terms'>[] = []
  for (let start = 0; start < content.length; ) {
    let end = Math.min(content.length, start + 360)
    if (end < content.length) {
      const stop = Math.max(
        content.lastIndexOf('。', end - 1),
        content.lastIndexOf('\n', end - 1),
        content.lastIndexOf('！', end - 1),
      )
      if (stop > start + 210) end = stop + 1
      if (/[\uD800-\uDBFF]/.test(content[end - 1])) end--
    }
    const text = content.slice(start, end)
    if (text.trim()) parts.push({ start, text, hash: sha(text) })
    if (end === content.length) break
    start = end - 36
    if (/[\uDC00-\uDFFF]/.test(content[start])) start--
  }
  return parts
}
export class MemoryEngine {
  private store: IndexStore
  private encoder: Encoder
  private updating = new Map<string, Promise<void>>()
  private issues = new Map<string, string>()
  private total = new Map<string, number>()
  private generation = new Map<string, number>()
  private stopped = false
  constructor(index: IndexStore, encoder: Encoder) {
    this.store = index
    this.encoder = encoder
  }
  reconcile(space: string, docs: Source[]) {
    const known = this.store.fingerprints(space),
      changes: Update[] = []
    for (const d of docs) {
      const fingerprint = sha('passages.2|' + d.metadata.length + '|' + d.metadata + d.text)
      if (known.get(d.id) !== fingerprint) changes.push({ doc: d.id, fingerprint, parts: splitSource(d) })
      known.delete(d.id)
    }
    this.store.replace(space, [...known.keys()], changes, this.encoder.version)
    this.generation.set(space, (this.generation.get(space) ?? 0) + 1)
    return { changed: changes.length, removed: known.size }
  }
  status(space: string) {
    const pending = this.store.remaining(space, this.encoder.version)
    return {
      pending,
      total: Math.max(pending, this.total.get(space) || 0),
      running: this.updating.has(space),
      error: this.issues.get(space) || '',
      model: this.encoder.version,
    }
  }
  async drain(space: string): Promise<void> {
    if (this.stopped) return
    const current = this.updating.get(space)
    if (current) return current
    this.issues.delete(space)
    this.total.set(space, this.store.remaining(space, this.encoder.version))
    if (!this.total.get(space)) return
    const task = this.embed(space)
      .catch(() => {
        this.issues.set(space, '语义索引暂不可用，仍可按原文和对象查找。请检查模型文件后重试。')
      })
      .finally(() => this.updating.delete(space))
    this.updating.set(space, task)
    return task
  }
  async close() {
    this.stopped = true
    await Promise.allSettled(this.updating.values())
  }
  private async embed(space: string) {
    while (!this.stopped) {
      const work = this.store.pending(space, this.encoder.version, 24)
      if (!work.length) return
      const vectors = await this.encoder.encode(
        work.map(p => p.text),
        'passage',
      )
      if (vectors.length !== work.length) throw Error('向量数不匹配')
      if (this.stopped) return
      this.store.write(
        space,
        this.encoder.version,
        work.map(({ hash }, i) => ({ hash, vector: vectors[i] })),
      )
      await pause()
    }
  }
  vectors(space: string, includeText = false) {
    return this.store.vectors(space, this.encoder.version, includeText)
  }
  // Transient model concepts are kept out of the document index.
  async conceptVectors(descriptions: string[], current: () => boolean) {
    const points = new Map<string, Float32Array>()
    for (let i = 0; i < descriptions.length; i += 24) {
      if (this.stopped || !current()) throw Error('本轮分析已停止')
      const batch = descriptions.slice(i, i + 24)
      const vectors = await this.encoder.encode(batch, 'passage')
      if (batch.length !== vectors.length) throw Error('概念向量不完整')
      for (const [j, text] of batch.entries()) points.set(text, vectors[j])
      await pause()
    }
    return points
  }
  // Reciprocal rank fusion. Similarity is for retrieval only. It is never a truth score.
  async search(space: string, query: string, limit = 30, only?: Set<string>): Promise<Recall[]> {
    const q = query.trim().slice(0, 220)
    if (!q) return []
    const gen = this.generation.get(space)
    const tokens = [...new Set(tokenize(q))].slice(0, 70)
    const terms = q.split(/\s+/).map(compact).filter(Boolean)
    const max = Math.min(1200, Math.max(120, limit * 6))
    const lex = this.store
      .lexical(space, tokens, only ? Math.max(1000, max) : max)
      .filter(p => !only || only.has(p.doc))
    let vec: Float32Array | undefined
    try {
      ;[vec] = await this.encoder.encode([q], 'query')
    } catch {
      this.issues.set(space, '语义召回未完成，仅返回关键词结果。')
    }
    if (this.generation.get(space) !== gen) throw Error('资料刚有更新，请重新搜索。')
    const byDoc = new Map<string, { hit: Recall; lex: number; vec: number; exact: boolean }>()
    function candidate(p: Passage) {
      let r = byDoc.get(p.doc)
      if (!r) {
        r = { hit: { ...p, score: 0, similarity: null, reasons: [] }, lex: 0, vec: 0, exact: false }
        byDoc.set(p.doc, r)
      }
      return r
    }
    let rank = 0
    for (const p of lex) {
      const r = candidate(p)
      if (!r.lex) r.lex = ++rank
      const raw = compact(p.text)
      if (!r.exact && terms.every(t => raw.includes(t))) {
        r.hit = { ...r.hit, ...p }
        r.exact = true
      }
    }
    if (vec) {
      const top = new Map<string, { hash: string; score: number }>()
      const scores = new Map<string, number>()
      for (const p of this.vectors(space)) {
        if (only && !only.has(p.doc)) continue
        let score = scores.get(p.hash)
        if (score === undefined) {
          score = dot(vec, p.vector)
          scores.set(p.hash, score)
        }
        if (score > 0.45 && score > (top.get(p.doc)?.score ?? -1)) top.set(p.doc, { hash: p.hash, score })
      }
      const closest = [...top].sort(([, a], [, b]) => b.score - a.score)
      const floor = Math.max(0.45, (closest[0]?.[1].score ?? 0) - 0.11)
      // Avoid flooding the first screen with copies. Exact matches stay accessible
      // in the archive even when this short semantic list is diversified.
      const seen = new Set<string>()
      const ordered = closest
        .filter(([id, x]) => {
          if (x.score < floor || (seen.has(x.hash) && !byDoc.get(id)?.exact)) return false
          seen.add(x.hash)
          return true
        })
        .slice(0, max)
      const fetched = this.store.passages(space, [...new Set(ordered.map(([, v]) => v.hash))])
      const pieces = new Map(fetched.map(f => [f.doc + '|' + f.hash, f]))
      for (const [i, [id, v]] of ordered.entries()) {
        const p = pieces.get(id + '|' + v.hash)
        if (!p) continue
        const r = candidate(p)
        r.vec = i + 1
        if (!r.exact) r.hit = { ...r.hit, ...p }
        r.hit.similarity = v.score
      }
    }
    return [...byDoc.values()]
      .map(({ hit, lex, vec, exact }) => {
        const score = (exact ? 0.08 : 0) + (lex ? 1 / (25 + lex) : 0) + (vec ? 1.15 / (25 + vec) : 0)
        return {
          ...hit,
          score,
          reasons: [exact ? '原文命中' : lex ? '检索词相关' : '', vec ? '语义相近' : ''].filter(Boolean),
        }
      })
      .sort((a, b) => b.score - a.score || a.doc.localeCompare(b.doc))
      .slice(0, limit)
  }
}
