import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Connections } from '../src/backend/ai/connections.ts'
import { DecisionService } from '../src/backend/application/service.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { asState, day, newDoc, makeProfile } from '../src/core/model.ts'
import { alerts } from '../src/engines/cognition/alerts.ts'
import { ingest } from '../src/engines/cognition/intake.ts'
import { decide } from '../src/engines/decision/index.ts'
import { evidenceReport } from '../src/engines/decision/evidence.ts'
import { movement } from '../src/engines/decision/movement.ts'
import type { State } from '../src/core/model.ts'

async function app() {
  const store = new Store(':memory:')
  const encoder = {
    version: 'test',
    async encode(text: string[]) {
      return text.map(() => new Float32Array([1, 0]))
    },
  }
  const service = new DecisionService({
    store,
    encoder,
    corpus: '../推演资料/来稿流水.json',
    hosted: false,
    watch: false,
  })
  let space = '',
    rev = 0
  const run = async (op: string, args: unknown = {}) => {
    const result = await service.command({ space, rev, op, args })
    space = result.space
    rev = result.rev
    return result.data as Record<string, any>
  }
  await run('open')
  return {
    run,
    service,
    store,
    get rev() {
      return rev
    },
    get space() {
      return space
    },
    current: () => service.projects.get(space),
  }
}
function imported(lines: string[], state?: State) {
  const s = state ?? asState([makeProfile()])
  if (!state) s.profile.metrics.forEach(m => (m.weight = 0))
  const docs = lines.map(text => newDoc({ text, title: text.slice(0, 18) }))
  const r = ingest(s, docs)
  s.entities.push(...r.entities)
  s.docs.push(...r.docs)
  return s
}
test('同义量词保留时段、窗户、路线和日期，转述只作线索', () => {
  const s = imported([
    '青檐湾 2 栋 701，晚高峰候梯时间 36 秒，开窗噪声 58 分贝。',
    '白汀里 6 栋 601，早高峰等电梯 43 秒，关窗噪声 36 分贝。',
    '兰月湾 1 栋 1004，晚高峰等待电梯 41 秒。',
    '汐浦庭 1 栋 601，中介说晚高峰等电梯 6 秒。',
    '石笋庭 1 栋 601，晚高峰等待电梯 80 秒，如果设备更换只要 12 秒。',
    '星桥湾 5 栋 301，2024年5月1日，晚高峰电梯等候 40 秒。',
  ])
  const d = decide(s, 1)
  assert.deepEqual(
    d.scope.metrics.map(m => m.label),
    ['晚高峰电梯等候'],
  )
  assert.equal(d.result.leader.entity.name, '青檐湾 2 栋 701')
  assert.equal(d.scope.metrics[0].worst, 41)
  assert.equal(d.candidates.find(m => m.trial)?.subjects, 3)
  assert.equal(s.docs[5].claims[0].observedOn, '2024-05-01')
  assert(s.docs[3].claims.every(c => c.nature === '传闻'))
  assert(s.docs[4].claims.every(c => c.nature === '推断'))
  assert.equal(d.candidates.filter(m => m.metric.unit === 'dB').length, 2)
  const report = evidenceReport(d.result.leader)
  assert.equal(report.complete, '100%')
  assert.equal(report.confirmedShare, '0%')
})
test('增量导入避免相似门牌串联、多个地址串值和单元号歧义', () => {
  const s = imported(['青檐湾 2 栋 701，日照 4 小时。'])
  imported(
    [
      '青檐湾2栋7012，日照 2 小时。',
      '青檐湾2栋701 和 9栋901，日照 5 小时。',
      '青檐湾2栋 1 单元 701，日照 6 小时。',
    ],
    s,
  )
  assert.notEqual(s.docs[1].claims[0].target, s.docs[0].claims[0].target)
  assert.equal(s.docs[2].claims.length, 0)
  assert.notEqual(s.docs[3].claims[0].target, s.docs[0].claims[0].target)
  assert.equal(s.entities.filter(e => e.kind === '房源').length, 3)
})
test('待核实项先预览、后提交、可回看；同源不重复计权，旧版只读', async t => {
  const x = await app()
  t.after(() => x.service.close())
  const { run } = x
  await run('create', { city: '武汉市', title: '集中复核' })
  const first = '青檐湾 2栋701，等电梯 37 秒。'
  await run('collect', {
    split: true,
    date: day(),
    text: [first, first, '柳芽里 3栋501，等电梯 20 秒。'].join('\n'),
  })
  const init = await run('overview')
  assert.equal(init.chains, 2)
  const rows = (await run('pendingReview')).rows
  const decisions = rows.map((r: any) => ({
    id: r.id,
    status: r.value.includes('37') ? '已核实' : '已否定',
  }))
  await run('previewReview', { decisions })
  assert.equal(x.rev, 2)
  assert.equal((await run('overview')).heroId, init.heroId)
  await run('review', { decisions })
  const now = await run('overview')
  assert.equal(now.heroId === '' || now.heroScore === '—', true)
  assert.equal((await run('pendingReview')).total, 0)
  const former = await run('detail', { id: init.heroId, version: 2 })
  assert.equal(former.score, init.heroScore)
  const doc = former.cells[0].references[0].doc
  assert.equal((await run('source', { id: doc, rev: 2 })).observations[0].check, '待核实')
  assert.equal((await run('source', { id: doc })).observations[0].check, '已否定')
  assert.equal((await run('viewVersion', { version: 3 })).attribution.steps.length > 0, true)
})
test('明确试算的权重，包括零权重，不被冷启动自动等权覆盖', async t => {
  const x = await app()
  t.after(() => x.service.close())
  const { run } = x
  await run('create', { city: '武汉市', title: '冷启动' })
  await run('collect', {
    split: true,
    date: day(),
    text: '青檐湾 2栋701，等电梯 19 秒，购置总成本 390 万。\n柳芽里 3栋501，等电梯 51 秒，购置总成本 310 万。',
  })
  const view = await run('experiment')
  assert.equal(view.metrics.length, 2)
  const rules = view.metrics.map((v: any) => ({ key: v.key, limit: '', weight: v.key === 'cost' ? 1 : 9 }))
  const result = await run('experiment', { mode: '探索', scenario: { rules } })
  assert.match(result.after, /青檐湾/)
  assert.equal(result.rows[0].score, '90')
  const disabled = await run('experiment', {
    mode: '探索',
    scenario: { rules: rules.map((r: any) => ({ ...r, weight: 0 })) },
  })
  assert.equal(disabled.rows[0].score, '—')
  assert.equal(disabled.metrics.length, 2)
  await run('saveScenario', { name: '更在意等候', rules })
  assert.equal(
    x.current().s.profile.metrics.some(m => m.weight),
    false,
  )
  assert.equal(
    (await run('experiment', { scenario: { id: x.current().s.scenarios[0].id } })).rows[0].score,
    '90',
  )
})
test('规划正反追溯、条件重算、历史引用及版本归因指向同一资料', async t => {
  const x = await app()
  t.after(() => x.service.close())
  const { run } = x
  const obj = x.current().s.entities.find(e => e.name === '东门延时开放')!
  const out = await run('trace', { id: obj.id })
  const incoming = await run('trace', { id: out.rows[0].id })
  assert(incoming.rows.some((r: any) => r.id === obj.id))
  const impact = await run('trace', { id: obj.id, tab: '条件推演' })
  assert.match(impact.note, /汀石里/)
  assert(impact.rows[0].details[0].doc)
  assert((await run('trace', { id: obj.id, tab: '历史引用' })).total > 0)
  assert.equal((await run('viewVersion', { version: 3 })).attribution.steps[0].label, '资料与对象')
  const old = x.current().decision
  const state = structuredClone(x.current().s)
  state.profile.metrics.find(m => m.key === 'cost')!.weight = 90
  assert(movement(old, decide(state, 4)).steps.some(v => v.label === '家庭规则'))
})
test('从旧资料选择工作路线，单次和多次读数都只跟随选中的时段和方式', async t => {
  const x = await app()
  t.after(() => x.service.close())
  const { run } = x
  await run('create', { city: '武汉市', title: '岗位变化' })
  await run('collect', {
    split: true,
    date: day(),
    text: [
      '青檐湾 2栋701，早上到光谷实验室 35 分钟。',
      '柳芽里 3栋501，早高峰到光谷实验室 43 分钟。',
      '清明里 1栋201，晚高峰自驾到光谷实验室 56 分钟。',
      '清明里 1栋202，早上到光谷实验室用时 21、23、25 分钟。',
      '白杨里 3栋502，早上到光谷实验室 45 分钟。',
    ].join('\n'),
  })
  const defaults = await run('metricDefaults', { commute: true })
  const route = defaults.routes.find((r: any) => r.label === '早上到光谷实验室')
  assert.equal(defaults.routes.length, 3)
  assert.equal(route.place, '光谷实验室')
  const body = { ...defaults, key: route.id, place: route.place, member: '小李', weight: 80, limit: 40 }
  await assert.rejects(run('metric', { ...body, place: '不同地点' }), /路线与地点/)
  await run('metric', body)
  const first = x.current().decision
  assert.match(first.title, /清明里 1 栋 202/)
  assert.equal(first.result.rows.find(r => r.entity.name.includes('白杨'))!.gate, '拦截')
  assert.equal(first.result.rows.find(r => r.entity.name.includes('柳芽'))!.gate, '待核')
  await run('collect', {
    split: true,
    date: day(),
    text: [
      '松引湾 5栋601，早上到光谷实验室 17 分钟。',
      '中南里 6栋701，晚高峰自驾到光谷实验室 5 分钟。',
      '双湖里 1栋101，到光谷实验室 9 分钟。',
      '新月湾 3栋502，早上到光谷实验室用时 24、26、28 分钟。',
    ].join('\n'),
  })
  const s = x.current().s
  assert.deepEqual(
    s.docs.flatMap(d => d.claims.filter(c => c.key === route.id).map(c => c.value)).sort((a, b) => a - b),
    [17, 23, 26, 35, 45],
  )
  assert.match(x.current().decision.title, /松引湾/)
})
test('旧资料授权范围绑定版本、连接和队列，批量排除禁读、过期和已处理的相同正文', async t => {
  t.mock.method(Connections.prototype, 'forSpace', () => ({
    async status() {
      return { ready: false, mode: 'chatgpt', message: 'synthetic', version: 'stub' }
    },
    async infer() {
      throw Error('必须在发送之前结束测试')
    },
  }))
  const x = await app()
  t.after(() => x.service.close())
  const { run } = x
  await run('create', { title: '跨版本', city: '武汉市' })
  await run('collect', {
    split: true,
    date: day(),
    text: Array.from({ length: 22 }, (_, i) => '测试内容 ' + i)
      .concat('测试内容 4')
      .join('\n'),
  })
  await run('collect', { date: day(-4), until: day(-1), text: '旧网页过期不发送' })
  await run('collect', { date: day(), text: '隐私资料不发送', localOnly: true })
  await run('collect', { date: day(2), text: '未来资料不发送' })
  const args = { group: 'unread', mode: 'chatgpt', limit: 20 }
  const preview = await run('readingPreview', args)
  assert.equal(preview.count, 20)
  assert.equal(preview.total, 22)
  assert.equal(preview.copies, 1)
  assert.equal(preview.parts, 20)
  assert.equal(
    preview.titles.some((t: string) => t.includes('不发送')),
    false,
  )
  const submit = { ...args, ticket: preview.ticket }
  await assert.rejects(run('readBatch', { ...submit, mode: 'api' }), /重新预览/)
  await assert.rejects(run('readBatch', { ...submit, limit: 100 }), /重新预览/)
  await run('collect', { date: day(), text: '后补内容' })
  await assert.rejects(run('readBatch', submit), /重新预览/)
  const recent = await run('readingPreview', args)
  await run('readBatch', { ...args, ticket: recent.ticket })
  await run('queue', { action: 'pause' })
  await assert.rejects(run('readBatch', { ...args, ticket: recent.ticket }), /重新预览/)
  const held = await run('readingPreview', { ...args, group: 'resume' })
  assert.equal(held.total, 20)
  assert.equal((await run('readingPreview', args)).total, 3)
  await run('queue', { action: 'cancel' })
  assert.equal((await run('readingPreview', { ...args, group: 'resume' })).total, 0)
  const sid = x.space
  await assert.rejects(run('remove', { name: '其他空间' }), /未执行删除/)
  assert.equal(x.space, sid)
  await run('remove', { name: '跨版本' })
  assert.notEqual(x.space, sid)
  assert(!x.store.db.prepare('SELECT 1 FROM ai_jobs WHERE space=?').get(sid))
  assert(!x.store.db.prepare('SELECT 1 FROM memory_passages WHERE space=?').get(sid))
})
test('反复关切不能从转发和传闻制造权重，撤回一条来源后恢复原状', async t => {
  const x = await app()
  t.after(() => x.service.close())
  const { run } = x
  await run('create', { title: '家庭日记', city: '武汉市' })
  const a = '我一直担心电梯停运，家里出门不方便。'
  const b = '家人也很担心电梯停运，老人拄拐下楼不便。'
  await run('collect', { split: true, date: day(), text: a + '\n' + a })
  const concerns = async () => (await run('insights', { type: '反复关切' })).links
  assert.equal((await concerns()).length, 0)
  await run('collect', { date: day(), nature: '传闻', text: '我担心电梯停运，邻居转述。' })
  assert.equal((await concerns()).length, 0)
  await run('collect', { date: day(), text: b })
  const links = await concerns()
  assert.equal(links.length, 1)
  assert.match(links[0].title, /电梯停运/)
  assert.equal(links[0].anchors.length, 2)
  assert(!x.current().s.profile.metrics.some(m => m.weight))
  await run('validity', { id: x.current().s.docs.find(d => d.text === b)!.id, active: false })
  assert.equal((await concerns()).length, 0)
})
test('同一活动以不同分母归一化，拒绝缺乏分母、过小样本、虚构次数和带否定的误导方向', async t => {
  const x = await app()
  t.after(() => x.service.close())
  const { run } = x
  await run('create', { title: '现场取样', city: '武汉市' })
  const lines = [
    '双叶庭 2栋701，最近10次晚归，有3次门禁失灵。',
    '白玉里 6栋308，20次晚归中有4次门禁失灵。',
    '新湾里 6栋308，20次回家中有2次门禁失灵。',
    '松隐湾 2栋601，近3次晚归，门禁失灵10次。',
    '海桐里 1栋201，统计3次晚归，发现1次无车位。',
    '玉桂园 1栋902，统计10次晚归，发现3次无车位。',
    '长江湾 5栋202，过去20次晚归，有15次未发生积水。',
    '枫林里 7栋701，过去20次晚归，有18次未发生积水。',
    '银杏湾 3栋301，近0次晚归，门禁失灵0次。',
    '松柏湾 2栋903，白天门禁失灵1次。',
  ]
  await run('collect', { split: true, text: lines.join('\n'), date: day() })
  const p = x.current()
  assert.deepEqual(
    p.decision.scope.metrics.map(m => m.label),
    ['晚归 · 门禁失灵样本占比'],
  )
  assert.match(p.decision.title, /白玉里/)
  assert.equal(p.decision.scope.metrics[0].ideal, 20)
  assert.equal(p.decision.scope.metrics[0].worst, 30)
  assert.match(p.decision.candidates.find(c => c.metric.label.includes('无车位'))!.hold, /不足 5 次/)
  assert.equal(p.decision.candidates.find(c => c.metric.label.includes('未发生积水'))!.direction, '先调查')
  for (const i of [3, 8]) assert.equal(p.s.docs.find(d => d.text === lines[i])!.claims.length, 0)
  const id = p.decision.result.leader!.entity.id
  const detail = await run('detail', { id })
  const first = detail.cells[0].references[0]
  assert.match(first.method, /4 次 ÷ 20 次 × 100% = 20%/)
  assert(lines[1].includes(first.quote))
  const doc = await run('source', { id: first.doc })
  assert.equal(doc.observations[0].how, first.method)
  await run('observation', { id: first.doc, index: 0, value: 36 })
  const after = await run('source', { id: first.doc })
  assert.doesNotMatch(after.observations[0].how, /20 次/)
  assert.equal(x.current().decision.scope.metrics.length, 0)
})
test('全局对照从共同指标进入原件，旋转不改变节点及连接，默认缩放无出界节点，撤回原文同步移图', async t => {
  const x = await app()
  t.after(() => x.service.close())
  const { run } = x
  const inspect = await run('graph', { view: '全局对照' })
  const shared = inspect.nodes.find((n: any) => n.kind === '指标' && n.finding?.anchors.length > 1)
  assert(shared)
  assert(shared.neighbors.length > 1)
  assert(shared.finding.anchors.every((r: any) => x.current().lookup.get(r.doc)!.text.includes(r.quote)))
  const seen = shared.finding.anchors[0].doc
  const rotated = await run('graph', { view: '全局对照', rotate: 'right' })
  assert.deepEqual(inspect.nodes.map((n: any) => n.id).sort(), rotated.nodes.map((n: any) => n.id).sort())
  assert.equal(inspect.lines.length, rotated.lines.length)
  assert.notEqual(shared.left, rotated.nodes.find((r: any) => r.id === shared.id).left)
  for (const view of ['全局对照', '时间演变', '地理位置', '认知关联', '指标空间']) {
    for (const yaw of [0, 70, 195, 270]) {
      const g = await run('graph', { view, yaw, pitch: 55 })
      assert(
        g.nodes.every(
          (n: any) => n.left >= 0 && n.top >= 0 && n.left + n.size <= 950 && n.top + n.size <= 596,
        ),
      )
    }
  }
  await run('validity', { id: seen, active: false })
  const changed = await run('graph', { view: '全局对照' })
  const remaining = changed.nodes.find((n: any) => n.id === shared.id)
  assert(!remaining || !remaining.finding.anchors.some((r: any) => r.doc === seen))
})
test('一段原文中读数回落到原值时仍保留第三个时点，不会错误地把峰值当现状', () => {
  const s = imported([
    '青檐湾 2栋701，' +
      day(-7) +
      '，购置总成本310万。' +
      day(-5) +
      '，购置总成本320万。' +
      day(-2) +
      '，购置总成本310万。',
    '白玉里 6栋308，购置总成本315万。',
  ])
  const d = decide(s, 1)
  assert.deepEqual(
    s.docs[0].claims.map(c => c.observedOn),
    [day(-7), day(-5), day(-2)],
  )
  assert.match(d.title, /青檐湾/)
  assert.equal(d.result.leader!.cells[0].val, 310)
  assert.equal(d.result.leader!.cells[0].used[0].claim.observedOn, day(-2))
})
test('1,200 条原稿从零归纳四项并复验真实停用、重新定界和恢复', async t => {
  const x = await app()
  t.after(() => x.service.close())
  const { run } = x
  await run('corpus')
  const p = x.current()
  assert.equal(p.s.docs.length, 1200)
  assert.equal(p.chains, 332)
  assert.equal(p.decision.result.ready.length, 3)
  assert.equal(p.decision.scope.metrics.length, 4)
  assert(!p.s.profile.metrics.some(m => m.weight))
  const points = () =>
    x
      .current()
      .decision.result.visible.slice(0, 3)
      .map(row => row.match)
  assert.deepEqual(points(), ['75', '37.5–62.5', '24.8'])
  const id = p.s.docs.find(t => t.title.startsWith('E34 '))!.id
  const c = p.lookup.get(id)!.claims[0]
  assert.deepEqual(c.samples, [29, 33, 30])
  assert.equal(c.value, 30)
  await run('validity', { id, active: false })
  assert.deepEqual(points(), ['50–75', '37.5–62.5', '34.4'])
  const version = await run('viewVersion', { version: x.rev })
  assert(version.attribution.steps.some((s: any) => s.label === '样本范围与试算锚点'))
  await run('validity', { id, active: true })
  assert.deepEqual(points(), ['75', '37.5–62.5', '24.8'])
})
test('工作地点坐标可维护和清空，地理位置以所选对象为主，直线距离不代替评分', async t => {
  const x = await app()
  t.after(() => x.service.close())
  const { run } = x
  const current = await run('overview')
  const focus = current.heroId
  const m = x.current().s.profile.metrics.find(m => m.commute)!
  await assert.rejects(run('metric', { ...m, lat: '30.51', lon: '' }), /同时填写/)
  await assert.rejects(run('metric', { ...m, lat: '30.51', lon: '200' }), /纬度/)
  await run('metric', { ...m, lat: '30.51', lon: '114.32' })
  assert.equal((await run('overview')).heroScore, current.heroScore)
  const g = await run('graph', { view: '地理位置', focus })
  assert.equal(g.nodes.find((n: any) => n.preselect).id, focus)
  assert(g.lines.some((line: any) => line.a === focus && line.b === m.key))
  await run('metric', { ...m, lat: '', lon: '' })
  assert(!(await run('graph', { view: '地理位置', focus })).nodes.some((n: any) => n.id === m.key))
  assert.equal((await run('overview')).heroScore, current.heroScore)
})
test('历史候选值得重看时仅提醒，门槛原件将过期会通知，规划须等待假设成立', async t => {
  const x = await app()
  t.after(() => x.service.close())
  const s = structuredClone(x.current().s)
  const lead = x.current().decision.result.leader!
  const cost = lead.cells.find(c => c.metric.key === 'cost')!.used[0]
  const d = s.docs.find(d => d.id === cost.doc.id)!
  d.until = day(1)
  const warnings = alerts(decide(s, 3).result)
  assert(warnings.some(f => f.type === '到期提醒' && f.anchors.some(a => a.doc === d.id)))
  assert(
    warnings.some(
      f =>
        f.type === '条件推断' &&
        f.title.includes('东门延时开放') &&
        f.anchors.some(a => a.role.includes('假设')),
    ),
  )
  s.entities.find(e => e.id === lead.entity.id)!.status = '暂放'
  const result = decide(s, 4).result
  assert.notEqual(result.leader?.entity.id, lead.entity.id)
  const reconsider = alerts(result).find(f => f.type === '值得重看')
  assert(reconsider?.subjects.includes(lead.entity.id))
  assert.equal(result.rows.find(r => r.entity.id === lead.entity.id)!.paused, true)
})

