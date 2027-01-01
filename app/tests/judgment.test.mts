import test from 'node:test'
import assert from 'node:assert/strict'
import { asState, day, makeProfile, newEntity, makeMetric, newDoc, makeClaim } from '../src/core/model.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { DecisionService } from '../src/backend/application/service.ts'
import { decide } from '../src/engines/decision/index.ts'
import { compareJudgments, reconsider, pauseRecord } from '../src/engines/decision/memory.ts'

function example() {
  const p = makeProfile('虚构市', '家庭判断回放')
  const cost = makeMetric('cost', '购置总成本', '万', 100, 300, 70, { latest: true, limit: 200 })
  const travel = makeMetric('travel', '步行时间', '分钟', 0, 60, 30, { latest: true, limit: 35 })
  p.metrics = [cost, travel]
  const a = newEntity('云麦庭甲', '房源'),
    b = newEntity('云麦庭乙', '房源')
  const read = (price: number, walk: number, e = a, date = day()) =>
    newDoc({
      title: e.name + '核实记录',
      text: e.name + '总成本 ' + price + ' 万，步行 ' + walk + ' 分钟。',
      check: '已核实',
      date,
      targets: [e.id],
      claims: [makeClaim(e.id, cost, price), makeClaim(e.id, travel, walk)],
    })
  const first = read(212, 48, a, day(-4))
  const items = [p, a, b, first, read(184, 19, b, day(-2))]
  return { p, a, b, cost, travel, first, read, items }
}
function setup() {
  const store = new Store(':memory:', false)
  const service = new DecisionService({
    store,
    encoder: {
      version: 'fake',
      async encode(texts) {
        return texts.map(() => Float32Array.of(1, 0))
      },
    },
    hosted: false,
    watch: false,
    corpus: '',
  })
  const x = example(),
    space = store.empty(true)
  store.commit(space, 0, { title: '虚构', put: x.items })
  const call = async (op: string, args: unknown = {}) =>
    (await service.command({ space, rev: store.get(space).rev, op, args })).data as Record<string, any>
  const state = () => service.projects.get(space)
  return { ...x, service, space, store, call, state }
}
test('暂放两个硬门槛 · 未核实、不同口径、部分改善均无提示；核实后只提醒，继续暂放不重复', async t => {
  const { a, first, read, call, state, store, space, service } = setup()
  t.after(() => service.close())
  const args = { id: a.id, name: a.name, kind: a.kind, status: '暂放', pauseReason: '成本和往返都不合适' }
  await call('entity', args)
  const paused = state().s.entities.find(x => x.id === a.id)!
  assert.equal(paused.pause!.barriers.length, 2)
  assert.equal(paused.pause!.barriers[0].doc, first.id)
  const base = state().s
  for (const doc of [
    { ...read(189, 11), check: '待核实' as const },
    read(192, 36),
    read(212, 11),
    { ...read(189, 11), claims: [makeClaim(a.id, makeMetric('offer', '挂牌价', '万', 100, 300, 5), 189)] },
  ]) {
    const d = decide({ ...base, docs: [...base.docs, doc] }, 3)
    assert.equal(reconsider(d).length, 0)
  }
  const current = read(193, 29)
  store.commit(space, 2, { title: '补核实', put: [current] })
  const view = await call('overview')
  assert.equal(view.reconsider.length, 1)
  const signal = view.reconsider[0]
  assert.equal(signal.changes.length, 2)
  assert.equal(signal.rev, 1)
  assert.equal(signal.reason, args.pauseReason)
  assert.equal(signal.changes[0].doc, current.id)
  assert(!view.rows.some((r: { id: string }) => r.id === a.id))
  await assert.rejects(call('keepPaused', { id: a.id, token: 'stale' }))
  await call('keepPaused', { id: a.id, token: signal.token })
  await call('entity', { ...args, note: '旧笔记整理' })
  assert.equal((await call('overview')).reconsider.length, 0)
  assert.equal(state().s.entities.find(v => v.id === a.id)?.status, '暂放')
  await call('entity', { ...args, status: '比较中' })
  assert.equal(state().s.entities.find(v => v.id === a.id)?.pause, undefined)
})
test('暂放 · 家庭约束与读数分开归因，偏好调整使原先落后的候选追平才回看', () => {
  const { a, first, items, cost, travel, read } = example()
  const s = asState(items)
  a.pause = pauseRecord(decide(s, 1), a.id, '')
  a.status = '暂放'
  cost.limit = 220
  travel.limit = 50
  assert.deepEqual(
    reconsider(decide(s, 2))[0].changes.map(t => t.kind),
    ['家庭要求', '家庭要求'],
  )
  a.status = '比较中'
  s.docs = s.docs.filter(x => x !== first)
  s.docs.push(read(210, 3))
  a.pause = pauseRecord(decide(s, 3), a.id, '')
  a.status = '暂放'
  assert.equal(reconsider(decide(s, 4)).length, 0)
  travel.weight = 90
  cost.weight = 10
  assert.match(reconsider(decide(s, 5))[0].why, /下界/)
})
test('家庭判断只在对应版本出现，区分原记录、现行规则回算和当前选择', async t => {
  const { p, b, service, space, store, call, state, read } = setup()
  t.after(() => service.close())
  await assert.rejects(call('remember', { basisRevision: 99, note: '错误版本' }))
  const note = '先留乙，待补充周末数据。'
  await call('remember', { basisRevision: 1, note })
  const saved = state().s.profile.judgment!
  assert.equal(saved.rev, 2)
  assert.equal(saved.subject, b.id)
  assert(saved.anchors.length)
  const oldDoc = saved.anchors[0].doc
  const m = { ...p.metrics[0], weight: 12 }
  store.commit(space, 2, {
    title: '虚构调整',
    put: [read(151, 6), { ...state().s.profile, goals: '优先步行', metrics: [m, p.metrics[1]] }],
  })
  const { recall } = await call('viewVersion', { version: 2 })
  assert.equal(recall.original.note, note)
  assert.equal(recall.original.subject, b.id)
  assert.equal(recall.today, '云麦庭甲')
  assert.match(recall.family, /修改/)
  assert.deepEqual(
    recall.comparison.steps.map((t: { label: string }) => t.label),
    ['资料与对象', '家庭规则'],
  )
  assert.equal((await call('viewVersion', { version: 1 })).recall.original, undefined)
  assert.equal((await call('viewVersion', { version: 3 })).recall.original, undefined)
  assert.equal((await call('history', { onlyJudgments: true })).total, 1)
  assert.equal(service.projects.historical(space, 2).lookup.get(oldDoc)?.targets[0], b.id)
  assert.match(
    compareJudgments(service.projects.historical(space, 2).decision, {
      ...state().decision,
      ruleVersion: 'future',
    }).note,
    /旧算法/,
  )
})

