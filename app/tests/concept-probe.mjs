import { BgeChinese } from '../src/backend/adapters/bge.ts'
import { nearest } from '../src/engines/memory/neighbors.ts'
import { CpuMatrix } from '../src/backend/adapters/matrix.ts'
import { alignConcepts } from '../src/engines/cognition/discovery/affinity.ts'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { cases, distractors } from './contrast-fixture.mjs'
const b = new BgeChinese('.work/bge-small-zh-v1.5'),
  m = new CpuMatrix()
async function evaluate(cases, words) {
  const v = new Map()
  for (let j = 0; j < words.length; j += 24) {
    const block = words.slice(j, j + 24)
    const vectors = await b.encode(block, 'passage')
    for (const [i, word] of block.entries()) v.set(word, vectors[i])
  }
  const r = await nearest(
    v,
    m,
    undefined,
    () => {},
    () => true,
    8,
  )
  const links = alignConcepts(r)
  return cases.map(([a, b]) => {
    const i = r.hashes.indexOf(a),
      j = r.hashes.indexOf(b)
    const rank = (x, y) => r.ids.slice(x * 8, x * 8 + 8).indexOf(y) + 1
    const edge = links.find(t => (t.a === a && t.b === b) || (t.a === b && t.b === a))
    const count = key =>
      edge ? links.slice(0, links.indexOf(edge)).filter(t => t.a === key || t.b === key).length : 0
    return {
      a,
      b,
      rankA: rank(i, j) || null,
      rankB: rank(j, i) || null,
      proposed: !!edge,
      withinFirstTwo: !!edge && count(a) < 2 && count(b) < 2,
    }
  })
}
try {
  const four = [cases[0][0], '餐桌周边灯具摆放空间', '屋顶光伏发电量披露与复核', cases[0][1]]
  const replay = await evaluate([cases[0]], four.concat(distractors))
  assert(replay[0].proposed)
  const results = await evaluate(cases, cases.flat().concat(distractors))
  const report = {
    replay,
    illustrative: results.length,
    proposed: results.filter(r => r.proposed).length,
    competitive: results.filter(r => r.withinFirstTwo).length,
    distractors: distractors.length,
    results,
  }
  console.log(JSON.stringify({ ...report, results: results.filter(r => !r.proposed).map(t => t.a) }))
  mkdirSync('test-results', { recursive: true })
  writeFileSync('test-results/concept-probe.json', JSON.stringify(report, null, 2))
} finally {
  await b.close()
  await m.close()
}
