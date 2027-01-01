import { scorePresentation } from '../src/backend/views/decision.ts'
import { rankReversals } from '../src/engines/decision/stability.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  asState,
  scenarioFor,
  makeClaim,
  makeMetric,
  makeProfile,
  newDoc,
  newEntity,
  type AiIdea,
  type State,
} from '../src/core/model.ts'
import { canonicalState, derivedKey, fieldFor, normUnit } from '../src/core/fields.ts'
import { decide } from '../src/engines/decision/index.ts'
import { localCounterexamples } from '../src/engines/cognition/counterexamples.ts'
import { estimate } from '../src/engines/decision/estimate.ts'
import { aiField } from '../src/core/topics.ts'

const date = '2033-03-14'
const higher = '越高越好',
  lower = '越低越好'
const cases = (count = 10) => {
  const profile = makeProfile('虚构群岛')
  profile.metrics = []
  const rows = Array.from({ length: count }, (_, i) => newEntity('虚构对象' + (i + 1), '房源'))
  const docs = rows.map((e, i) =>
    newDoc({ title: e.name, targets: [e.id], date, origin: '测试链' + i, text: e.name + '。' }),
  )
  return asState([profile, ...rows, ...docs])
}
type Direction = AiIdea['direction']
function add(
  s: State,
  label: string,
  unit: string,
  n: number,
  dir?: Direction | ((i: number) => Direction | undefined),
  start = 0,
  amount = (i: number) => i + 3,
) {
  for (let i = start; i < start + n; i++) {
    const doc = s.docs[i],
      value = amount(i),
      quote = label + ' ' + value + ' ' + unit
    doc.text += quote + '。'
    const field = fieldFor(label, unit, [])
    doc.claims.push(makeClaim(doc.targets[0], field, value, { quote, aiQuote: quote, ai: '新增' }))
    const direction = typeof dir === 'function' ? dir(i) : dir
    doc.ai ??= {
      model: '虚构',
      digest: '',
      summary: '',
      at: 0,
      ideas: [],
      tags: [],
      targets: [],
      omitted: 0,
      parts: 1,
    }
    if (direction) doc.ai.ideas.push({ label, unit, direction, quote, reason: '假设', question: '偏好吗' })
  }
}
const run = (s: State) => decide(s, 3, { date })
const axes = (s: State) =>
  run(s)
    .scope.metrics.map(m => m.key)
    .sort()
const scores = (s: State) => run(s).result.rows.map(r => [r.entity.id, r.lo, r.hi])

test('试算范围 · 覆盖按在比较的对象统计，稀疏值留作核对，缺项不分摊给别的指标', () => {
  const s = cases()
  add(s, '材料耐磨裕量', '次', 10, higher)
  add(s, '表面磨损率', '%', 7, lower)
  const base = run(s)
  assert.equal(base.scope.metrics.length, 1)
  assert.equal(base.scope.comparison?.kind, '全组')
  const sparse = base.candidates.find(c => c.metric.label === '表面磨损率')!
  assert.deepEqual(sparse.coverage, { observed: 7, total: 10, conflicts: 0, minimum: 0.8 })
  assert.match(sparse.hold, /覆盖/)
  const old = scores(s)
  delete s.docs[0].claims[1].ai
  delete s.docs[0].claims[1].aiQuote
  s.docs[0].claims[1].extraction = '原句'
  assert.deepEqual(scores(s), old)
  add(s, '表面磨损率', '%', 1, lower, 7)
  const next = run(s)
  assert.deepEqual(
    next.scope.metrics.map(m => m.weight),
    [1, 1],
  )
  const row = next.result.rows.find(r => r.entity.id === s.docs[9].targets[0])!
  assert.equal(row.hi - row.lo, 50)
  assert.notEqual(next.scope.comparison?.version, base.scope.comparison?.version)
  s.docs[7].inactiveAt = 1
  assert.equal(axes(s).length, 1)
  assert.equal(run(s).official.weight, 0)
  assert.deepEqual(s.profile.metrics, [])
})

test('局部对照 · 没有全组可比项时不混合两个不相交的子集，不给未参与者定名次', () => {
  const s = cases(9)
  add(s, '排队时长', '分钟', 4)
  add(s, '返工耗时', '小时', 3, lower, 4)
  const d = run(s)
  assert.equal(d.scope.comparison?.kind, '局部')
  assert.equal(d.scope.comparison?.covered, 4)
  assert.equal(d.scope.metrics.length, 1)
  assert.match(d.title, /局部/)
  assert.equal(d.result.ready.length, 4)
  assert.match(d.candidates.find(c => c.metric.label === '返工耗时')!.hold, /另一组/)
  assert.equal(decide(s, 3, { date, mode: '核实' }).result.ready.length, 0)
})

