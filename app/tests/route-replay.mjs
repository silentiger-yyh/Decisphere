import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { newDoc, day } from '../src/core/model.ts'
import { cases, distractors } from './contrast-fixture.mjs'
import { groupSources } from '../src/core/engine.ts'
import { roster } from '../src/engines/cognition/discovery/reading.ts'
import { collectSegments } from '../src/engines/cognition/discovery/corpus.ts'
import { complementMatches } from '../src/engines/cognition/discovery/complements.ts'
import { comparePerspectives } from '../src/engines/cognition/discovery/perspectives.ts'
import { concepts, recombine } from '../src/engines/cognition/discovery/recombine.ts'
import { nearest } from '../src/engines/memory/neighbors.ts'
import { CpuMatrix } from '../src/backend/adapters/matrix.ts'
import { BgeChinese } from '../src/backend/adapters/bge.ts'
// Replay the actual routing code with disjoint first-pass pages. No correct
// answer flags, labels or original grouping are part of an embedding.
const files = [0, 1].map(i => JSON.parse(readFileSync('tests/fixtures/blind-' + i + '.json', 'utf8')))
const raw = files.map(({ facets }, side) =>
  [...new Set(facets.map(t => t.item))].map(i => ({
    text: cases[i][side],
    data: facets.filter(t => t.item === i),
  })),
)
const pairedNoise = process.argv.includes('--near')
const builtNoise = Array.from({ length: distractors.length }, (_, i) => {
  const t = distractors[i]
  if (!pairedNoise) return { text: t, data: [{ concept: t, condition: '', probe: '', quote: t }] }
  const places = ['东侧', '西侧', '南向', '北侧', '顶层', '沿街', '低层', '大门', '地下', '侧巷']
  const x = places[(i * 3) % 10]
  const neighbors = [
    '老人夜间独自出行',
    '停车场涨水',
    '接孩子后买菜',
    '末班车晚点',
    '换乘下雨',
    '轮椅推车经过',
    '早高峰用电',
    '送学后上班',
    '大货车经过',
    '货梯维修',
    '视频信号忽强忽弱',
    '家有易醒的老人',
    '托管老师请假',
    '商铺装修',
    '门诊楼搬迁',
    '网络拥堵',
    '斜坡封路',
  ]
  const y = neighbors[i % neighbors.length]
  const quote = x + t + '，' + y + '时的实际影响有待确认。'
  return {
    text: quote,
    data: [{ concept: t, quote, condition: y, probe: y + '与' + t.slice(0, -2) + '是否冲突' }],
  }
})
const batches = raw.concat(Array.from({ length: 25 }, (_, i) => builtNoise.slice(12 * i, 12 * i + 12)))
const makeDoc = (text, i) => newDoc({ text, title: '合成材料', id: 's' + i, date: '2026-10-01' })
const docs = batches.flat().map(({ text }, i) => makeDoc(text, i))
const list = roster(collectSegments(docs, groupSources(docs).group, day()), s => s)
const keys = new Map([...list.units.values()].map(u => [u.text, u.id]))
const m = new CpuMatrix()
const model = new BgeChinese('.work/bge-small-zh-v1.5')
const evaluate = async method => {
  const records = batches.map(items => ({
    phase: '通读',
    result: { links: [], ideas: [], rejected: 0 },
    keys: items.map(d => keys.get(d.text)),
    facets: items.flatMap(d =>
      d.data.map(({ concept, probe, quote, condition }) => {
        return {
          source: keys.get(d.text),
          quote: method === '原文' ? d.text : quote,
          concept: method === '原文' ? d.text : concept,
          probe: method === '互补检索' ? probe : '',
          condition: method === '原文' ? '' : condition,
        }
      }),
    ),
  }))
  const idx = concepts(records)
  const points = new Map(),
    terms = [...idx.keys()]
  for (let i = 0; i < terms.length; i += 24) {
    const chunk = terms.slice(i, i + 24)
    const vectors = await model.encode(chunk, 'passage')
    for (let j = 0; j < chunk.length; j++) points.set(chunk[j], vectors[j])
  }
  const semantic = await nearest(
    points,
    m,
    undefined,
    () => {},
    () => true,
    8,
  )
  semantic.complements = await complementMatches(records, points, m, () => true)
  semantic.joint = await comparePerspectives(records, points, m, () => true)
  const r = recombine(list, undefined, records, idx, semantic)
  const results = cases.map(([x, y]) => {
    const a = keys.get(x),
      b = keys.get(y)
    const why = r.routes.find(t => t.ids.includes(a) && t.ids.includes(b))?.why
    const meet = r.batches.some(t => t.items.some(e => e.id === a) && t.items.some(e => e.id === b))
    return { x, y, why: why ?? '', meet }
  })
  return {
    method,
    matched: results.filter(r => r.why && r.why !== '交错抽查').length,
    seen: results.filter(r => r.meet).length,
    comparisons: semantic.pairs,
    groups: r.routes.length,
    reviewBatches: r.batches.length,
    results,
  }
}
try {
  const report = []
  assert.equal(list.units.size, 324)
  for (const name of ['原文', '概念与条件', '互补检索']) {
    const r = await evaluate(name)
    console.log(
      name,
      r.matched,
      r.seen,
      r.reviewBatches,
      r.results.filter(t => !t.meet).map(t => t.x),
    )
    report.push(r)
  }
  // This guards a small, fixed synthetic challenge. It is not a precision estimate.
  assert(report[2].matched >= 11 && report[2].matched > report[0].matched)
  assert(report[2].seen >= report[2].matched)
  assert(report[2].reviewBatches <= 14)
  writeFileSync(
    'test-results/route-replay' + (pairedNoise ? '-hard' : '') + '.json',
    JSON.stringify(report, null, 2),
  )
} finally {
  await m.close()
  await model.close()
}
