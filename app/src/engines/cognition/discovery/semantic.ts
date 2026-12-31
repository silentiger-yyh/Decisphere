import type { Comparison } from '../../memory/neighbors.ts'
import type { Corpus, Pair } from './corpus.ts'
import { edgeKey, comparable } from './corpus.ts'
import { mismatched, critical, correction, uncertain } from './conditions.ts'

export type Similar = { a: number; b: number; score: number; rank: number; mutual: boolean }
const skeleton = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\d+(?:\.\d+)?/g, '#')
    .replace(/\s+/g, '')
// Two form letters with different fields can be mutual nearest neighbors.
// Leave them visible in retrieval but do not announce a discovery if only
// the repeated frame matched. Original times are checked on anchored paths.
function sameForm(x: string, y: string, popularity: Map<string, number>) {
  if (x === y) return true
  const last = x.slice(-8)
  if (!y.endsWith(last) || (popularity.get(last) ?? 0) < 8) return false
  const n = Math.min(x.length, y.length)
  if (n < 15) return false
  let first = 0,
    tail = 0
  while (first < n && x[first] === y[first]) first++
  while (tail + first < n && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++
  if ((first < 3 && tail < 0.78 * n) || tail < 8 || first + tail < 0.66 * Math.max(x.length, y.length))
    return false
  return [critical, correction, uncertain].every(f => f(x) === f(y))
}
const bigrams = (t: string) => new Set(t.match(/[\u3400-\u9fff]{2}/g) || [])
function sharedPhrase(a: string, b: string) {
  for (const v of bigrams(a)) if (b.includes(v)) return true
  return false
}
export function semantic(corpus: Corpus, rows: Comparison, codes: Set<string>[], known: Map<string, Pair>) {
  const { ids, scores, width, hashes } = rows
  const units = hashes.map(hash => corpus.unique.get(hash)!)
  const nearest = new Map<number, Similar[]>()
  const patterns = new Map<number, string>(),
    popularity = new Map<string, number>()
  for (const item of units) {
    const raw = skeleton(item.text)
    patterns.set(item.id, raw)
    const end = raw.slice(-8)
    popularity.set(end, (popularity.get(end) ?? 0) + 1)
  }
  const cross = new Map<string, Pair>()
  const connected = new Set<string>()
  let excluded = 0,
    valid = 0
  for (let i = 0; i < units.length; i++) {
    const a = units[i]
    const list: Similar[] = []
    for (let j = 0; j < width; j++) {
      const pos = i * width + j,
        peer = ids[pos]
      if (peer < 0) break
      const b = units[peer]
      if (!comparable(a, b)) continue
      if (mismatched(codes[a.id], codes[b.id])) {
        excluded++
        continue
      }
      const score = scores[pos] / 100000
      list.push({ a: a.id, b: b.id, score, rank: list.length + 1, mutual: false })
    }
    nearest.set(a.id, list)
  }
  // Nearest-neighbor context is available per source even if there is no
  // sufficiently discriminative relationship. A repeated template cannot
  // generate thousands of "insights" merely by having high cosine.
  for (const [id, list] of nearest) {
    for (const neighbor of list) {
      const { b, score, rank } = neighbor
      const opposite = nearest.get(b) ?? []
      const peer = opposite.find(p => p.b === id)
      neighbor.mutual = !!peer
      if (rank > 3 || !peer || peer.rank > 3 || id > b) continue
      const key = edgeKey(id, b)
      if (known.has(key) || score < 0.57 || score >= 0.98999) continue
      const gap = Math.min(score - (list[3]?.score ?? 0.47), score - (opposite[3]?.score ?? 0.47))
      const x = corpus.all[id],
        y = corpus.all[b]
      if (sameForm(patterns.get(x.id)!, patterns.get(y.id)!, popularity)) continue
      if (score >= 0.65 && gap >= 0.006) {
        valid++
        connected.add(x.doc.id)
        connected.add(y.doc.id)
      }
      // Prefer a mutual outlier to accidental neighbors in dense clusters.
      const threshold = score >= 0.8 ? 0.018 : score >= 0.68 ? 0.048 : 0.105
      if (gap < threshold || score < 0.62 || (score < 0.68 && (rank !== 1 || peer.rank !== 1))) continue
      const different = !sharedPhrase(x.text, y.text)
      const strength = Math.min(22, Math.round((score - 0.5) * 28 + gap * 60)) + (different ? 4 : 0)
      cross.set(key, { a: id, b, kind: '语义', via: '语义近邻', strength, df: 0 })
    }
  }
  return { nearest, cross, excluded, valid, connected }
}