test('方向来源 · 待调查、方向相反、单链转发或仅有量纲时不猜偏好', () => {
  for (const dir of [
    undefined,
    (i: number) => (i === 0 ? ('先调查' as const) : higher),
    (i: number) => (i === 2 ? lower : higher),
    (i: number) => (i === 1 ? lower : undefined),
  ]) {
    const s = cases(4)
    add(s, '装置余量', '米', 4, dir)
    assert.equal(axes(s).length, 0)
    assert.equal(run(s).candidates[0].direction, '先调查')
  }
  const s = cases(4)
  add(s, '表面阻力', '牛', 4, lower)
  assert.equal(axes(s).length, 1)
  const same = structuredClone(s)
  for (const d of same.docs) d.origin = '同一底稿'
  assert.equal(axes(same).length, 0)
  for (const d of s.docs) d.ai!.ideas[0].quote = '。'
  assert.equal(axes(s).length, 0)
})

test('字段语义 · 识别与偏好表分离，改名不能混淆属性、时点、卧室和预算', () => {
  for (const [label, u, key] of [
    ['登记竣工年份', '年', 'builtYear'],
    ['平台户型', '室', 'layoutRooms'],
    ['卧室数', '间', 'bedrooms'],
    ['可用独立卧室', '间', 'bed'],
    ['建面', 'm²', 'area'],
    ['挂牌总价', '万元', 'quote'],
    ['落地价', '万元', 'cost'],
  ]) {
    const a = aiField(label, u, []),
      b = aiField(label, u, makeProfile().metrics)
    assert.equal(a.key, key)
    assert.deepEqual(a, b)
  }
  assert.equal(normUnit('元/㎡'), '元/㎡')
  const s = cases(3)
  add(s, '建面', '㎡', 3)
  add(s, '竣工年份', '年', 3, higher, 0, i => 2040 - i)
  add(s, '户型', '室', 3, higher)
  assert.deepEqual(axes(s), ['area'])
  const before = scores(s)
  const key = derivedKey('建面', '㎡')
  for (const d of s.docs) Object.assign(d.claims[0], { key, label: '建面' })
  assert.deepEqual(scores(s), before)
  assert.equal(s.docs[0].claims[0].key, key)
  s.profile.ignored = [key]
  assert.equal(canonicalState(s), s)
  assert.equal(axes(s).length, 0)
})

test('报价有独立依据才试算，不能充当成本，与单价、全成本不重复计权', () => {
  const s = cases(5)
  add(s, '挂牌价格', '万', 5, lower)
  add(s, '建筑面积', '㎡', 5)
  add(s, '每平方米单价', '元/㎡', 5, lower)
  assert.deepEqual(axes(s), ['area', 'quote'])
  assert.match(run(s).reason, /报价/)
  const older = decide(s, 3, { date: '2033-07-10' })
  assert.ok(!older.scope.metrics.some(m => m.key === 'quote'))
  const explicit = makeMetric('cost', '购置总成本', '万', 2, 30, 0, { limit: 12, levels: ['房源'] })
  const gate = decide(s, 3, { date, scenario: { metrics: [explicit] } })
  assert.equal(gate.trial, false)
  assert.equal(gate.result.ready.length, 0)
  assert.ok(gate.result.rows.every(r => r.cells[0].val === null))
  add(s, '总成本', '万', 5, lower, 0, i => i + 8)
  assert.deepEqual(axes(s), ['area', 'cost'])
  const no = cases(4)
  add(no, '开价', '万', 4)
  assert.deepEqual(axes(no), [])
})

test('明确偏好、硬门槛、零权重和已停用规则优先，估计入口不能跳过', () => {
  const s = cases(6)
  add(s, '建面', '㎡', 6, '先调查')
  assert.equal(axes(s).length, 0)
  s.profile.metrics = [makeMetric('area', '建筑面积', '㎡', 3, 9, 7, { levels: ['房源'] })]
  assert.equal(run(s).result.leader!.entity.id, s.docs[0].targets[0])
  assert.equal(run(s).trial, false)
  const blank = decide(s, 4, { date, scenario: { metrics: [] } })
  assert.equal(blank.result.weight, 0)
  s.profile.metrics[0].enabled = false
  for (const doc of s.docs) doc.ai!.ideas = []
  assert.equal(run(s).trial, false)
  assert.equal(estimate(s, date, '房源', true).result.weight, 0)
})

