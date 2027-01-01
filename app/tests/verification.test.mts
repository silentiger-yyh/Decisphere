import test from 'node:test'
import assert from 'node:assert/strict'
import { asState, newDoc, newEntity, makeClaim, makeProfile, makeMetric } from '../src/core/model.ts'
import type { Metric, Entity } from '../src/core/model.ts'
import { decide } from '../src/engines/decision/index.ts'
import { utility } from '../src/core/engine.ts'
import { testReadings, breakEven } from '../src/engines/decision/verification.ts'
import { checkTrial, firstChecks } from '../src/backend/views/verification.ts'
import { example } from '../src/core/demo.ts'
import { apply } from '../src/core/model.ts'
const obs = (e: Entity, m: Metric, v: number) =>
  newDoc({
    title: '虚构' + e.name + m.label,
    text: '虚构' + e.name + m.label + v + m.unit,
    check: '已核实',
    nature: '事实',
    claims: [makeClaim(e.id, m, v)],
  })
function match() {
  const p = makeProfile(),
    a = newEntity('虚构甲', '房源'),
    b = newEntity('虚构乙', '房源')
  const [cost, noise, light] = ['cost', 'noise', 'light'].map(key => p.metrics.find(x => x.key === key)!)
  p.metrics = [cost, noise, light]
  cost.weight = 60
  noise.weight = 20
  light.weight = 20
  const s = asState([p, a, b, obs(a, cost, 300), obs(a, noise, 44), obs(a, light, 2.5), obs(b, cost, 300)])
  return { s, a, b, cost, noise, light }
}
test('核实价值 · 一项能排除，两项才可能改序，平局与领先严格分开', () => {
  const { s, b, noise, light } = match()
  const prior = JSON.stringify(s)
  const d = decide(s, 1)
  assert.deepEqual(
    d.result.rows.map(r => [r.lo, r.hi]),
    [
      [84, 84],
      [60, 100],
    ],
  )
  assert.equal(d.checks.length, 2)
  assert.equal(firstChecks(d).length, 1)
  assert.deepEqual(
    firstChecks(d)[0]
      .readings.map(c => c.metric.key)
      .sort(),
    ['light', 'noise'],
  )
  assert(d.checks.every(t => !t.task!.canChangeAlone && !t.task!.canSecureAlone))
  assert(d.checks.every(t => t.tag === '联合核实' && t.task?.target === 24 && t.task?.cutoff === 4))
  const run = (...values: number[]) =>
    testReadings(
      d.result,
      b.id,
      values.map((value, i) => ({ key: [noise.key, light.key][i], value })),
    )
  const full = run(35)
  assert.equal(full.row.lo, 80)
  assert.equal(full.remaining[0].target, 4)
  assert.equal(full.remaining[0].kind, '单项改序')
  assert.equal(run(42.5).remaining[0].target, 9)
  assert.equal(run(59).remaining[0].kind, '只能追平')
  assert.equal(run(60.5).remaining[0].kind, '缩小区间')
  assert(run(35, 1).next.exactTie)
  assert.equal(run(35, 1.01).next.leader?.entity.id, b.id)
  assert.equal(run(35, 5).row.lo, 100)
  assert.equal(JSON.stringify(s), prior)
  assert.throws(
    () => checkTrial(d, { id: b.id, revision: 0, entries: [{ key: noise.key, value: 33 }] }),
    /更新/,
  )
  assert.throws(() => run(-1), /读数/)
  assert.throws(
    () =>
      testReadings(d.result, b.id, [
        { key: noise.key, value: 30 },
        { key: noise.key, value: 32 },
      ]),
    /不同/,
  )
})
test('核实价值 · 预算能过关和价格能反超是两条不同的线', () => {
  const { s, b, cost, noise, light } = match()
  s.docs = s.docs.filter(d => d.claims[0].target !== b.id)
  cost.limit = 400
  s.docs.push(obs(b, noise, 35), obs(b, light, 5))
  const d = decide(s, 1)
  const item = firstChecks(d)[0]
  assert.equal(item.tag, '硬门槛')
  assert.match(item.explain, /400万/)
  assert.match(item.why, /低于约 340万/)
  const trial = (value: number) => testReadings(d.result, b.id, [{ key: cost.key, value }])
  assert.equal(trial(401).row.gate, '拦截')
  assert.equal(trial(400).row.gate, '通过')
  assert.notEqual(trial(400).next.leader?.entity.id, b.id)
  assert(trial(340).next.exactTie)
  assert.equal(trial(339).next.leader?.entity.id, b.id)
  cost.limit = 330
  assert.match(firstChecks(decide(s, 1))[0].why, /只要通过/)
  s.docs.push(obs(b, cost, 401))
  assert.equal(firstChecks(decide(s, 2)).length, 0)
})

