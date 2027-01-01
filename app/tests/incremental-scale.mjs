// Fixed artificial vectors isolate indexing work. No model quality or inference throughput claims.
import { CpuMatrix } from '../src/backend/adapters/matrix.ts'
import { DiscoveryIndex } from '../src/backend/application/discovery.ts'
import { normalize } from '../src/engines/memory/contract.ts'
import assert from 'node:assert/strict'
let encoded = 0
const vector = s => {
  let seed = Number(s.slice(2)) * 23 + (s.includes('问') ? 200000 : 40983)
  return normalize(
    Float32Array.from({ length: 64 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed * 2 ** -32 - 0.5
    }),
  )
}
const memory = {
  status: () => ({ model: 'fixed' }),
  conceptVectors: async terms => {
    encoded += terms.length
    return new Map(terms.map(k => [k, vector(k)]))
  },
}
let last
function same(a, b) {
  assert.deepEqual(a.hashes, b.hashes)
  let mismatchedIds = 0,
    mismatchedScores = 0,
    max = 0
  for (let i = 0; i < a.ids.length; i++) {
    if (a.ids[i] !== b.ids[i]) mismatchedIds++
    if (a.scores[i] !== b.scores[i]) {
      mismatchedScores++
      max = Math.max(max, Math.abs(a.scores[i] - b.scores[i]))
    }
  }
  console.log('parity', mismatchedIds, mismatchedScores, max)
  assert.equal(mismatchedIds, 0)
  assert.equal(mismatchedScores, 0)
  assert.deepEqual(a.complements, b.complements)
  assert.deepEqual(a.joint, b.joint)
}
const index = new DiscoveryIndex(new CpuMatrix(), {})
const list = Array.from({ length: 5000 }, (_, i) => i + 1)
async function go(action, list, space = 'A') {
  const terms = list.flatMap(i => ['概念' + i, '问题' + i])
  const rec = [
    {
      phase: '通读',
      facets: list.map(i => ({
        source: 's' + i,
        concept: '概念' + i,
        condition: '',
        probe: '问题' + i,
        quote: '概念' + i,
      })),
    },
  ]
  const t = performance.now()
  encoded = 0
  const sem = await index.compareConcepts(memory, terms, () => true, rec, space)
  const ms = Math.round(performance.now() - t)
  console.log(action, ms, encoded, sem.pairs, sem.computed, sem.joint.pairs, sem.work ?? '')
  if (action === 'cold') {
    assert.equal(sem.computed, 49995000)
    last = sem
  } else if (action === 'warm') {
    assert.equal(sem.work.computed, 0)
    same(last, sem)
  } else {
    assert.equal(encoded, action === 'remove' ? 0 : 2)
    assert(sem.work.computed < sem.work.pairs / 10)
    const full = await index.compareConcepts(memory, terms, () => true, rec)
    same(full, sem)
  }
  return sem
}
try {
  await go('cold', list)
  await go('warm', list)
  list.push(5001)
  await go('add', list)
  list[0] = 5500
  await go('edit', list)
  list.splice(4, 1)
  await go('remove', list)
} finally {
  await index.close()
}