test('图形联动 · 保留候选、上级坐标、来源和当前读数，缺失时不借用领先对象的时间或坐标', async t => {
  const { p, a, b, service, space, store, call, read } = setup()
  t.after(() => service.close())
  const area = newEntity('虚构地图范围', '板块')
  area.point = { lat: 29, lon: 110 }
  const c = newEntity('虚构丙', '房源')
  const observation = read(163, 11, c)
  observation.claims[0].unit = '元'
  observation.date = ''
  observation.claims[0].observedOn = day()
  assert.throws(() => store.commit(space, 1, { title: '不一致的单位', put: [c, observation] }), /单位/)
  observation.claims.shift()
  store.commit(space, 1, { title: '虚构区域', put: [area, { ...a, parent: area.id }, c, observation] })
  const graph = (view: string, focus: string, axes = [p.metrics[0].key]) =>
    call('graph', { view, focus, axes })
  const first = await graph('全局对照', a.id)
  const link = first.nodes.find((n: any) => n.id === 'cross:cost')
  assert.equal(link.linked[0].id, a.id)
  assert.match(link.linked[0].where, /沿用/)
  assert.match(link.linked[0].evidence, /贡献/)
  assert.equal(link.linked[0].metric, 'cost')
  assert(link.finding.anchors.some((v: any) => v.subject === a.name))
  const timeline = await graph('时间演变', a.id)
  assert.equal(timeline.nodes[0].linked[0].id, a.id)
  assert.equal(timeline.nodes[0].doc, link.finding.anchors.find((v: any) => v.subject === a.name).doc)
  assert((await graph('地理位置', a.id)).nodes.some((n: any) => n.id === a.id))
  assert.match((await graph('地理位置', b.id)).focusNote, /暂无坐标/)
  for (const [who, key] of [
    [area.id, 'cost'],
    [c.id, 'travel'],
    [c.id, 'cost'],
  ]) {
    const r = await graph('时间演变', who, [key])
    assert.equal(r.focus, who)
    assert.equal(r.nodes.length, 0)
    assert.match(r.focusNote, /缺少/)
  }
})
