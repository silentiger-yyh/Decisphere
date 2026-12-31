import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { analyze, utility, crossover, relationImpact, passes } from '../src/core/engine.ts'
import {
  day,
  makeProfile,
  newDoc,
  newEntity,
  makeClaim,
  makeMetric,
  asState,
  apply,
  validate,
  commute,
  toItems,
  itemSchema,
} from '../src/core/model.ts'
import type { Metric, Claim, Entity, Evidence } from '../src/core/model.ts'
import { example } from '../src/core/demo.ts'
import { discover, measurements, importRows, parseRows } from '../src/core/extract.ts'
import { mine } from '../src/core/mining.ts'
import { distance, atPosition, decisionScene, relationScene, geoscene } from '../src/core/geometry.ts'
const seed = () => {
  const { first, changes } = example()
  return asState(changes.reduce(apply, first))
}
function fixture() {
  const p = makeProfile()
  const cost = makeMetric('cost', '购置总成本', '万', 300, 500, 30, {
    limit: 400,
    maxAge: 60,
    latest: true,
  })
  const walk = commute('甲', '光谷', 70, 45, { key: 'm1', ideal: 15, worst: 65 })
  p.metrics = [cost, walk]
  const a = newEntity('竹笛湾', '小区')
  const b = newEntity('3 号楼', '楼栋', a.id)
  const c = newEntity('9 号楼', '楼栋', a.id)
  const h = newEntity('601', '房源', b.id),
    k = newEntity('904', '房源', c.id)
  const plan = newEntity('快速线', '规划')
  const s = asState([p, a, b, c, h, k, plan])
  function add(
    node: Entity,
    m: Metric,
    value: number,
    extra: Partial<Evidence> = {},
    claim: Partial<Claim> = {},
  ) {
    const d = newDoc({
      title: m.label + value,
      text: '原始观测 ' + node.name + ' ' + value + ' ' + m.unit,
      source: '一手材料',
      check: '已核实',
      claims: [makeClaim(node.id, m, value, claim)],
      targets: [node.id],
      ...extra,
    })
    s.docs.push(d)
    return d
  }
  const row = (key = h.id) => analyze(s).rows.find(r => r.entity.id === key)!
  return { p, s, a, b, c, h, k, plan, walk, cost, add, row }
}
test('锚点单调，硬限制比较原始值，边界允许等号', () => {
  const { cost } = fixture()
  assert.equal(utility(cost, 350), 75)
  assert.equal(utility(cost, 100), 100)
  assert.equal(utility(cost, 520), 0)
  assert(passes(cost, 400))
  assert(!passes(cost, 400.001))
  const more = makeMetric('area', '面积', '㎡', 120, 70, 8, { limit: 89 })
  assert.equal(utility(more, 90), 40)
  assert(!passes(more, 88))
  assert(passes(more, 89))
})
test('没有证据时保留完整区间，不制造推荐', () => {
  const { s, row } = fixture()
  assert.equal(analyze(s).leader, undefined)
  assert.equal(row().match, '0–100')
  assert.equal(row().coverage, 0)
  assert.equal(row().gate, '待核')
  s.profile.metrics.forEach(m => {
    m.weight = 0
    m.limit = null
  })
  assert.equal(row().match, '—')
  assert.equal(row().verdict, '未设指标')
})
test('已核实的证据给出可复算贡献，跨楼栋不传递', () => {
  const { s, h, k, b, cost, walk, add, row } = fixture()
  add(h, cost, 350)
  add(b, walk, 30, {}, { tree: true })
  assert.equal(row().lo, 71.5)
  assert.equal(row().cells[0].lo, 22.5)
  assert.equal(row().verdict, '可比较')
  assert.equal(row(k.id).cells[1].flag, '缺失')
  add(k, cost, 408)
  assert.equal(row(k.id).gate, '拦截')
  assert.equal(analyze(s).leader?.entity.id, h.id)
})
test('只有明确选择下级适用的观测能跨层，户型价格不许传播', () => {
  const { b, cost, walk, add, row, s } = fixture()
  add(b, walk, 28)
  assert.equal(row().cells[1].val, null)
  add(b, cost, 288, {}, { tree: true })
  assert.throws(() => validate(toItems(s)), /下级对象/)
})
test('同一来源和转载不增加支持链数，撤回覆盖整链', () => {
  const { s, h, cost, add } = fixture()
  const doc = add(h, cost, 340, { origin: 'A' })
  add(h, cost, 340, { source: '二手', origin: 'A', text: '同一份报价的转述，数字没有变化。' })
  add(h, cost, 340, { text: '同一份报价的转述，数字没有变化。' })
  const a = analyze(s)
  assert.equal(a.members.size, 1)
  assert.equal(a.examine(h, cost).count, 1)
  assert.equal(analyze(s, { muted: [doc.id] }).examine(h, cost).val, null)
})
test('覆盖、采信和可信信号分开计算', () => {
  const { h, cost, add, row } = fixture()
  add(h, cost, 380, { check: '待核实' })
  assert.equal(row().coverage, 50)
  assert.equal(row().firm, 0)
  assert.equal(row().signal, '未证实')
  add(h, cost, 380, { text: '独立复核总成本三百八十万' })
  assert.equal(row().cells[0].val, 380)
  assert.equal(row().cells[0].count, 1)
})
test('新旧快照、生效日、复核期和同日冲突', () => {
  const { s, h, cost, add, row } = fixture()
  add(h, cost, 399, { date: day(-5) })
  add(h, cost, 405, { date: day(-1) })
  assert.equal(row().cells[0].val, 405)
  assert.equal(analyze(s, { asOf: day(-2) }).examine(h, cost).val, 399)
  const newest = add(h, cost, 388, { check: '待核实' })
  assert.equal(row().cells[0].flag, '冲突')
  newest.check = '已否定'
  assert.equal(row().cells[0].val, 405)
  add(h, cost, 397, { date: day(-1) })
  assert.equal(row().cells[0].gate, '待核')
  assert.equal(analyze(s, { asOf: day(100) }).examine(h, cost).flag, '过期')
})
test('主观体验授权和传闻隔离', () => {
  const { h, cost, add, row } = fixture()
  for (const nature of ['传闻', '推断', '观点', '体验'] as const) add(h, cost, 390, { nature })
  assert.equal(row().cells[0].val, null)
  cost.personal = true
  assert.equal(row().cells[0].val, 390)
  assert.equal(row().cells[0].used.length, 1)
})
test('规划只影响明确的目标与推演，不改变现状', () => {
  const { s, h, k, a, walk, plan, add } = fixture()
  add(a, walk, 52, {}, { tree: true })
  add(h, walk, 27, { nature: '推断' }, { condition: plan.id })
  const before = analyze(s),
    after = analyze(s, { plans: [plan.id] })
  assert.equal(before.examine(h, walk).val, 52)
  assert.equal(after.examine(h, walk).val, 27)
  assert.equal(after.examine(h, walk).flag, '假设')
  assert.equal(after.examine(k, walk).val, 52)
  assert.equal(analyze(s).examine(h, walk).val, 52)
  assert(relationImpact(s, before, plan.id).has(h.id))
})
test('缺失软项不重归一化，缺失硬项不进入排名', () => {
  const { s, h, k, cost, walk, add, row } = fixture()
  walk.limit = null
  add(h, cost, 350)
  add(k, walk, 20)
  assert.equal(row().lo, 22.5)
  assert.equal(row().hi, 92.5)
  assert.equal(row(k.id).rank, 0)
  assert.equal(analyze(s).contenders.length, 1)
})
test('反事实试算与手算相符、不会覆盖样例', () => {
  const s = seed()
  validate(toItems(s).map(i => itemSchema.parse(i)))
  const a = analyze(s)
  assert.equal(a.leader?.entity.name, '竹笛湾 · 601')
  assert.equal(a.leader?.match, '73.7')
  assert.equal(a.visible.length, 5)
  assert.equal(a.ready.length, 2)
  assert.equal(a.tasks[0].r.entity.name, '松引台 · 803')
  assert.equal(a.tasks[0].c.flag, '冲突')
  assert.equal(a.rows.filter(r => r.paused).length, 1)
  assert.equal(analyze(s, s.scenarios[1]).leader?.entity.name, '汀石里 · 902')
  assert.equal(analyze(s, s.scenarios[0]).ready.length, 3)
  assert.equal(s.profile.metrics[0].limit, 400)
})
test('反转所需份额在公式给出的两边有不同赢家', () => {
  const s = seed(),
    a = analyze(s)
  const [r, t] = a.ready
  for (const target of crossover(r, t)) {
    const rest = a.weight - target.metric.weight
    function gap(share: number) {
      const metrics = s.profile.metrics.map(m =>
        m.key === target.metric.key ? { ...m, weight: (share * rest) / (1 - share) } : m,
      )
      const test = analyze(s, { metrics })
      return test.assess(r.entity).lo - test.assess(t.entity).lo
    }
    assert(Math.abs(gap(target.share)) < 1e-7)
    assert(gap(target.share - 0.00001) * gap(target.share + 0.00001) < 0)
  }
})
test('从零扫描 1200 条碎片，不依赖预置候选对象或标签', () => {
  const s = asState([makeProfile()])
  s.profile.metrics = []
  const rows = JSON.parse(fs.readFileSync('../推演资料/来稿流水.json', 'utf8'))
  const batch = importRows(rows, s)
  s.docs = batch.docs
  const result = mine(s)
  assert.equal(s.docs.length, 1200)
  assert.equal(s.entities.length, 0)
  for (const word of ['汀石里', '竹笛湾', '栖砚庭']) assert(result.mentions.some(x => x.name === word))
  const a = result.patterns.find(p => p.label === '到小舟巷工作室')!
  assert.equal(a.min, 32)
  assert.equal(a.max, 40)
  assert.equal(a.hits.length, 3)
  assert.equal(analyze(s).leader, undefined)
  assert(s.docs.every(d => d.check === '待核实'))
  validate(toItems(s).map(d => itemSchema.parse(d)))
})
test('单位统一，挂牌价不直接当总成本，提取未内置观测', () => {
  const s = makeProfile()
  const vals = measurements(
    '挂牌 345 万，购置总成本 3610000 元，3室2厅，98 ㎡，夜间噪声 42 dB，电梯等候 26 秒。',
    s.metrics,
    'a',
  )
  assert.deepEqual(
    vals.map(v => v.value),
    [345, 361, 3, 98, 42, 26],
  )
  assert.equal(vals.at(-1)?.label, '电梯等候')
  assert(!measurements('挂牌价 345 万', s.metrics, 'a').some(c => c.key === 'cost'))
  assert.equal(measurements('如果开通，夜间噪声约35分贝', s.metrics, 'a').length, 0)
})
test('任意指标只提议不暗中打分', () => {
  const { s, add, h, k } = fixture()
  const delay = makeMetric('lift', '高峰等梯', '秒', 15, 100, 5)
  add(h, delay, 16)
  add(k, delay, 67)
  assert.equal(discover(s)[0].range, '16–67秒')
  assert(!analyze(s).metrics.some(c => c.key === 'lift'))
})
test('CSV 引号与换行、城市隔离、数值字段、默认不采信', () => {
  const s = asState([makeProfile()])
  const data =
    '城市,小区,楼栋,房源,来源,日期,内容,购置总成本(万),面积(㎡)\r\n武汉,武汉家园,新楼,602,一手,' +
    day() +
    ',"这里,\n有换行",388,110\r\n长沙,旧居,一栋,503,一手,,不相关,299,90'
  const rows = parseRows(data, 'csv')
  const out = importRows(rows, s)
  assert.equal(out.foreign, 1)
  assert.equal(out.created.length, 3)
  assert.equal(out.docs[0].text, '这里,\n有换行')
  assert.equal(out.docs[0].check, '待核实')
  assert.deepEqual(
    out.docs[0].claims.map(c => c.value),
    [388, 110],
  )
})
test('空间位置投影可逆，三维分图与计分引擎共享对象', () => {
  const s = seed(),
    a = analyze(s),
    e = a.leader!.entity
  const graph = relationScene(s, a, e.id, true, true)
  const geo = geoscene(s, a, e.id)
  const scatter = decisionScene(a, ['cost', 'trip_x', 'trip_y'])
  for (const scene of [graph, geo, scatter]) {
    assert(scene.nodes.some(p => p.id === e.id))
    assert(scene.nodes.every(p => Number.isFinite(p.x + p.y + p.z)))
    assert(
      scene.links.every(
        l => scene.nodes.some(p => p.id === l.from) && scene.nodes.some(p => p.id === l.to),
      ),
    )
  }
  const p = geo.nodes.find(t => t.id === e.id)!
  assert(distance(atPosition(geo.geo!, p.x, p.z), e.point!) < 0.00001)
  assert.equal(scatter.omitted, 1)
})