test('核实价值 · 曲线反算、显式时间成本、稳健结果、无可比候选和待核门槛', () => {
  const { s, a, b, light, noise } = match()
  for (const m of [
    makeMetric('a', '正', '分', 5, 0, 10, { half: 4 }),
    makeMetric('b', '负', '分', 0, 5, 10, { half: 1 }),
  ]) {
    for (const pts of [0, 2, 5, 8, 10])
      assert(Math.abs(utility(m, breakEven(m, 0.1, pts)!) * 0.1 - pts) < 1e-6)
    assert.equal(breakEven(m, 0.1, 11), undefined)
  }
  light.verificationMinutes = 15
  noise.verificationMinutes = 50
  assert.equal(decide(s, 1).checks[0].c.metric.key, light.key)
  noise.limit = 50
  const d = decide(s, 1)
  assert.equal(d.checks[0].tag, '硬门槛')
  assert.equal(testReadings(d.result, b.id, [{ key: noise.key, value: 51 }]).row.gate, '拦截')
  s.docs.push(obs(b, noise, 51))
  assert(!decide(s, 2).checks.some(k => k.r.entity.id === b.id))
  s.docs = s.docs.filter(d => d.claims[0].target !== a.id)
  assert(!decide(s, 3).result.leader)
  assert(!decide(s, 3).checks.some(t => t.tag === '单项改序'))
})
test('核实价值 · 共同上级观测同时更新两个对象，不能把同一缺口当两次独立增益', () => {
  const { s, a, b, light } = match(),
    building = newEntity('虚构楼栋', '楼栋')
  a.parent = building.id
  b.parent = building.id
  s.entities.push(building)
  s.docs = s.docs.filter(d => d.claims[0].key !== light.key)
  const shared = obs(building, light, 3)
  shared.check = '待核实'
  shared.claims[0].tree = true
  s.docs.push(shared)
  const d = decide(s, 1, { mode: '核实' })
  const info = d.checks.filter(t => t.c.metric.key === light.key)
  assert.equal(info.length, 2)
  assert(info.every(t => t.tag === '共享证据'))
  const out = testReadings(d.result, a.id, [{ key: light.key, value: 4 }])
  assert.equal(out.shared[0].entity.id, b.id)
  assert(out.next.rows.every(r => r.cells.find(c => c.metric.key === light.key)?.val === 4))
  assert.equal(shared.claims[0].value, 3)
})
test('核实价值 · 冲突的两种解释分别改变门槛与领先者，不持久化假设', () => {
  const { first, changes } = example()
  const s = asState(changes.reduce(apply, first))
  const d = decide(s, 42)
  const { r, c } = d.checks[0]
  const run = (value: number) =>
    checkTrial(d, { id: r.entity.id, revision: 42, entries: [{ key: c.metric.key, value }] })
  assert.match(run(355).leader, /松引台/)
  assert.doesNotMatch(run(355).summary, /未舍入/)
  const below = run(385.96)
  const above = run(385.97)
  assert.equal(below.range, above.range)
  assert.match(below.leader, /松引台/)
  assert.match(above.leader, /竹笛湾/)
  assert.match(below.summary, /前两名下界相差约 0\.002 分，按未舍入分数排序/)
  assert.match(above.summary, /前两名下界相差不足 0\.001 分/)
  assert.equal(run(406).gate, '拦截')
  assert.match(run(406).leader, /竹笛湾/)
  assert.equal(c.flag, '冲突')
})

test('核实价值 · 只超过一位竞争者的上界时，不向三候选家庭保证领先', () => {
  const { s, a, b, light, noise, cost } = match(),
    house = newEntity('虚构楼栋', '楼栋'),
    third = newEntity('虚构丙', '房源')
  a.parent = house.id
  b.parent = house.id
  s.entities.push(house, third)
  const common = obs(house, light, 4)
  common.check = '待核实'
  common.claims[0].tree = true
  s.docs = [obs(a, cost, 300), obs(b, cost, 325), obs(third, cost, 325), obs(third, noise, 55), common]
  const d = decide(s, 1, { mode: '核实' })
  const v = d.checks.find(t => t.r.entity.id === a.id && t.c.metric.key === light.key)!
  assert.equal(v.tag, '联合核实')
  assert.equal(v.task?.canSecureAlone, false)
  assert.match(v.explain, /共享/)
  assert(v.task?.partners?.includes(noise.label))
  const only = testReadings(d.result, a.id, [{ key: light.key, value: 5 }])
  assert(!only.next.robust)
  const both = testReadings(d.result, a.id, [
    { key: light.key, value: 5 },
    { key: noise.key, value: 35 },
  ])
  assert(both.next.robust)
})

