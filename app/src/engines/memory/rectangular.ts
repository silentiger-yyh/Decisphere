import { setImmediate as pause } from 'node:timers/promises'
import { dot } from './contract.ts'
import type { Matrix } from './neighbors.ts'

type Hit = { id: number; similarity: number }
type Side = { term: string; ids: string[]; vector: Float32Array }
type Index = { keys: string[]; hits: Hit[][] }
export type CrossNeighbors = { left: Index; right: Index; pairs: number; computed: number }
export type CrossMemo = { previous?: CrossNeighbors; result?: CrossNeighbors }

// Whether a pair is eligible depends on the source only for singleton terms.
// A change to that source must invalidate its row even if the words did not change.
const identity = (v: Side) => JSON.stringify([v.term, v.ids.length === 1 ? v.ids[0] : null])
function prepare(keys: string[], opposite: string[], prior?: Index, oldPeers?: Index) {
  const positions = new Map(prior?.keys.map((k, i) => [k, i]))
  const peers = new Map(opposite.map((k, i) => [k, i]))
  const hits = keys.map(() => [] as Hit[])
  const added = new Set<number>(),
    dirty = new Set<number>(),
    stable: number[] = []
  for (const [i, key] of keys.entries()) {
    const old = positions.get(key)
    if (old === undefined || !prior || !oldPeers) {
      dirty.add(i)
      added.add(i)
      continue
    }
    for (const hit of prior.hits[old]) {
      const id = peers.get(oldPeers.keys[hit.id])
      if (id === undefined) {
        hits[i] = []
        dirty.add(i)
        break
      }
      hits[i].push({ id, similarity: hit.similarity })
    }
    if (!dirty.has(i)) stable.push(i)
  }
  return { keys, hits, added, dirty, stable }
}

function insert(hits: Hit[], id: number, similarity: number) {
  if (
    hits.length === 3 &&
    (hits[2].similarity > similarity || (hits[2].similarity === similarity && hits[2].id < id))
  )
    return
  let n = hits.length
  while (
    n > 0 &&
    (hits[n - 1].similarity < similarity || (hits[n - 1].similarity === similarity && hits[n - 1].id > id))
  )
    n--
  hits.splice(n, 0, { id, similarity })
  if (hits.length > 3) hits.pop()
}

// Keep exact top-three matches in each direction. Rebuild on removal only
// when one of the three neighbors was lost. The two rectangles are disjoint.
export async function roleNeighbors(
  q: Side[],
  c: Side[],
  matrix: Matrix,
  current: () => boolean,
  memo?: CrossMemo,
) {
  const prev = memo?.previous,
    Q = q.map(identity),
    C = c.map(identity)
  const a = prepare(Q, C, prev?.left, prev?.right),
    b = prepare(C, Q, prev?.right, prev?.left)
  let computed = 0,
    clock = performance.now()
  const rectangle = async (xs: number[], ys: number[]) => {
    for (let x = 0; x < xs.length; x += 192) {
      const left = xs.slice(x, x + 192)
      for (let y = 0; y < ys.length; y += 1024) {
        if (!current()) throw Error('已停止')
        const right = ys.slice(y, y + 1024)
        const scores = await matrix.compare(
          left.map(i => q[i].vector),
          right.map(j => c[j].vector),
        )
        if (scores.length !== left.length * right.length) throw Error('互补检索未完成')
        computed += scores.length
        for (let i = 0; i < left.length; i++)
          for (let j = 0; j < right.length; j++) {
            const raw = scores[i * right.length + j]
            if (!Number.isFinite(raw)) throw Error('互补相似度有误')
            if (raw < 0.5499) continue
            const u = left[i],
              v = right[j],
              p = q[u],
              r = c[v]
            if (p.ids.length === 1 && r.ids.length === 1 && p.ids[0] === r.ids[0]) continue
            const pushA =
              (a.dirty.has(u) || b.added.has(v)) &&
              (!a.hits[u][2] || a.hits[u][2].similarity <= raw + 0.0001)
            const pushB =
              (b.dirty.has(v) || a.added.has(u)) &&
              (!b.hits[v][2] || b.hits[v][2].similarity <= raw + 0.0001)
            if (!pushA && !pushB) continue
            const score =
              Math.round((matrix.refine ? Math.fround(dot(p.vector, r.vector)) : raw) * 100000) / 100000
            if (score < 0.55) continue
            if (pushA) insert(a.hits[u], v, score)
            if (pushB) insert(b.hits[v], u, score)
          }
        if (performance.now() - clock > 20) {
          await pause()
          clock = performance.now()
        }
      }
    }
  }
  await rectangle(
    [...a.dirty],
    C.map((_, i) => i),
  )
  await rectangle(a.stable, [...b.dirty])
  if (!current()) throw Error('已停止')
  const pairs = q.length * c.length
  if (computed !== pairs - a.stable.length * b.stable.length) throw Error('互补比较数与计划不符')
  const left = { keys: Q, hits: a.hits },
    right = { keys: C, hits: b.hits }
  if (memo) memo.result = { left, right, pairs, computed }
  return { forward: a.hits, reverse: b.hits }
}
