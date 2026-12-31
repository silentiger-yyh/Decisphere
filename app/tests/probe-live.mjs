import { cases } from './contrast-fixture.mjs'
import { asState, newDoc, makeProfile } from '../src/core/model.ts'
import { decide } from '../src/engines/decision/index.ts'
import { prepareResearch, validateBatch } from '../src/engines/cognition/synthesis.ts'
import { masked } from '../src/backend/ai/reading.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { Connections } from '../src/backend/ai/connections.ts'
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
// Optional manual smoke. No cross-list examples or desired labels in either
// input. Two unrelated ephemeral requests, one per side, synthetic only.
if (!process.argv.includes('--live')) throw Error('仅限独立授权的模拟资料测试')
const store = new Store(':memory:', false)
const sid = store.newSpace('武汉市', '模拟资料', true)
const hub = new Connections(store)
const provider = hub.forSpace(sid)
mkdirSync('test-results', { recursive: true })
try {
  const status = await provider.status()
  assert.equal(status.mode, 'chatgpt')
  assert(status.ready)
  for (let side = 0; side < 2; side++) {
    const file = 'test-results/blind-' + side + '.json'
    if (existsSync(file)) continue
    const ids = side === 0 ? [7, 2, 5, 0, 11, 4, 6, 3, 1, 9, 10, 8] : [10, 11, 3, 5, 6, 9, 7, 8, 1, 4, 0, 2]
    const docs = ids.map(i => newDoc({ text: cases[i][side], title: '虚构需求', date: '2026-10-01' }))
    const s = asState([makeProfile(), ...docs])
    const req = prepareResearch(s, decide(s, 1), [], [], [], masked, {
      phase: '通读',
      items: docs.map(doc => ({ doc, text: doc.text })),
    })
    assert.equal(req.slots.size, 12)
    const answer = await provider.infer({
      purpose: 'synthesis',
      input: req.input,
      schema: req.schema,
      expectedMode: 'chatgpt',
      signal: new AbortController().signal,
    })
    const verified = validateBatch(answer.body, req, s, '通读')
    const facets = verified.facets.map(f => ({ ...f, item: ids[Number(f.source.slice(1)) - 1] }))
    writeFileSync(
      file,
      JSON.stringify(
        { fixture: 'synthetic', side, model: answer.model, usage: answer.usage, facets },
        null,
        2,
      ),
    )
    console.log('side', side, 'verified facets', facets.length)
  }
} finally {
  hub.close()
  store.db.close()
}
