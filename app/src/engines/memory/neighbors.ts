import { setImmediate as yieldThread } from 'node:timers/promises'
import { dot } from './contract.ts'

export type Neighbors = {
  hashes: string[]
  width: number
  ids: Int32Array
  scores: Float32Array
}
export type Comparison = Neighbors & { pairs: number; computed: number }
export interface Matrix {
  // Optimized kernels may sum normalized products in a shape-dependent order.
  refine?: boolean
  // The right hand vectors are transposed once per tile.
  compare(left: Float32Array[], right: Float32Array[]): Promise<Float32Array>
  close?(): Promise<void>
}
export interface NeighborCache {
  read(space: string, encoder: string): Neighbors | undefined
  write(space: string, encoder: string, rows: Neighbors): void
}
export const scalar: Matrix = {
  async compare(x, y) {
    const values = new Float32Array(x.length * y.length)
    for (let i = 0; i < x.length; i++)
      for (let j = 0; j < y.length; j++) values[i * y.length + j] = dot(x[i], y[j])
    return values
  },
}
export const neighborWidth = 12
// Insertion order cannot break ties. Hash order is stable across imports and refreshes.
// Keep only a small sorted prefix per row. Never allocate the N by N score matrix.
function offer(rows: Neighbors, from: number, to: number, score: number) {
  const { ids, scores, width } = rows
  const first = from * width
  let i = first + width - 1
  if (ids[i] >= 0 && (scores[i] > score || (scores[i] === score && ids[i] < to))) return
  while (
    i > first &&
    (ids[i - 1] < 0 || scores[i - 1] < score || (scores[i - 1] === score && ids[i - 1] > to))
  ) {
    ids[i] = ids[i - 1]
    scores[i] = scores[i - 1]
    i--
  }
  ids[i] = to
  scores[i] = score
}
// If any retained neighbor disappeared, rebuild that row from scratch. Otherwise
// the previous exact top k remains exact within the unchanged subset. Each new or
// rebuilt row is compared to ALL other rows and new items also update old rows.
export async function nearest(
  points: Map<string, Float32Array>,
  matrix: Matrix,
  previous?: Neighbors,
  progress: (done: number, total: number) => void = () => {},
  current: () => boolean = () => true,
  width = neighborWidth,
): Promise<Comparison> {
  const hashes = [...points.keys()].sort(),
    n = hashes.length
  const rows: Comparison = {
    hashes,
    width,
    ids: new Int32Array(n * width).fill(-1),
    scores: new Float32Array(n * width),
    pairs: (n * (n - 1)) / 2,
    computed: 0,
  }
  const old = previous?.width === width ? previous : undefined
  const before = new Map(old?.hashes.map((h, i) => [h, i]))
  const after = new Map(hashes.map((h, i) => [h, i]))
  const rebuild: number[] = [],
    retained: number[] = []
  const added = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const pos = before.get(hashes[i])
    if (!old || pos === undefined) {
      rebuild.push(i)
      added[i] = 1
      continue
    }
    let lost = false
    for (let k = 0; k < width; k++) {
      const peer = old.ids[pos * width + k]
      if (peer < 0) break
      const target = after.get(old.hashes[peer])
      if (target === undefined) {
        lost = true
        break
      }
      rows.ids[i * width + k] = target
      rows.scores[i * width + k] = old.scores[pos * width + k]
    }
    if (lost) {
      rows.ids.fill(-1, i * width, (i + 1) * width)
      rows.scores.fill(0, i * width, (i + 1) * width)
      rebuild.push(i)
    } else retained.push(i)
  }
  const total = rows.pairs - (retained.length * (retained.length - 1)) / 2
  progress(0, total)
  const order = rebuild.concat(retained)
  const data = order.map(i => points.get(hashes[i])!)
  let last = performance.now()
  for (let a = 0; a < rebuild.length; a += 192) {
    const left = data.slice(a, Math.min(rebuild.length, a + 192))
    for (let b = a; b < n; b += 1024) {
      if (!current()) throw Error('本轮关联分析已失效')
      const right = data.slice(b, b + 1024)
      const scores = await matrix.compare(left, right)
      if (scores.length !== left.length * right.length) throw Error('比较结果长度有误')
      for (let i = 0; i < left.length; i++) {
        const u = order[a + i]
        for (let j = Math.max(0, a + i - b + 1); j < right.length; j++) {
          const v = order[b + j]
          const raw = scores[i * right.length + j]
          if (!Number.isFinite(raw)) throw Error('相似度有误')
          const both = !!added[u] || b + j < rebuild.length
          const leftEnd = (u + 1) * width - 1,
            rightEnd = (v + 1) * width - 1
          // Only refine possible top-k entries. A 0.0001 guard exceeds the
          // float32 accumulation error for the 512-dimensional unit vectors.
          // The scalar reduction order is identical for edits and a fresh run.
          const near =
            rows.ids[leftEnd] < 0 ||
            rows.scores[leftEnd] <= raw * 100000 + 10 ||
            (both && (rows.ids[rightEnd] < 0 || rows.scores[rightEnd] <= raw * 100000 + 10))
          if (near) {
            const score = Math.round((matrix.refine ? Math.fround(dot(left[i], right[j])) : raw) * 100000)
            offer(rows, u, v, score)
            if (both) offer(rows, v, u, score)
          }
          rows.computed++
        }
      }
      if (performance.now() - last > 20) {
        progress(rows.computed, total)
        await yieldThread()
        last = performance.now()
      }
    }
  }
  if (rows.computed !== total) throw Error('比较计数与计划不符')
  progress(total, total)
  return rows
}
