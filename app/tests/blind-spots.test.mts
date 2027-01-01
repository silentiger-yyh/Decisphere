import test from 'node:test'
import assert from 'node:assert/strict'
import { asState, day, makeClaim, makeMetric, makeProfile, newDoc, newEntity } from '../src/core/model.ts'
import { decide } from '../src/engines/decision/index.ts'
import { blindSpots } from '../src/engines/decision/blind-spots.ts'

test('认知盲区只描述现有资料，区分没有风险标注、条件假设与相反线索，撤回后重新出现', () => {
  const p = makeProfile(),
    district = newEntity('虚构星湾', '板块'),
    a = newEntity('虚构甲', '房源', district.id),
    b = newEntity('虚构乙', '房源'),
    road = newEntity('虚构路', '道路')
  const m = makeMetric('walk', '步行', '分钟', 0, 40, 50, { limit: 35, maxAge: 15 })
  p.metrics = [m]
  const edge = { from: a.id, to: road.id, verb: '经过', polarity: '利好' as const, condition: '', note: '' }
  const d = newDoc({
    title: '单日检查',
    text: '虚构甲步行15分钟',
    check: '已核实',
    targets: [a.id],
    claims: [makeClaim(a.id, m, 15)],
    edges: [edge],
  })
  const e = newDoc({ title: '过期', date: day(-19), check: '已核实', claims: [makeClaim(b.id, m, 9)] })
  const f = newDoc({
    title: '假设',
    targets: [a.id],
    edges: [{ ...edge, polarity: '风险', condition: road.id }],
  })
  const s = asState([
    p,
    district,
    a,
    b,
    road,
    d,
    e,
    f,
    newDoc({ date: '' }),
    newDoc({ until: day(-1), date: day(-2) }),
  ])
  const report = () => blindSpots(decide(s, 1))
  const first = report()
  assert.equal(first.rows[0].id, b.id)
  assert.equal(first.undated, 1)
  assert.equal(first.expired, 1)
  assert.equal(first.unknown, 1)
  assert.equal(first.metrics[0].expired, 1)
  assert.equal(first.metrics[0].firm, 1)
  const item = () => report().rows.find(r => r.id === a.id)!
  assert.equal(item().risk, 0)
  assert(item().gaps.some(g => g.includes('仅有利好')))
  const risk = newDoc({
    title: '独立记录',
    date: day(-1),
    text: '虚构甲现场步行15分钟，雨天有积水。',
    check: '已核实',
    edges: [{ ...edge, polarity: '风险' }],
    claims: [makeClaim(a.id, m, 15)],
  })
  s.docs.push(risk)
  assert.equal(item().risk, 1)
  assert.deepEqual(item().gaps, [])
  risk.inactiveAt = Date.now()
  assert.equal(item().risk, 0)
  assert.match(item().gaps.join(''), /一条来源链/)
  assert.deepEqual(blindSpots(decide(asState([p]), 1)).rows, [])
})
