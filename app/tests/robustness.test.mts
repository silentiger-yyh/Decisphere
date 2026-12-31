import test from 'node:test'
import assert from 'node:assert/strict'
import {
  apply,
  asState,
  day,
  makeProfile,
  makeMetric,
  makeClaim,
  newDoc,
  newEntity,
  scenarioFor,
} from '../src/core/model.ts'
import { example } from '../src/core/demo.ts'
import { analyze, claimCheck, utility, utilityFormula, passes } from '../src/core/engine.ts'
import {
  branches,
  minimalRelaxations,
  trialLimits,
  dependencyChecks,
  exchange,
  jointStudy,
  optionsFor,
  pairAcross,
  paired,
  worlds,
} from '../src/core/robustness.ts'

test('没有候选通过时保留不互相支配的门槛方案，不混合不同单位和未知项', () => {
  const p = makeProfile()
  const cost = makeMetric('cost', '总额', '万', 300, 500, 80, { limit: 400 })
  const area = makeMetric('area', '面积', '㎡', 130, 50, 20, { limit: 100 })
  p.metrics = [cost, area]
  const data = [
    [420, 100],
    [425, 95],
    [410, 98],
    [410, 98],
    [399, 94],
    [402, 0],
  ]
  const homes = data.map((_, i) => newEntity('选择' + i, '房源'))
  const docs = data.map(([v, w], i) =>
    newDoc({
      title: '核实' + i,
      check: '已核实',
      claims: [makeClaim(homes[i].id, cost, v), ...(w ? [makeClaim(homes[i].id, area, w)] : [])],
    }),
  )
  const s = asState([p, ...homes, ...docs])
  const frontier = minimalRelaxations(analyze(s))
  assert.equal(frontier.length, 3)
  assert.deepEqual(frontier.flatMap(f => f.rows.map(r => r.entity.name)).sort(), [
    '选择0',
    '选择2',
    '选择3',
    '选择4',
  ])
  const f = frontier.find(f => f.changes.length === 2)!
  assert.equal(f.rows.length, 2)
  const base = scenarioFor(p),
    trial = trialLimits(base, f)
  assert.deepEqual(
    trial.metrics.map(m => m.limit),
    [410, 98],
  )
  assert.deepEqual(
    base.metrics.map(m => m.limit),
    [400, 100],
  )
  assert.equal(analyze(s, trial).ready.length, 2)
  assert(!minimalRelaxations(analyze(s, trial)).length)
})
test('50 分参照改变边际取舍，两段端点相接，方向、截断、硬限制均保持', () => {
  const m = makeMetric('x', '路程', '分钟', 20, 60, 30, { half: 45, limit: 50 })
  assert.deepEqual(
    [0, 20, 45, 60, 80].map(x => utility(m, x)),
    [100, 100, 50, 0, 0],
  )
  assert.equal(utility(m, 30) - utility(m, 40), 20)
  assert(Math.abs(utility(m, 45) - utility(m, 55) - 100 / 3) < 1e-8)
  assert(!passes(m, 55))
  assert.equal(utilityFormula(m, 30), '50 + 50 × (45 − 30) ÷ (45 − 20)')
  const n = makeMetric('y', '可用面积', '㎡', 120, 80, 20, { half: 90 })
  assert.equal(utility(n, 85), 25)
  assert.equal(utility(n, 105), 75)
  assert.equal(exchange(m, n, 10, 10), null)
  assert.equal(exchange(m, n, 10, 10, 45, 80), null)
  const plan = exchange(m, n, 10, 10, 30, 80)!
  assert(Math.abs(plan.first * 20 - plan.second * 50) < 1e-7)
  assert(Math.abs(plan.first + plan.second - 50) < 1e-7)
})
function caseStudy() {
  const p = makeProfile()
  const score = makeMetric('value', '观测', '分', 100, 0, 100)
  p.metrics = [score]
  const x = newEntity('甲', '房源'),
    y = newEntity('乙', '房源'),
    plan = newEntity('共用开关', '规划')
  const a = newDoc({
    title: '已核实现状',
    text: '甲 75 乙 73',
    check: '已核实',
    claims: [makeClaim(x.id, score, 75), makeClaim(y.id, score, 73)],
  })
  const b = newDoc({
    title: '共同测算',
    text: '甲 83 乙 81',
    nature: '推断',
    check: '已核实',
    claims: [
      makeClaim(x.id, score, 83, { condition: plan.id }),
      makeClaim(y.id, score, 81, { condition: plan.id }),
    ],
  })
  return { s: asState([p, x, y, a, b, plan]), x, y, plan, a, b, score }
}
test('共同条件变化，不能用不同未来的 75 与 81 伪造反转', () => {
  const { s, x, y, plan } = caseStudy()
  const states = worlds(s, {}, [plan.id])
  assert.equal(states.length, 2)
  assert.deepEqual(
    states.map(t => t.a.ready.map(r => r.lo)),
    [
      [75, 73],
      [83, 81],
    ],
  )
  const g = pairAcross(states, x.id, y.id)
  assert.equal(g.low!.min, 2)
  assert.equal(g.high!.max, 2)
  const joint = jointStudy(states)
  assert.equal(joint.fixedWinner?.entity.id, x.id)
  assert.equal(joint.always.find(z => z.entity.id === y.id)?.upper, 2)
})
test('共用的未知值可在同一指标中抵消，独立缺失不能', () => {
  const { s, x, y } = caseStudy()
  const shared = newEntity('共同小区', '小区')
  x.parent = shared.id
  y.parent = shared.id
  s.entities.push(shared)
  const m = makeMetric('distance', '距离', '米', 0, 500, 100)
  s.profile.metrics.push(m)
  let [r, t] = analyze(s).ready
  assert.equal(paired(r, t).min, -49)
  s.docs.push(newDoc({ title: '共用代表点', claims: [makeClaim(shared.id, m, 220, { tree: true })] }))
  ;[r, t] = analyze(s).ready
  assert.equal(paired(r, t).min, 1)
  assert.equal(paired(r, t).max, 1)
})
test('一项在最坏情景的分差更小，即使它在现状非首选', () => {
  const { s, x, y, plan, a, b } = caseStudy()
  a.claims[0].value = 81
  a.claims[1].value = 81.5
  b.claims[0].value = 83.5
  b.claims[1].value = 81.5
  const j = jointStudy(worlds(s, {}, [plan.id]))
  assert.equal(j.states[0].a.leader!.entity.id, y.id)
  assert.equal(j.best!.entity.id, x.id)
  assert.equal(j.best!.upper, 0.5)
  assert.equal(j.always[1].upper, 2)
  assert.equal(j.fixedWinner, undefined)
})
test('失去资格的情景不以平均分冲抵', () => {
  const { s, x, y, plan, score } = caseStudy()
  score.limit = 75
  const states = worlds(s, {}, [plan.id])
  const study = jointStudy(states)
  assert.equal(study.always.length, 1)
  assert.equal(study.always[0].entity.id, x.id)
  assert.equal(study.outcomes.find(t => t.entity.id === y.id)!.upper, null)
  assert.equal(pairAcross(states, x.id, y.id).complete, false)
})
test('资料单项核实、单项性质、整体否定和过期快照', () => {
  const { s, x, y, a, score } = caseStudy()
  a.check = '待核实'
  a.claims[0].check = '已核实'
  assert.equal(analyze(s).examine(x, score).val, 75)
  assert.equal(analyze(s).examine(y, score).val, null)
  a.claims[0].nature = '传闻'
  assert.equal(analyze(s).examine(x, score).val, null)
  a.check = '已否定'
  assert.equal(claimCheck(a, a.claims[0]), '已否定')
  score.latest = true
  a.check = '已核实'
  a.claims[0].nature = '事实'
  a.claims[0].observedOn = day(-6)
  s.docs.push(
    newDoc({
      title: '更新后已失效',
      date: day(-2),
      check: '已核实',
      until: day(-1),
      claims: [makeClaim(x.id, score, 70)],
    }),
  )
  assert.equal(analyze(s).examine(x, score).val, null)
  assert.equal(analyze(s).examine(x, score).flag, '过期')
})
test('冲突分支确定下一步核实的价值，不覆盖真实资料', () => {
  const { first, changes } = example()
  const s = asState(changes.reduce(apply, first))
  const a = analyze(s)
  const t = a.tasks[0],
    v = branches(s, a, t.r, t.c)
  assert.match(v.find(q => q.value === 355)!.leader!.entity.name, /松引台/)
  assert.match(v.find(q => q.value === 406)!.leader!.entity.name, /竹笛湾/)
  assert.equal(v.find(q => q.value === 406)!.next.gate, '拦截')
  assert.equal(analyze(s).tasks[0].c.flag, '冲突')
  assert(dependencyChecks(s, a).audits.some(t => t.flip))
  const options = optionsFor(s, {})
  assert.equal(options.length, 2)
  assert.equal(
    worlds(
      s,
      {},
      options.map(o => o.id),
    ).length,
    4,
  )
})
test('取舍校准保持组内总权重及两项边际效用相等', () => {
  const m = makeMetric('a', '购置成本', '万', 300, 400, 20),
    n = makeMetric('b', '时间', '分钟', 20, 60, 25)
  const result = exchange(m, n, 20, 15)!
  assert(Math.abs((result.first * 20) / 100 - (result.second * 15) / 40) < 1e-9)
  assert.equal(result.first + result.second, 45)
  assert.equal(exchange(m, n, 101, 15), null)
  assert.equal(exchange(m, n, 0, 15), null)
})