test('稳定性 · 固定端点权重交点与实际重算吻合，移出非领先极值后的换位可复验', () => {
  const s = cases(4)
  add(s, '材料余量', '米', 4, higher, 0, i => [7, 5, 0, 10][i])
  add(s, '弹性裕量', '牛', 4, higher, 0, i => [7, 10, 4, 1][i])
  const current = run(s)
  const band = current.sensitivity!.bands.find(b => b.label === '材料余量')!
  assert.equal(current.result.leader!.entity.id, s.docs[1].targets[0])
  assert.ok(Math.abs(band.upper!.share - 0.625) < 1e-7)
  assert.equal(band.upper!.id, s.docs[0].targets[0])
  const weight = (x: number) =>
    decide(s, 1, {
      mode: '探索',
      date,
      scenario: {
        metrics: current.result.metrics.map(m => ({ ...m, weight: m.key === band.key ? x : 1 - x })),
      },
    }).result
  assert.ok(weight(band.upper!.share).tie)
  assert.equal(weight(band.upper!.share + 0.001).leader!.entity.id, band.upper!.id)
  const flip = current.sensitivity!.flips[0]
  assert.equal(flip.removed, s.docs[2].targets[0])
  s.docs[2].inactiveAt = 1
  const other = run(s)
  assert.ok(Math.abs(flip.score - other.result.leader!.lo) < 1e-7)
  assert.equal(flip.leader, other.result.leader!.entity.id)
  assert.equal(current.sensitivity!.flips.length, 1)
})

test('局部反例 · 不预设字段名，同日、同值、反向差异触发，不传播到权重', () => {
  const s = cases(6)
  add(s, '设备容积', '升', 6, higher, 0, i => [8, 5, 3, 7, 4, 1][i])
  add(s, '工作时长', '小时', 6, higher, 0, i => [6, 6, 3, 7, 4, 1][i])
  const base = scores(s)
  add(s, '进料口径', '米', 2, higher, 0, i => i + 1)
  const probe = (x: State) => {
    const d = run(x)
    return localCounterexamples(d.result, d.candidates)
  }
  const links = probe(s)
  assert.equal(links.length, 1)
  assert.match(links[0].title, /工作时长相同.+进料口径/)
  assert.equal(links[0].anchors.length, 4)
  assert.deepEqual(scores(s), base)
  for (const a of links[0].anchors)
    assert.equal(s.docs.find(d => d.id === a.doc)!.text.slice(a.start, a.end), a.quote)
  const different = structuredClone(s)
  different.docs[1].date = '2033-03-13'
  assert.deepEqual(probe(different), [])
  s.docs[0].origin = s.docs[1].origin
  assert.deepEqual(probe(s), [])
})

test('大集合换序计数与逐对复核相同，排除前后任一口径的并列', () => {
  const rows = Array.from({ length: 257 }, (_, i) => ({
    before: (i * 7) % 19,
    after: ((i * 13) % 23) + (i % 2) * 1e-10,
  }))
  let expected = 0
  for (const l of rows)
    for (const r of rows) if (l.before - r.before > 1e-7 && r.after - l.after > 1e-7) expected++
  assert.equal(rankReversals(rows), expected)
  assert.equal(rankReversals(rows.reverse()), expected)
  assert.equal(
    rankReversals([
      { before: 1, after: 0 },
      { before: 1, after: 1 },
    ]),
    0,
  )
})

test('展示也保留语义 · 单项显示范围，挂牌不叫成本，没有门槛时不能显示为过关', () => {
  const s = cases()
  add(s, '材料耐磨裕量', '次', 10, higher)
  const a = scorePresentation(run(s))
  assert.equal(a.scoreLabel, '单项分')
  assert.equal(a.valueLabel, '材料耐磨裕量')
  assert.equal(a.gateText, '未设硬门槛')
  assert.match(a.note, /端点/)
  add(s, '挂牌价', '万', 10, lower)
  const q = scorePresentation(run(s))
  assert.equal(q.valueLabel, '挂牌价')
  assert.equal(q.scoreLabel, '试算分')
  assert.doesNotMatch(q.caption, /偏好/)
  const cost = makeProfile().metrics.find(c => c.key === 'cost')!
  const restricted = decide(s, 3, {
    mode: '探索',
    date,
    scenario: { ...scenarioFor(s.profile), metrics: [{ ...cost, limit: 510, weight: 1 }] },
  })
  const t = scorePresentation(restricted)
  assert.equal(t.valueLabel, '总成本')
  assert.match(t.gateText, /10 个门槛待核/)
})

