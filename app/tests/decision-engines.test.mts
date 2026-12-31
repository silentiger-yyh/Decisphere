import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { asState, newDoc, makeProfile, toItems, validate, day, commute } from '../src/core/model.ts'
import type { State, Evidence } from '../src/core/model.ts'
import { ingest } from '../src/engines/cognition/intake.ts'
import { relations } from '../src/engines/cognition/relations.ts'
import { decide, dependence, auditCell } from '../src/engines/decision/index.ts'
import { example } from '../src/core/demo.ts'

function empty() {
  const s = asState([makeProfile()])
  s.profile.metrics.forEach(m => (m.weight = 0))
  return s
}
const batch = (s: State, docs: Evidence[]) => {
  const result = ingest(s, docs)
  s.docs.push(...result.docs)
  s.entities.push(...result.entities)
  validate(toItems(s))
  return s
}
function fixture() {
  const records = JSON.parse(readFileSync('../推演资料/来稿流水.json', 'utf8'))
  return batch(
    empty(),
    records.map((t: any) =>
      newDoc({ title: t.ref, id: t.ref, text: t.text, origin: t.origin, source: t.source }),
    ),
  )
}
test('1,200 条来稿从零到候选，再到跨资料反例、来源撤回、指标权重与版本重算', () => {
  const s = fixture(),
    d = decide(s, 1)
  assert.equal(d.basis, '探索试算')
  assert.equal(d.official.leader, undefined)
  assert.equal(d.scope.metrics.length, 4)
  assert.equal(d.result.leader.entity.name, '竹笛湾 3 栋 601')
  assert.equal(d.result.leader.lo, 75)
  assert.equal(d.result.leader.hi, 75)
  const night = d.candidates.find(x => x.metric.label.includes('夜间站口'))!
  assert.equal(night.disputes, 1)
  assert.equal(d.result.rows.find(r => r.entity.name.startsWith('汀石里二期'))!.gaps.length, 1)
  const ld = d.result.leader
  const first = ld.cells.find(c => c.metric.label.includes('砾园路'))!
  assert.deepEqual(first.used[0].claim.samples, [29, 33, 30])
  assert.equal(first.val, 30)
  assert.equal(auditCell(first).references[0].doc, 'E34')
  assert.equal(dependence(d, ld.entity.id).find(x => x.doc === 'E34')!.after, '50–75')
  const linked = relations(s, d.result, d.candidates).find(f => f.type === '时段核对')
  assert.deepEqual(
    linked?.anchors.map(a => a.doc),
    ['E25', 'E37', 'E56'],
  )
  assert(!s.docs.find(x => x.id === 'E15')!.targets.length)
  for (const c of d.candidates)
    for (const a of c.examples) assert(s.docs.find(v => v.id === a.doc)!.text.includes(a.quote))
  assert.equal(s.profile.metrics.filter(m => m.weight).length, 0)
  s.docs.find(x => x.id === 'E41')!.date = day(-5)
  const changed = decide(s, 2)
  assert.equal(changed.candidates.find(c => c.metric.key === night.metric.key)!.changes, 1)
  assert.equal(
    changed.result.rows
      .find(r => r.entity.name.startsWith('汀石里二期'))!
      .cells.find(t => t.metric.key === night.metric.key)!.val,
    7,
  )
  s.docs.find(x => x.id === 'E57')!.inactiveAt = Date.now()
  const gone = decide(s, 3)
  assert.equal(
    gone.result.rows
      .find(r => r.entity.name.startsWith('汀石里二期'))!
      .cells.find(t => t.metric.key === night.metric.key)!.val,
    20,
  )
  assert(gone.candidates.every(c => !c.examples.some(x => x.doc === 'E57')))
})
test('新概念、未知单位与方向、同源冒充、分期和门牌歧义', () => {
  const s = batch(
    empty(),
    [
      '星棠湾 2 栋 701，雨棚排队时间 16 分钟，热舒适度：14PMV。',
      '翠堤苑 6 栋 302，雨棚排队时间 4 分钟，热舒适度：25PMV。',
      '翠堤苑 6 栋 302 和 402，购置总成本 309 万。',
    ].map((text, i) => newDoc({ text, title: '记录' + i })),
  )
  const d = decide(s, 1)
  assert.equal(d.result.leader.entity.name, '翠堤苑 6 栋 302')
  assert.equal(d.result.leader.lo, 100)
  assert.equal(d.candidates.find(x => x.metric.label === '热舒适度')?.direction, '先调查')
  assert.equal(s.docs[2].claims.length, 0)
  assert.equal(d.scope.metrics.length, 1)
  s.docs.forEach(v => (v.origin = '同一个广告'))
  const repeated = decide(s, 2)
  assert.equal(repeated.scope.metrics.length, 0)
  assert.equal(repeated.result.leader, undefined)
})
test('双地点偏好、硬约束、试算隔离、手动核实、过期和恢复', () => {
  const s = empty()
  const x = commute('甲', '南实验楼', 80, 50),
    y = commute('乙', '北实验楼', 20, 50)
  s.profile.metrics.push(x, y)
  batch(
    s,
    [
      '新叶湾 3 栋 701，南实验楼 20 分钟，北实验楼 48 分钟。',
      '朗新苑 7 栋 506，南实验楼 38 分钟，北实验楼 21 分钟。',
    ].map(text => newDoc({ text, title: '上班' })),
  )
  assert.equal(decide(s, 1).basis, '待核初判')
  for (const doc of s.docs) doc.claims.forEach(c => (c.check = '已核实'))
  const current = decide(s, 2)
  assert.equal(current.basis, '核实结果')
  assert.match(current.title, /新叶湾/)
  const temp = decide(s, 2, {
    scenario: {
      metrics: [
        { ...x, weight: 20 },
        { ...y, weight: 80 },
      ],
    },
  })
  assert.match(temp.title, /朗新苑/)
  assert.equal(x.weight, 80)
  y.limit = 45
  assert.equal(decide(s, 3).result.rows.find(v => v.entity.name.startsWith('新叶'))!.gate, '拦截')
  s.docs[1].date = day(-121)
  s.docs[1].inactiveAt = Date.now()
  delete s.docs[1].inactiveAt
  assert.equal(decide(s, 4).result.leader, undefined)
})
test('反转临界点独立代入所有分值，硬门槛与其余相对权重不变', async () => {
  const { apply } = await import('../src/core/model.ts')
  const { first, changes } = example()
  const state = asState(changes.reduce((s, c) => apply(s, c), first))
  const d = decide(state, 3)
  const [left, right] = d.result.ready
  const { crossover } = await import('../src/core/engine.ts')
  const pivot = crossover(left, right).find(t => t.metric.key === 'cost')!
  assert.equal((pivot.share * 100).toFixed(2), '45.08')
  const total = (row: typeof left, w: number) =>
    row.cells.reduce(
      (sum, c) =>
        sum + (c.score || 0) * (c.metric.key === 'cost' ? w : (c.weight * (1 - w)) / (1 - pivot.current)),
      0,
    )
  assert.ok(Math.abs(total(left, pivot.share) - total(right, pivot.share)) < 1e-8)
  for (const step of [-0.001, 0.001]) {
    const test = pivot.share + step
    const metrics = state.profile.metrics.map(m =>
      m.key === 'cost' ? { ...m, weight: (75 * test) / (1 - test) } : m,
    )
    const after = decide(state, 3, { scenario: { metrics } })
    assert.equal(after.result.leader.entity.id, (step < 0 ? left : right).entity.id)
    assert.deepEqual(
      after.result.rows.map(r => [r.entity.id, r.gate]).sort(),
      d.result.rows.map(r => [r.entity.id, r.gate]).sort(),
    )
  }
})
