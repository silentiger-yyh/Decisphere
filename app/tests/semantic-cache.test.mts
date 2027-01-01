import assert from 'node:assert/strict'
import test from 'node:test'
import { Store } from '../src/backend/persistence/storage.ts'
import { normalize } from '../src/engines/memory/contract.ts'
import { MemoryEngine } from '../src/engines/memory/index.ts'
import { SqliteMemory } from '../src/backend/adapters/sqlite-memory.ts'
import { SqliteNeighbors } from '../src/backend/adapters/sqlite-neighbors.ts'
import { scalar } from '../src/engines/memory/neighbors.ts'
import { DiscoveryIndex } from '../src/backend/application/discovery.ts'
import { concepts } from '../src/engines/cognition/discovery/recombine.ts'
import type { StoredBatch } from '../src/engines/cognition/discovery/reading.ts'

test('跨资料缓存 · 同分、增删、重排、单一来源变更与全量重建一致；撤销、空间和模型版本彼此隔离', async t => {
  const store = new Store(':memory:', false)
  const index = new DiscoveryIndex(scalar, new SqliteNeighbors(store.db))
  const encoder = {
    version: 'test-1',
    async encode(texts: string[]) {
      // Few distinct vectors deliberately create large tied neighborhoods.
      return texts.map(text => {
        const k = [...text].reduce((n, c) => n + c.charCodeAt(0), 0) % 8
        return normalize(Float32Array.from({ length: 9 }, (_, i) => (i === k ? 1 : 0.4)))
      })
    },
  }
  const memory = new MemoryEngine(new SqliteMemory(store.db), encoder)
  t.after(async () => {
    await index.close()
    await memory.close()
    store.db.close()
  })
  const spaces = ['甲', '乙', '丙'].map(v => store.newSpace('武汉市', '虚构' + v, true))
  let facets = Array.from({ length: 60 }, (_, i) => ({
    source: 's' + i,
    concept: '名称' + i,
    condition: '时间' + (i % 3),
    probe: '待查' + i,
    quote: '说明' + i,
  }))
  const run = async (space: string, current = () => true) => {
    const batch: StoredBatch = {
      id: 'read',
      phase: '通读',
      facets,
      keys: facets.map(f => f.source),
      date: '2026-10-02',
      usage: 0,
      result: { links: [], ideas: [], rejected: 0 },
    }
    const rows = await index.compareConcepts(memory, [...concepts([batch]).keys()], current, [batch], space)
    assert(rows)
    return rows
  }
  const [a, b, c] = spaces
  const first = await run(a)
  assert.equal(first.work.computed, first.work.pairs)
  assert.equal((await run(a)).work.computed, 0)
  assert.equal((await run(b)).work.encoded, first.work.terms)
  assert.equal((await run(a)).work.encoded, 0)
  await run(c)
  assert.equal((await run(b)).work.encoded, first.work.terms)
  encoder.version = 'test-2'
  assert.equal((await run(b)).work.encoded, first.work.terms)
  let count = 0
  await assert.rejects(
    run(b, () => ++count < 2),
    /停止/,
  )
  assert.equal((await run(b)).work.computed, 0)
  for (let step = 0; step < 16; step++) {
    const k = (step * 17) % facets.length
    const v = facets[k]
    if (step % 4 === 0) facets[k] = { ...v, source: v.source + 'a' }
    if (step % 4 === 1) facets[k] = { ...v, concept: facets[(k + 1) % facets.length].concept }
    if (step % 4 === 2) facets.splice(k, 1)
    if (step % 4 === 3) facets.push({ ...v, source: 'a' + step, probe: v.probe + '新' })
    facets = facets.reverse()
    const hot = await run(b),
      cold = await run('')
    assert.deepEqual(hot.ids, cold.ids)
    assert.deepEqual(hot.scores, cold.scores)
    assert.deepEqual(hot.complements, cold.complements)
    assert.deepEqual(hot.joint, cold.joint)
    assert.equal(hot.work.pairs, cold.work.pairs)
  }
  index.forget(b)
  const last = await run(b)
  assert.equal(last.work.encoded, last.work.terms)
})