test('通用试算 · 多字段、两种方向、顺序扰动和端点移除与独立枚举一致', () => {
  let seed = 8472361
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const fields = [
    ['储液余量', '升', higher],
    ['轴向偏移', '毫米', lower],
    ['离线稳定性', '分', higher],
    ['负载偏差', '克', lower],
    ['线圈耐用度', '次', higher],
  ] as const
  function near(actual: number, expected: number) {
    assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' / ' + expected)
  }
  for (let trial = 0; trial < 36; trial++) {
    const count = 8 + Math.floor(random() * 40),
      size = 2 + (trial % 4)
    const s = cases(count),
      keys = fields.slice(0, size)
    const samples = s.docs.map(doc => ({
      id: doc.targets[0],
      values: keys.map(() => 1 + Math.floor(random() * 5555)),
    }))
    keys.forEach(([name, unit, dir], j) => add(s, name, unit, count, dir, 0, i => samples[i].values[j]))
    add(s, '密封余量', '分', 2, higher)
    // Derive utilities directly from the generated matrix. Do not call any
    // engine scoring, endpoint, or rank-reversal helper for the reference.
    const reference = (data: typeof samples) => {
      const columns = keys.map(([, , dir], j) => {
        const values = data.map(row => row.values[j])
        return { lo: Math.min(...values), hi: Math.max(...values), dir }
      })
      return data.map(row => {
        const fractions = columns.map(
          ({ lo, hi, dir }, j) => (dir === higher ? row.values[j] - lo : hi - row.values[j]) / (hi - lo),
        )
        return { id: row.id, fractions, score: (100 * fractions.reduce((a, b) => a + b, 0)) / size }
      })
    }
    const expected = reference(samples),
      byId = new Map(expected.map(r => [r.id, r]))
    const d = run(s),
      reversed = run({ ...s, docs: [...s.docs].reverse(), entities: [...s.entities].reverse() })
    assert.equal(d.scope.metrics.length, size)
    assert.ok(!d.scope.metrics.some(m => m.label === '密封余量'))
    for (const result of [d.result, reversed.result]) {
      assert.equal(result.ready.length, count)
      for (const row of result.ready) {
        const score = byId.get(row.entity.id)!.score
        near(row.lo, score)
        near(row.hi, score)
      }
    }
    if (d.result.tie) continue
    const leader = d.result.leader!.entity.id
    assert.ok(d.sensitivity)
    for (const band of d.sensitivity.bands) {
      const j = keys.findIndex(([name]) => name === band.label)
      assert.ok(j >= 0)
      for (const point of [band.lower, band.upper])
        if (point) {
          const share = point.share
          const weighted = (row: (typeof expected)[number]) =>
            row.fractions.reduce((a, b, i) => a + b * (i === j ? share : (1 - share) / (size - 1)), 0)
          const best = Math.max(...expected.map(weighted))
          near(weighted(byId.get(leader)!), best)
          near(weighted(byId.get(point.id)!), best)
        }
    }
    for (const remove of samples) {
      if (remove.id === leader) continue
      const next = reference(samples.filter(x => x !== remove))
      let flips = 0
      for (const [i, row] of next.entries())
        for (const other of next.slice(i + 1)) {
          const before = byId.get(row.id)!.score - byId.get(other.id)!.score,
            after = row.score - other.score
          if (Math.abs(before) > 1e-7 && Math.abs(after) > 1e-7 && before * after < 0) flips++
        }
      const actual: { inversions: number; score: number } | undefined = d.sensitivity.endpoints.find(
        e => e.removed === remove.id,
      )
      assert.equal(actual?.inversions ?? 0, flips)
      if (actual) near(actual.score, Math.max(...next.map(r => r.score)))
    }
  }
})

test('时间量的方向需要明确的出行依据，截断动词和非行程过程不会被当作通勤', () => {
  for (const label of ['到账周期', '到的回放长度', '去除气泡', '到期余量', '去重周期', '到达偏移']) {
    const s = cases(5)
    add(s, label, '分钟', 5)
    assert.equal(run(s).candidates[0].direction, '先调查', label)
    assert.equal(axes(s).length, 0, label)
  }
  for (const label of ['早高峰到织云中心', '到换乘站', '地铁去弦月', '周末到纤石实验室', '返家用时']) {
    const s = cases(5)
    add(s, label, '分钟', 5)
    assert.equal(run(s).candidates[0].direction, lower, label)
  }
})