test('指定复核日的独立副本拒绝业务写入、导出和模型任务，时间不会漂移', async t => {
  const store = new Store(':memory:', false)
  const sid = store.empty(true)
  const stamp = '2031-10-05'
  const doc = newDoc({ date: stamp, until: stamp, title: '虚构记录', text: '虚构的复核日记录。' })
  store.commit(sid, 0, { title: '虚构存档', put: [makeProfile('虚构城'), doc] }, Date.now(), stamp)
  const encoder = {
    version: 'frozen',
    async encode(text: string[]) {
      return text.map(() => new Float32Array([1, 0]))
    },
  }
  const cfg = { store, encoder, corpus: '', hosted: false, reviewDate: stamp }
  assert.throws(() => new DecisionService({ ...cfg, hosted: true }), /复核/)
  assert.throws(() => new DecisionService({ ...cfg, reviewDate: '2031-02-30' }), /复核/)
  const service = new DecisionService(cfg)
  t.after(async () => await service.close())
  const command = async (op: string) =>
    (await service.command({ op, space: sid, rev: 1, args: {} })).data as Record<string, any>
  assert.equal((await command('hello')).date, stamp)
  assert.equal((await command('open')).pulse.date, stamp)
  assert.equal((await command('hypotheses')).stats.active, 1)
  for (const action of [
    'create',
    'collect',
    'restore',
    'remove',
    'sample',
    'readBatch',
    'research',
    'backup',
    'testModel',
    'attachment',
    'unknown',
  ])
    await assert.rejects(command(action), /复核副本/)
  assert.equal(store.get(sid).rev, 1)
  assert.equal(store.list().length, 1)
})
