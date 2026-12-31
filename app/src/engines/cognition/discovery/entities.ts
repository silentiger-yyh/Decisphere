import type { Corpus, Pair } from './corpus.ts'
import { comparable, edgeKey } from './corpus.ts'
import { referenced, unique } from '../../../core/model.ts'

// Known aliases and confirmed object assignments are additional evidence,
// never a required admission ticket. Shared administrative areas are too broad.
// Document-level assignments without a matching quote are for direct display only.
export function explicitEdges(corpus: Corpus, pairs: Map<string, Pair>, maxDf: number) {
  const names = new Map<string, string>(),
    match = new Map<string, { id: string; name: string }[]>()
  const candidates = corpus.entities.filter(
    e => !e.generated && !['城市', '行政区', '板块', '片区'].includes(e.kind),
  )
  const owners = new Map<string, Set<string>>()
  for (const e of candidates) {
    for (const name of unique([e.name, ...e.aliases])) {
      if (name.length < 2 || /^\d+([号室栋楼])?$/.test(name)) continue
      const owner = owners.get(name) ?? new Set<string>()
      owner.add(e.id)
      owners.set(name, owner)
    }
  }
  for (const e of candidates) {
    names.set(e.id, e.name)
    for (const name of unique([e.name, ...e.aliases])) {
      if (owners.get(name)?.size !== 1) continue
      const key = name.slice(0, 2)
      const list = match.get(key) ?? []
      list.push({ name, id: e.id })
      match.set(key, list)
    }
  }
  if (!names.size) return 0
  const entries = new Map<string, Map<string, number>>()
  for (const s of corpus.unique.values()) {
    const tags = new Set<string>()
    if (!s.start && s.doc.text.length === s.text.length)
      for (const id of referenced(s.doc)) if (names.has(id)) tags.add(id)
    for (let i = 0; i < s.text.length - 1; i++) {
      const keys = match.get(s.text.slice(i, i + 2))
      if (!keys) continue
      for (const v of keys) if (s.text.startsWith(v.name, i)) tags.add(v.id)
    }
    for (const id of tags) {
      const present = entries.get(id) ?? new Map<string, number>()
      if (!present.has(s.chain) && present.size <= maxDf) present.set(s.chain, s.id)
      entries.set(id, present)
    }
  }
  let count = 0
  for (const [id, evidence] of entries) {
    if (evidence.size > maxDf || evidence.size < 2) continue
    const ids = [...evidence.values()]
    for (const [pos, a] of ids.entries())
      for (const b of ids.slice(pos + 1)) {
        const key = edgeKey(a, b)
        if (!comparable(corpus.all[a], corpus.all[b]) || pairs.has(key)) continue
        pairs.set(key, { a, b, via: names.get(id)!, strength: 14, kind: '对象', df: ids.length })
        count++
      }
  }
  return count
}
