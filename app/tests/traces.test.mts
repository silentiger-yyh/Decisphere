import test from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../src/backend/persistence/storage.ts'
import { planImpact, routes, reverseConditions } from '../src/core/traces.ts'
import { analyze } from '../src/core/engine.ts'
import {
  newDoc,
  newEntity,
  makeMetric,
  makeProfile,
  makeClaim,
  day,
  asState,
  apply,
} from '../src/core/model.ts'
import type { Entity, Edge } from '../src/core/model.ts'
import { example } from '../src/core/demo.ts'

const edge = (a: Entity, b: Entity): Edge => ({
  from: a.id,
  to: b.id,
  condition: '',
  verb: '涉及',
  polarity: '相关',
  note: '',
})
test('关系链有环、有重复、存在撤回时间时，双向取最短路径且不凭邻近给分', () => {
  const p = makeProfile()
  const road = newEntity('道路', '道路'),
    b = newEntity('站点', '交通'),
    c = newEntity('门', '其他'),
    h = newEntity('家', '房源')
  const source = newDoc({
    title: '关系',
    edges: [edge(road, b), edge(b, c), edge(c, road), edge(c, h), edge(c, h)],
  })
  const old = newDoc({ title: '失效说法', edges: [edge(road, h)], until: day(-1) })
  const s = asState([p, road, b, c, h, source, old])
  const a = analyze(s)
  const result = routes(a, road.id)
  assert.equal(result.paths.length, 3)
  assert(!result.limited)
  assert.deepEqual(
    result.paths[2].steps.map(x => x.to),
    [b.id, c.id, h.id],
  )
  assert.deepEqual(
    routes(a, h.id, true)
      .paths.find(t => t.end === road)!
      .steps.map(x => x.from),
    [road.id, b.id, c.id],
  )
  assert.equal(a.ready.length, 0)
  assert.equal(planImpact(a, road.id).changed, 0)
})
test('同一条件只对有明确适用范围且已核实的观测生效，回查能定位上级', () => {
  const p = makeProfile()
  const m = makeMetric('walk', '进门耗时', '分钟', 0, 30, 1, { limit: 15 })
  p.metrics = [m]
  const gate = newEntity('侧门延时', '规划'),
    b = newEntity('A 栋', '楼栋'),
    h = newEntity('1', '房源', b.id),
    k = newEntity('2', '房源')
  const doc = newDoc({
    title: '普通路线',
    check: '已核实',
    claims: [makeClaim(b.id, m, 20, { tree: true }), makeClaim(k.id, m, 11)],
  })
  const guess = newDoc({
    title: '条件路线',
    nature: '推断',
    check: '已核实',
    claims: [makeClaim(b.id, m, 5, { condition: gate.id })],
  })
  const s = asState([p, gate, b, h, k, doc, guess])
  assert.equal(planImpact(analyze(s), gate.id).effects.length, 0)
  guess.claims[0].tree = true
  const a = analyze(s)
  assert.deepEqual(reverseConditions(a, h.id), [gate.id])
  const u = planImpact(a, gate.id)
  assert.equal(a.leader?.entity.id, k.id)
  assert.equal(u.after.leader?.entity.id, h.id)
  assert.deepEqual(
    u.effects[0].cells[0].via.map(e => e.id),
    [b.id, h.id],
  )
  assert.equal(planImpact(u.after, gate.id).after.firstKey, a.firstKey)
  guess.check = '待核实'
  assert.equal(planImpact(analyze(s), gate.id).after.leader?.entity.id, k.id)
})
test('虚构东门规划改变晚归门槛与首选，撤去后精确恢复', () => {
  const { first, changes } = example()
  const s = asState(changes.reduce((t, c) => apply(t, c), first))
  const a = analyze(s)
  const plan = s.entities.find(e => e.name === '东门延时开放')!
  const v = planImpact(a, plan.id)
  assert.equal(v.changed, 1)
  assert.equal(v.effects[0].before.gate, '拦截')
  assert.equal(v.effects[0].after.gate, '通过')
  assert.match(v.after.headline!, /汀石里/)
  assert.deepEqual(
    planImpact(v.after, plan.id).after.ready.map(r => r.match),
    a.ready.map(r => r.match),
  )
})
test('本地版本中直接引用能区分新增、无关改动、解除和恢复，不跨空间', () => {
  const db = new Store(':memory:', false)
  const id = db.newSpace('武汉市', '历史核验')
  const other = db.newSpace('宜昌市', '独立')
  const k = newEntity('规划', '规划')
  const d = newDoc({ title: '原帖', text: '待核', targets: [k.id] })
  db.save(id, 1, { title: '引用', put: [k, d] })
  db.save(id, 2, { title: '无关', put: [newEntity('测试')] })
  db.save(id, 3, { title: '移除引用', put: [{ ...d, targets: [] }] })
  db.restore(id, 4, 2)
  assert.deepEqual(
    db.references(id, k.id).map(x => [x.rev, x.to, x.docs, x.removed]),
    [
      [5, 5, 1, false],
      [4, 4, 0, true],
      [2, 3, 1, false],
    ],
  )
  assert.equal(db.references(other, k.id).length, 0)
  db.db.close()
})