test('核实价值 · 另一个缺口是共享读数时，分别列出应守住的两个差额', () => {
  const { s, a, b, light, noise, cost } = match()
  const house = newEntity('虚构楼栋', '楼栋'),
    third = newEntity('虚构丙', '房源')
  noise.weight = 10
  light.weight = 30
  a.parent = b.parent = house.id
  s.entities.push(house, third)
  const common = obs(house, light, 4)
  common.check = '待核实'
  common.claims[0].tree = true
  s.docs = [obs(a, cost, 300), obs(b, cost, 301), obs(third, cost, 325), common]
  const d = decide(s, 1, { mode: '核实' })
  const checks = d.checks.filter(t => t.r.entity.id === a.id)
  assert.equal(checks.length, 2)
  for (const item of checks) {
    assert.equal(item.tag, '联合核实')
    assert.match(item.good, /虚构丙.*30 分/)
    assert.match(item.good, /虚构乙.*夜间噪声.*9\.6 分/)
  }
  const sound = checks.find(t => t.c.metric.key === noise.key)!
  assert(Math.abs(sound.task!.cutoff! - 9.6) < 1e-7)
  assert.match(sound.why, /夜间噪声须低于约 36\.2/)
  const partial = checkTrial(d, {
    id: a.id,
    revision: 1,
    entries: [
      { key: noise.key, value: 50 },
      { key: light.key, value: 5 },
    ],
  })
  assert.match(partial.summary, /虚构乙仍可能追平或反超/)
  assert(!partial.summary.includes('虚构丙'))
  const trial = (v: number) =>
    testReadings(d.result, a.id, [
      { key: noise.key, value: v },
      { key: light.key, value: 5 },
    ]).next
  // 35 points beat the third home's 30-point threshold. The second shares
  // all 30 light points, so noise still needs to contribute over 9.6.
  assert.deepEqual(
    trial(50).contenders.map(x => x.entity.id),
    [b.id],
  )
  assert(!trial(36.2).robust)
  assert(trial(36).robust)
  const onlyNoise = testReadings(d.result, a.id, [{ key: noise.key, value: 35 }]).next
  assert.deepEqual(
    onlyNoise.contenders.map(x => x.entity.id),
    [third.id],
  )
  s.entities = s.entities.filter(e => e.id !== third.id)
  s.docs = s.docs.filter(doc => doc.claims[0].target !== third.id)
  const pairOnly = decide(s, 2, { mode: '核实' })
  const reliable = testReadings(pairOnly.result, a.id, [{ key: noise.key, value: 35 }]).next
  assert(reliable.robust)
  assert.equal(reliable.contenders.length, 0)
})

test('核实价值 · 三套房的共享范围、分差和权重组合与独立手算相符', () => {
  const prices = [301, 325, 350, 375, 410]
  for (const mask of [0, 1, 2, 3])
    for (const weight of [10, 20, 30]) {
      for (const bp of prices)
        for (const cp of prices) {
          const { s, a, b, light, noise, cost } = match()
          const building = newEntity('虚构甲乙楼', '楼栋'),
            third = newEntity('虚构丙', '房源')
          s.entities.push(building, third)
          a.parent = b.parent = building.id
          noise.weight = weight
          light.weight = 40 - weight
          s.docs = [obs(a, cost, 300), obs(b, cost, bp), obs(third, cost, cp)]
          const metrics = [noise, light]
          metrics.forEach((m, i) => {
            if (!(mask & (1 << i))) return
            const upper = obs(building, m, m.ideal)
            upper.check = '待核实'
            upper.claims[0].tree = true
            s.docs.push(upper)
          })
          // Cost contributes 60 at 300 and declines by 0.4 per unit. For the
          // worst case, give B and C their ideal readings. An inherited value
          // contributes identically to A and B, even when it is still unknown.
          const d = decide(s, 1, { mode: '核实' })
          const rows = d.checks.filter(t => t.r.entity.id === a.id)
          const rivals = (x: number, y: number) => {
            const overC = (cp - 300) * 0.4 + x - weight + y - (40 - weight)
            const overB =
              (bp - 300) * 0.4 + (mask & 1 ? 0 : x - weight) + (mask & 2 ? 0 : y - (40 - weight))
            return [overB <= 1e-7 ? b.id : '', overC <= 1e-7 ? third.id : ''].filter(Boolean).sort()
          }
          const context = JSON.stringify({ mask, weight, bp, cp })
          assert.deepEqual(d.result.contenders.map(t => t.entity.id).sort(), rivals(0, 0), context)
          assert.equal(d.result.robust, rivals(0, 0).length === 0, context)
          for (const i of [0, 1]) {
            const m = metrics[i]
            const ideal = testReadings(d.result, a.id, [{ key: m.key, value: m.ideal }]).next
            const remaining = i === 0 ? rivals(weight, 0) : rivals(0, 40 - weight)
            assert.deepEqual(ideal.contenders.map(r => r.entity.id).sort(), remaining, context)
            assert.equal(ideal.robust, remaining.length === 0, context)
            const item = rows.find(t => t.c.metric.key === m.key)!
            if (!d.result.robust) assert.equal(item.task!.canSecureAlone, remaining.length === 0, context)
            if (item.tag === '联合核实') {
              const actual = testReadings(
                d.result,
                a.id,
                item.readings.map(c => ({ key: c.metric.key, value: c.metric.ideal })),
              ).next
              assert(actual.robust, context)
            }
          }
        }
    }
})
