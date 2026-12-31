import { reasonInactive } from '../../../core/engine.ts'
import type { Evidence, Entity } from '../../../core/model.ts'
import { segments } from '../../memory/index.ts'

export type Segment = {
  id: number
  doc: Evidence
  chain: string
  start: number
  text: string
  hash: string
}
export type Pair = {
  a: number
  b: number
  via: string
  strength: number
  kind: '词组' | '标识' | '语义' | '对象'
  df: number
}
export const edgeKey = (a: number, b: number) => (a < b ? a + '|' + b : b + '|' + a)
export type Corpus = ReturnType<typeof collectSegments>
export function collectSegments(
  docs: Evidence[],
  groups: Map<string, string>,
  date: string,
  entities: Entity[] = [],
) {
  const all: Segment[] = []
  const unique = new Map<string, Segment>()
  const ids = new Set<string>()
  let copies = 0,
    withheld = 0,
    empty = 0
  for (const doc of docs) {
    if (reasonInactive(doc, date)) continue
    if (!doc.text.trim()) {
      empty++
      continue
    }
    // A revoked claim may have no offsets or quote. Never restore a rejected
    // assertion by re-mining surrounding prose as independent evidence.
    if (doc.claims.some(c => reasonInactive(doc, date, c)) || doc.edges.some(e => e.check === '已否定')) {
      withheld++
      continue
    }
    const chain = groups.get(doc.id) ?? doc.id
    ids.add(doc.id)
    for (const part of segments(doc.text)) {
      const entry = { ...part, doc, chain, id: all.length }
      all.push(entry)
      const old = unique.get(part.hash)
      if (old) copies++
      // Equivalent text is one retrieval unit. Prefer an outbound-eligible copy,
      // retaining the actual provenance of every copy in all[].
      if (!old || (old.doc.localOnly && !doc.localOnly)) unique.set(part.hash, entry)
    }
  }
  return { all, unique, ids, copies, withheld, empty, entities }
}
export function comparable(x: Segment, y: Segment) {
  return x.doc.id !== y.doc.id && x.chain !== y.chain && x.hash !== y.hash
}
