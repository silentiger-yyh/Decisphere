// Purely fictional regression corpus. No language-model answers or pre-built
// entities, links, observations, directions or household metrics are supplied.
import assert from 'node:assert/strict'
import { makeProfile, asState, newDoc } from '../src/core/model.ts'
import { ingest } from '../src/engines/cognition/intake.ts'
import { decide } from '../src/engines/decision/index.ts'
import { study } from '../src/engines/cognition/hypotheses/index.ts'
import { conditionalTrial } from '../src/engines/decision/conditional.ts'
import { present } from '../src/backend/views/hypotheses.ts'

const date = '2036-04-01'
let seed = 33317
const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32
const p = makeProfile('虚构群岛')
p.level = '小区'
p.metrics = []
const input = []
function add(text, id, options = {}) {
  input.push(newDoc({ text, date, id, title: '虚构资料 ' + id, origin: '独立原件' + id, ...options }))
}
for (let i = 0; i < 2000; i++) {
  const place = '小区：云屿' + String(i).padStart(4, '0') + '。'
  const x = i % 2,
    z = (i >> 1) % 2
  const y = (x === z ? 100 : 500) + Math.floor(random() * 10)
  const outlier = i % 37 === 0 ? 600 - y : y
  add(place + '初始浓度：' + (x * 40 + 10) + '标格。' + (i % 7 === 0 ? '有裂纹。' : '已清洁。'), 'a' + i)
  add(place + '调节角：' + (z * 30 + 6) + '弧格。', 'b' + i)
  add(place + '发光强度：' + outlier + '流明。', 'c' + i)
  add(
    place +
      '热量：' +
      Math.floor(random() * 400) +
      '焦耳。' +
      (i % 7 === 0 ? (i % 14 ? '振动。' : '没有振动。') : '检修完毕。'),
    'd' + i,
  )
}
for (let i = 0; i < 1000; i++) add('备档' + i + '。没有定位对象，图纸待补。', 'e' + i)
for (let i = 0; i < 500; i++) {
  const source = input[i * 4]
  add(source.text, 'm' + i, { origin: source.origin })
  add('已作废的虚构备忘' + i, 'g' + i, { inactiveAt: 1 })
}
for (let i = input.length - 1; i > 0; i--) {
  const j = Math.floor(random() * (i + 1))
  ;[input[i], input[j]] = [input[j], input[i]]
}
assert.equal(input.length, 10000)
const start = performance.now()
const { docs, entities } = ingest(asState([p]), input)
// Keep persisted synthetic keys stable between test processes.
const remap = new Map(entities.map(e => [e.id, 'synthetic_' + e.name]))
for (const e of entities) e.id = remap.get(e.id)
for (const d of docs) {
  d.targets = d.targets.map(id => remap.get(id))
  for (const c of d.claims) c.target = remap.get(c.target)
}
const s = asState([p, ...entities, ...docs])
const loaded = performance.now()
const d = decide(s, 1, { date })
const ready = performance.now()
const b = study(s, d)
const studied = performance.now()
const result = present(d, b)
const joint = b.models.find(
  t =>
    t.proposal.model.joint && t.proposal.outcome.metric.label === '发光强度' && t.vote.state === '支持复现',
)
const measures = { ingest: loaded - start, decide: ready - loaded, study: studied - ready }
console.log(
  '从原文发现联合条件 · 虚构资料',
  JSON.stringify({
    stats: b.stats,
    ms: measures,
    memory: process.memoryUsage().rss / 1048576,
    entries: result.total,
  }),
)
assert.equal(entities.length, 2000)
assert.equal(b.stats.train + b.stats.test, 3000)
assert.equal(b.stats.inactive, 500)
assert.equal(b.stats.terms, 1)
assert(b.stats.language.constant > 0)
assert.equal(b.stats.subjects, 2000)
assert.equal(b.stats.observations.observed, 8000)
assert(joint)
assert(joint.wins > joint.losses * 5 && joint.losses > 0)
assert(b.phrases.some(t => t.negative > 0 && t.across > 20 && t.vote.state === '支持复现'))
assert.equal(conditionalTrial(d, b.part, joint).rows.length, 0)
const score = conditionalTrial(d, b.part, joint, '越高越好')
assert.equal(score.rows.length, 2000)
const first = score.rows[0]
const peers = score.rows.filter(r => r.band === first.band && !r.row.unit.test && r.id !== first.id)
const points =
  (peers.reduce((n, r) => n + (r.row.y === first.row.y ? 0.5 : r.row.y < first.row.y ? 1 : 0), 0) * 100) /
  peers.length
assert.equal(first.points, points)
assert.equal(
  present(d, b, { key: joint.proposal.key, evidence: '反例' }).detail.evidence.total,
  joint.losses,
)
assert(!b.models.some(t => t.proposal.outcome.metric.label === '热量' && t.vote.state === '支持复现'))
console.log('万条测试通过 · 联合条件', joint.wins, joint.losses, joint.ties, '核对分数', points)
