import { test } from 'node:test'
import assert from 'node:assert/strict'
import { relationScene } from '../src/core/geometry.ts'
import { analyze, groupSources, evidenceSlice, relationImpact } from '../src/core/engine.ts'
import {
  asState,
  day,
  makeMetric,
  makeClaim,
  makeProfile,
  newDoc,
  newEntity,
  commute,
  validate,
  toItems,
} from '../src/core/model.ts'
import { identify, measurements, importRows, discover } from '../src/core/extract.ts'
import { prepareJob, resolveProposal, acceptDrafts } from '../src/core/proposals.ts'
import { mine } from '../src/core/mining.ts'
import { proposeSubjects, draftHierarchy } from '../src/core/identity.ts'
import fs from 'node:fs'
test('单条观测的日期和核实状态与三维回放、影响分析一致', () => {
  const p = makeProfile(),
    home = newEntity('家', '房源'),
    road = newEntity('地铁', '规划'),
    m = commute('本人', '园区')
  p.metrics = [m]
  const d = newDoc({
    date: '2026-05-01',
    check: '待核实',
    title: '混合笔记',
    targets: [road.id],
    claims: [
      makeClaim(home.id, m, 35, { check: '已核实', observedOn: '2026-03-10' }),
      makeClaim(home.id, m, 28, { condition: road.id, observedOn: '2026-03-20' }),
      makeClaim(home.id, m, 18, { condition: road.id, check: '已否定' }),
    ],
  })
  const s = asState([p, home, road, d])
  const t = evidenceSlice(s.docs, true, '2026-03-15')
  assert.equal(t[0].claims.length, 1)
  assert.equal(t[0].targets.length, 0)
  const a = analyze(s, {}, '2026-03-15')
  assert.equal(a.ready[0].cells[0].val, 35)
  const scene = relationScene(s, a, home.id, true, true)
  assert.equal(scene.links.filter(l => l.to === m.key).length, 1)
  assert(scene.links.some(l => l.from === d.id && l.to === home.id && !l.hypothetical))
  assert.equal(relationImpact(s, a, road.id).size, 0)
  assert.equal(relationImpact(s, analyze(s, {}, '2026-03-21'), road.id).get(home.id)?.length, 1)
  assert.equal(evidenceSlice(s.docs, false, '2026-03-09').length, 0)
})
test('一段聊天提出层级对象和适用读数，跨城市、多门牌和未公开房号应当保留未知', () => {
  const s = asState([makeProfile()])
  const note = (text: string) => draftHierarchy(s, newDoc({ text }))
  const proposal = note('晴澄湾 2 栋 701室，购置总成本 368 万，建筑面积 102 平，三室')!
  assert.deepEqual(
    proposal.chain.map(e => e.kind),
    ['小区', '楼栋', '房源'],
  )
  assert.equal(proposal.target.parent, proposal.chain[1].id)
  assert.equal(proposal.chain[1].parent, proposal.chain[0].id)
  assert.deepEqual(
    proposal.claims.map(c => c.value),
    [368, 102, 3],
  )
  assert(proposal.claims.every(c => c.target === proposal.target.id))
  for (const t of [
    '晴澄湾 2 栋 701、801 室，挂牌价 350 万',
    '城市：成都市，晴澄湾 2 栋 701 室',
    '晴澄湾 2 栋 701，房号未公开',
    '晴澄湾 2 栋 115 平米，报价 300 万',
    '晴澄湾 2 栋 701，海棠里 3 栋 101，面积 90 平',
  ])
    assert.equal(note(t), null, t)
  s.entities.push(...proposal.chain)
  assert.equal(note('晴澄湾 2 栋 701 室，挂牌价 368 万'), null)
  assert.deepEqual(
    note('晴澄湾 2 栋 502 室，挂牌价 361 万')?.chain.map(e => e.kind),
    ['房源'],
  )
})
function base() {
  const p = makeProfile()
  const h = newEntity('晴川 201', '房源'),
    k = newEntity('清湖 801', '房源')
  const cost = p.metrics[0]
  p.metrics = [cost]
  cost.limit = 400
  const d = newDoc({
    title: '费用核验',
    source: '个人核对',
    text: '晴川 201 购置总成本 380 万',
    date: day(),
    check: '已核实',
    claims: [makeClaim(h.id, cost, 380)],
  })
  const s = asState([p, h, k, d])
  return { s, h, k, p, cost, d }
}
test('门槛优先于其他所有满分项，伴侣超限 1 分钟仍拦截', () => {
  const { s, p, h } = base()
  const second = commute('伴侣', '科技园', 1, 60)
  p.metrics.push(second)
  s.docs.push(newDoc({ title: '报告', claims: [makeClaim(h.id, second, 61)], check: '已核实' }))
  const row = analyze(s).assess(h)
  assert.equal(row.gate, '拦截')
  assert.equal(row.blocked[0].val, 61)
  assert.equal(analyze(s).leader, undefined)
})
test('一千条转载不抬高分数或证据强度', () => {
  const { s, d } = base()
  const before = analyze(s)
  for (let i = 0; i < 1000; i++)
    s.docs.push(newDoc({ ...d, id: 'copy_' + i, source: '转发' + i, text: '转发：' + d.text }))
  const after = analyze(s)
  assert.equal(after.members.size, 1)
  assert.equal(after.leader!.match, before.leader!.match)
  assert.equal(after.leader!.origins, 1)
})
test('小数点和负号是信息，不能在正文查重时丢掉', () => {
  const docs = ['夜间观测值 3.5 dB', '夜间观测值 35 dB', '夜间观测值 -35 dB'].map(text => newDoc({ text }))
  assert.equal(groupSources(docs).members.size, 3)
})
test('同名外市与多套混合原文不自动采信', () => {
  const { p, h, k } = base()
  const external = newDoc({ text: '城市：长沙市，晴川 201，购置总成本 200 万' })
  assert.equal(identify(external, [h], p).claims.length, 0)
  const mixed = newDoc({ text: '晴川 201，清湖 801，购置总成本 390 万' })
  assert.equal(identify(mixed, [h, k], p).claims.length, 0)
})
test('套内、建筑面积、客厅与单价不串项，区间不截成单值', () => {
  const ms = makeProfile().metrics
  const vals = measurements(
    '挂牌价1.8万元/平米，建筑面积105平，套内面积95平，客厅面积34平方米，物业费2.8元/㎡',
    ms,
    'x',
  )
  assert.deepEqual(
    vals.map(c => [c.label, c.value]),
    [
      ['挂牌单价', 18000],
      ['建筑面积', 105],
      ['套内面积', 95],
      ['客厅面积', 34],
      ['物业费', 2.8],
    ],
  )
  for (const x of [
    '总成本 350万-360万',
    '总成本 350 到 360 万',
    '总成本不低于300万',
    '挂牌 355 万起',
    '预计成交价 321 万',
  ])
    assert(!measurements(x, ms, 'x').length, x)
})
test('反向量表依据语义建议，不暗中启用', () => {
  const { s, h, k } = base()
  const q = makeMetric('custom', '电梯等候', '秒', 20, 100, 10)
  s.docs.push(newDoc({ title: '等候', claims: [makeClaim(h.id, q, 26), makeClaim(k.id, q, 18)] }))
  const m = discover(s).find(x => x.label === '电梯等候')!.suggestion
  assert.equal(m.ideal, 18)
  assert.equal(m.worst, 26)
  assert(!s.profile.metrics.some(v => v.key === m.key))
})
test('固定锚点、同分并列、增加较差选择、顺序无关', () => {
  const { s, k, cost } = base()
  s.docs.push(newDoc({ title: '湖岸', claims: [makeClaim(k.id, cost, 380)], check: '已核实' }))
  const before = analyze(s)
  assert(before.tie && before.exactTie)
  const other = newEntity('河岸', '房源')
  s.entities.push(other)
  s.docs.push(newDoc({ title: '较差者', claims: [makeClaim(other.id, cost, 399)], check: '已核实' }))
  const after = analyze({ ...s, docs: [...s.docs].reverse(), entities: [...s.entities].reverse() })
  assert.deepEqual(
    after.ready.map(r => r.rank),
    [1, 1, 3],
  )
  assert.equal(before.leader?.match, after.leader?.match)
  assert.equal(before.firstKey, after.firstKey)
})
test('撤销核实后不再显示确定的结论', () => {
  const { s, h, d } = base()
  assert.equal(analyze(s).assess(h).rank, 0)
  assert(analyze(s).leader)
  d.check = '待核实'
  assert.equal(analyze(s).leader, undefined)
  assert.equal(analyze(s).assess(h).gate, '待核')
})
test('不合物理常识的负成本不能通过核实', () => {
  const { s, d } = base()
  d.claims[0].value = -1
  assert.throws(() => validate(toItems(s)), /不能为负/)
})
test('提议文件只含必要文本，有效原文片段仍然待核实', async () => {
  const { s, h, d } = base()
  d.text += '，高峰等梯 19 秒。'
  d.memo = '隐私不应导出'
  s.entities[0].point = { lat: 22, lon: 110 }
  const job = await prepareJob(s, [d.id])
  assert(!JSON.stringify(job).includes('隐私不应导出'))
  assert(!JSON.stringify(job).includes('"lon":'))
  const { sourceId, sourceHash } = job.sources[0]
  const finding = {
    sourceId,
    sourceHash,
    quote: '高峰等梯 19 秒',
    unit: '秒',
    value: 19,
    nature: '事实',
    label: '高峰等梯',
    targetId: h.id,
  }
  const body = { format: 'decisphere.proposals/1', findings: [finding] }
  const accepted = await resolveProposal(s, body)
  assert.equal(accepted.rows.length, 1)
  assert.equal(asState(acceptDrafts(accepted.rows)).docs[0].claims.at(-1)!.check, '待核实')
  assert.equal(
    (await resolveProposal(s, { ...body, findings: [{ ...finding, quote: '无此原文' }] })).rows.length,
    0,
  )
  assert.equal((await resolveProposal(s, { ...body, findings: [{ ...finding, value: 9 }] })).rows.length, 0)
  assert.equal((await resolveProposal(s, { ...body, findings: [] })).rows.length, 0)
  await assert.rejects(resolveProposal(s, { ...body, findings: [{ ...finding, check: '已核实' }] }))
  d.text += '后来更正'
  assert.equal((await resolveProposal(s, body)).rows.length, 0)
})
test('1,200 份碎片先提出层级假设，明确建筑和门牌才建议建立房源', () => {
  const s = asState([makeProfile()])
  s.docs = importRows(JSON.parse(fs.readFileSync('../推演资料/来稿流水.json', 'utf8')), s).docs
  const m = mine(s)
  const early = proposeSubjects(s, m.patterns.find(p => p.label === '到小舟巷工作室')!)
  assert.deepEqual(
    early.guesses.map(t => t.target?.name),
    ['汀石里二期 7 栋 902', '竹笛湾 3 栋 601', '栖砚庭 5 栋 1103'],
  )
  const night = proposeSubjects(s, m.patterns.find(p => p.label === '普通晚班')!)
  assert(night.guesses.every(g => g.target?.kind === '楼栋'))
  const areas = ['建筑面积', '面积（口径待核）'].map(label => m.patterns.find(p => p.label === label)!)
  assert(areas[0].hits.every(h => /建面|建筑面积/.test(h.doc.text)))
  assert(areas[1].hits.every(h => !/建面|建筑面积/.test(h.doc.text)))
  const groups = areas.map(p => proposeSubjects(s, p))
  const areaHits = areas.flatMap(p => p.hits)
  const guesses = groups.flatMap(g => g.guesses)
  assert(groups.flatMap(g => g.first).length < 12)
  assert(areaHits.filter(t => t.doc.text.includes('澄湾西片')).length > 400)
  assert(guesses.every((g, i) => !areaHits[i].doc.text.includes('澄湾西片') || !g.target))
  assert.deepEqual(
    [...new Set(guesses.filter(g => g.target).map(g => g.target?.name))].sort(),
    ['汀石里 2 栋 1102', '栖砚庭 1 栋 802'].sort(),
  )
})
test('建筑面积、报价和年份不得被误读成门牌号', () => {
  const s = asState([makeProfile(), newEntity('晴川湾', '小区')])
  const hits = ['112㎡', '115.7平', '200万元', '2025年', '1102，房号未公开', '1102室，101.5平'].map(t => ({
    doc: newDoc({ text: '晴川湾 2 栋 ' + t }),
    quote: t,
    targets: [],
    value: 100,
    values: [100],
    label: '建筑面积',
    unit: '㎡',
  }))
  s.docs = hits.map(h => h.doc)
  const { guesses } = proposeSubjects(s, {
    label: '建筑面积',
    unit: '㎡',
    min: 100,
    max: 100,
    hits,
    origins: 6,
    key: 'area',
  })
  assert(guesses.slice(0, -1).every(g => !g.target))
  assert.equal(guesses.at(-1)?.target?.name, '晴川湾 2 栋 1102')
})
