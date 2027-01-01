import { ReadingBatchError } from '../src/backend/ai/reading-error.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../src/backend/persistence/storage.ts'
import { IntelligenceQueue } from '../src/backend/ai/ai-queue.ts'
import type { Provider, ModelRequest, ModelResult, ProviderStatus } from '../src/backend/ai/codex.ts'
import { buildRequest, digest, splitText, validateReadings } from '../src/backend/ai/reading.ts'
import type { Reading } from '../src/backend/ai/reading.ts'
import { mergeReadings } from '../src/backend/ai/linker.ts'
import { estimate } from '../src/engines/decision/estimate.ts'
import { bridges } from '../src/core/intelligence.ts'
import { newDoc, makeProfile, makeClaim, commute, asState, day, newEntity } from '../src/core/model.ts'
import type { Evidence, State } from '../src/core/model.ts'
import { analyze, claimCheck, claimNature, evidenceSlice } from '../src/core/engine.ts'
import { relationScene, topicKey } from '../src/core/geometry.ts'
import { thresholdTest, tradeOff, changesBetween } from '../src/core/ai-reason.ts'
import { routes } from '../src/core/traces.ts'

const ready: ProviderStatus = {
  ready: true,
  mode: 'chatgpt',
  message: '已识别本机 ChatGPT 登录',
  version: 'test',
}
function blank(key = 's1'): Reading {
  return { key, summary: '来自虚构笔记', tags: ['资料'], nodes: [], observations: [], links: [], ideas: [] }
}
function read(text: string, key = 's1'): Reading {
  const r = blank(key)
  const match = text.match(/(青芦湾|江芦庭) (\d) 栋 (\d{3})/)
  if (!match) return r
  const name = match[1],
    building = name + ' ' + match[2] + ' 栋',
    target = building + ' ' + match[3]
  r.nodes.push(
    { name, kind: '小区', parent: '', quote: target },
    { name: building, kind: '楼栋', parent: name, quote: target },
    { name: target, kind: '房源', parent: building, quote: target },
  )
  for (const m of text.matchAll(
    /(购置总成本|挂牌价|建筑面积|晚高峰等电梯|夜间噪声|通勤) (\d+) (万|元|平方米|秒|分贝|分钟)/g,
  )) {
    const label = m[1],
      unit = m[3]
    r.observations.push({
      target: label === '晚高峰等电梯' ? building : target,
      label,
      value: +m[2],
      unit,
      quote: m[0],
      condition: '',
      nature: '事实',
    })
    if (label === '晚高峰等电梯')
      r.ideas.push({
        label: '晚高峰电梯等待时长',
        direction: '越低越好',
        unit,
        quote: m[0],
        reason: '影响晚间换乘',
        question: '是否同一时段实测？',
      })
  }
  if (text.includes('春晖站')) {
    r.nodes.push({ name: '春晖站', kind: '交通', parent: '', quote: '春晖站' })
    r.links.push({
      from: '春晖站',
      to: name,
      verb: '毗邻',
      polarity: '相关',
      condition: '',
      quote: name + '毗邻春晖站',
    })
  }
  return r
}
const paper = (text: string) => newDoc({ title: '原文', text })
const d1 = () =>
  paper(
    '青芦湾 2 栋 601 室。挂牌价 352 万，购置总成本 377 万。建筑面积 99 平方米。晚高峰等电梯 84 秒。青芦湾毗邻春晖站。',
  )
const d2 = () =>
  paper(
    '江芦庭 3 栋 502 室。挂牌价 381 万，购置总成本 421 万。建筑面积 120 平方米。晚高峰等电梯 21 秒。江芦庭毗邻春晖站。',
  )
function state(...docs: Evidence[]) {
  const p = makeProfile()
  p.metrics.forEach(m => (m.weight = 0))
  p.metrics[0].limit = 400
  return asState([p, ...docs])
}
function link(s: State, d: Evidence, r = read(d.text)) {
  return mergeReadings(s, d, [{ reading: r, text: d.text }], '受控返回')
}
function joined(...ds: Evidence[]) {
  let s = state(...ds)
  for (const d of ds) s = link(s, d).state
  return s
}
class Reader implements Provider {
  auth = ready
  sent: string[] = []
  f?: (req: ModelRequest) => Promise<ModelResult>
  async status() {
    return this.auth
  }
  answer(input: string): ModelResult {
    const data = JSON.parse(input.split('\n').at(-1)!)
    return {
      body: { readings: data.sources.map((p: { text: string; key: string }) => read(p.text, p.key)) },
      model: '队列测试',
      usage: { input: 10, output: 2 },
    }
  }
  async infer(req: ModelRequest) {
    this.sent.push(req.input)
    return this.f ? this.f(req) : this.answer(req.input)
  }
}
function setup() {
  const db = new Store(':memory:', false)
  const sid = db.newSpace('武汉市', '测试', true, 400)
  const provider = new Reader()
  const q = new IntelligenceQueue(db, provider, 60000)
  const close = () => {
    q.close()
    db.db.close()
  }
  const rev = () => db.get(sid).rev
  const data = () => asState(db.items(sid))
  return { db, sid, q, provider, close, rev, data }
}
test('初判与已核实判断分离，门槛、发现新指标、跨文档公共交通节点都有据可查', () => {
  const s = joined(d1(), d2())
  assert.equal(s.entities.length, 7)
  const { result: r, ideas } = estimate(s, day())
  assert.equal(r.leader?.entity.name, '青芦湾 2 栋 601')
  assert.equal(r.rows[1].gate, '拦截')
  assert(r.leader?.cells.some(c => c.flag === '初判' && c.val === 377))
  assert.equal(r.leader?.firm, 0)
  assert(analyze(s).rows.every(r => r.gate === '待核'))
  assert(!r.metrics.some(m => m.key === 'quote'))
  const idea = ideas.find(i => i.metric.label === '晚高峰电梯等候')!
  assert.deepEqual(idea.values, [84, 21])
  assert.deepEqual(idea.metric.levels, ['楼栋'])
  assert(!r.metrics.some(m => m.key === idea.metric.key))
  const building = estimate(s, day(), '楼栋')
  assert.equal(building.result.leader?.entity.name, '江芦庭 3 栋')
  assert.equal(building.result.leader?.match, '100')
  const id = topicKey(idea.metric.key)
  const graph = relationScene(s, r, id, false, true, false, false, ideas)
  assert.equal(graph.links.filter(l => l.to === id).length, 4)
  assert(graph.links.filter(l => l.to === id).every(l => l.hypothetical))
  assert.equal(bridges(s, day())[0].entity.name, '春晖站')
  assert.equal(bridges(s, day())[0].origins.size, 2)
  const claim = s.docs[0].claims.find(c => c.key === 'cost')!
  claim.check = '已核实'
  assert.equal(analyze(s).rows.find(t => t.entity.name.includes('青芦湾'))!.gate, '通过')
  assert.equal(claimCheck(s.docs[0], claim), '已核实')
  claim.check = '已否定'
  const next = link(s, s.docs[0]).doc
  assert.equal(next.claims.filter(c => c.key === 'cost').length, 1)
  assert.equal(next.claims.find(c => c.key === 'cost')?.check, '已否定')
})
test('原件整体已核实不能自动核准新读数和新关系，否定关系后路径消失', () => {
  const d = d1()
  d.check = '已核实'
  const s = joined(d)
  assert.equal(analyze(s).rows[0].gate, '待核')
  assert.equal(evidenceSlice(s.docs, true)[0].edges.length, 0)
  const edge = s.docs[0].edges[0]
  assert.equal(routes(analyze(s), edge.from).paths[0].steps[0].pending, true)
  edge.check = '已核实'
  s.docs[0].check = '待核实'
  assert.equal(evidenceSlice(s.docs, true)[0].edges.length, 1)
  edge.check = '已否定'
  assert.equal(routes(analyze(s), edge.from).paths.length, 0)
  assert(!relationScene(s, analyze(s), edge.from).links.some(l => l.doc))
})
test('传闻、预计、计划、否定、观点、时间缺失和冲突不会偷渡成分值', () => {
  for (const prefix of ['听说', '中介称', '明年预计', '去年', '如果开通后']) {
    const d = paper('青芦湾 2 栋 601。' + prefix + '购置总成本 368 万。')
    const s = joined(d)
    assert.notEqual(claimNature(s.docs[0], s.docs[0].claims[0]), '事实')
    assert.equal(estimate(s, day()).result.rows[0].gate, '待核')
  }
  const doc = d1()
  const s = joined(doc)
  s.docs[0].nature = '传闻'
  assert.equal(estimate(s, day()).result.rows[0].gate, '待核')
  s.docs[0].nature = '事实'
  s.docs[0].date = ''
  assert.equal(estimate(s, day()).result.rows[0].gate, '待核')
  s.docs[0].check = '已否定'
  assert.equal(estimate(s, day()).ideas.length, 0)
  const mixed = joined(d1(), paper('青芦湾 2 栋 601。购置总成本 413 万。'))
  const row = estimate(mixed, day()).result.rows[0]
  assert.equal(row.cells.find(c => c.metric.key === 'cost')!.flag, '冲突')
  assert.equal(row.gate, '待核')
})
test('对象对齐、数值、原句和单位逐项防错，成本不能借用同句中的挂牌价或单价', () => {
  const doc = paper(
    '青芦湾 2 栋 601。挂牌价 377 万，购置总成本 401 万。单价 2 万元/平方米。建筑面积 101 平方米。',
  )
  const r = read(doc.text)
  const core = r.observations[1]
  r.observations.push(
    { ...core, value: 377, quote: '挂牌价 377 万，购置总成本 401 万。' },
    { ...core, value: 2, quote: '单价 2 万元/平方米。' },
    { ...core, value: 399 },
    { ...core, unit: '欧元' },
    { ...core, quote: '购置总成本 401 万元。' },
    { ...core, label: '购置总成本', target: '青芦湾' },
  )
  r.nodes.push({ name: '异地小区', parent: '', kind: '小区', quote: '青芦湾' })
  r.ideas.push({
    label: '校区评分',
    unit: '分',
    quote: '不存在',
    reason: '推断',
    direction: '先调查',
    question: '？',
  })
  const result = link(state(doc), doc, r)
  assert.equal(result.omitted, 8)
  assert.deepEqual(
    result.doc.claims.map(c => c.value),
    [377, 401, 101],
  )
  assert(result.doc.claims.every(c => doc.text.includes(c.aiQuote!)))
  const cn = joined(paper('青芦湾 2 栋 601。购置总成本 3750000 元。'))
  const cost = cn.docs[0].claims.find(c => c.key === 'cost')!
  assert.deepEqual([cost.value, cost.unit], [375, '万'])
  assert.equal(estimate(cn, day()).result.rows[0].gate, '通过')
  const foreign = joined(paper('位于长沙市，青芦湾 2 栋 601。购置总成本 375 万。'))
  assert.equal(foreign.entities.length, 0)
  assert.equal(foreign.docs[0].claims.length, 0)
})
test('原文包含不同日期时保留快照，初判可回放，更新的待核快照与已有核实值冲突时保守停分', () => {
  const d = paper(
    '青芦湾 2 栋 601。' + day(-3) + '，购置总成本 410 万。' + day(-1) + '，购置总成本 386 万。',
  )
  const s = joined(d)
  assert.deepEqual(
    s.docs[0].claims.map(c => c.observedOn),
    [day(-3), day(-1)],
  )
  assert.equal(estimate(s, day(-2)).result.rows[0].gate, '拦截')
  assert.equal(estimate(s, day()).result.rows[0].gate, '通过')
  s.docs[0].claims[0].check = '已核实'
  assert.equal(estimate(s, day()).result.rows[0].gate, '待核')
  s.docs[0].claims[1].check = '已核实'
  assert.equal(analyze(s).rows[0].gate, '通过')
})
test('缺少门牌的单套挂牌限定在这份原件。均价、混合多套和相似信息不自动合并', () => {
  const text = '青芦湾业主自售这套，挂牌价 375 万，建筑面积 98 平方米。'
  const r = blank()
  r.nodes = [
    { name: '青芦湾', parent: '', quote: '青芦湾', kind: '小区' },
    { name: '本条房源', parent: '青芦湾', kind: '房源', quote: text },
  ]
  r.observations.push({
    target: '本条房源',
    nature: '事实',
    condition: '',
    label: '建筑面积',
    unit: '平方米',
    quote: '建筑面积 98 平方米',
    value: 98,
  })
  const docs = [paper(text), paper(text)]
  let s = state(...docs)
  for (const d of docs) s = link(s, d, r).state
  assert.equal(s.entities.filter(e => e.kind === '房源').length, 2)
  assert.notEqual(s.docs[0].claims[0].target, s.docs[1].claims[0].target)
  s = link(s, s.docs[0], r).state
  assert.equal(s.entities.filter(e => e.kind === '房源').length, 2)
  const mixed = paper(text + '另有两套，均价待定。')
  assert.equal(link(state(mixed), mixed, r).doc.claims.length, 0)
})
test('仅送选中的正文及必要名称，不含家庭设置值、其他原文、附件标识和备注', () => {
  const d = d1(),
    other = paper('其他私密正文')
  d.files = [{ hash: 'deadbeef', name: '原件名称', mime: 'text', size: 88 }]
  d.memo = '私密补记'
  d.origin = '个人通讯信息'
  const s = state(d, other)
  s.profile.goals = '家庭目标'
  s.profile.metrics[0].limit = 1876.66
  s.entities.push(newEntity('不关联地点', '配套'))
  const pieces = [{ doc: d, text: d.text, part: 0 }]
  const request = buildRequest(s, pieces)
  assert(request.input.includes(d.text))
  for (const term of [
    '其他私密正文',
    'deadbeef',
    '原件名称',
    '私密补记',
    '个人通讯信息',
    '家庭目标',
    '1876.66',
    '不关联地点',
  ])
    assert(!request.input.includes(term))
  assert.throws(() => validateReadings({ readings: [blank('s2')] }, pieces))
  assert.throws(() => validateReadings({ readings: [{ ...blank(), score: 99 }] }, pieces))
  assert.throws(() => validateReadings({ readings: [blank(), blank()] }, pieces))
  assert.equal(validateReadings({ readings: [read(d.text)] }, pieces).length, 1)
})
test('核对上级归属前，AI 推出的父子关系不能把已核实的观测带入正式判断', () => {
  const s = joined(d1())
  const p = s.profile
  const complex = s.entities.find(t => t.kind === '小区')!
  const noise = p.metrics.find(m => m.key === 'noise')!
  noise.weight = 30
  s.docs.push(
    newDoc({
      title: '核实的小区噪声',
      text: '相同测量范围',
      check: '已核实',
      claims: [makeClaim(complex.id, noise, 43, { tree: true })],
    }),
  )
  const field = () => analyze(s).rows[0].cells.find(c => c.metric.key === 'noise')!
  assert.equal(field().val, null)
  assert.equal(estimate(s, day()).result.rows[0].cells.find(c => c.metric.key === 'noise')!.flag, '初判')
  for (const node of s.entities) delete node.generated
  assert.equal(field().val, 43)
  const temp = joined(d1())
  temp.docs[0].check = '已否定'
  assert.equal(analyze(temp).rows.length, 0)
  assert.equal(relationScene(temp, analyze(temp), '').nodes.length, 0)
  assert(temp.entities.length > 0)
})
test('初判中的差异和门槛试算可复算，不回写家庭设置，不影响其他硬限制', () => {
  const s = joined(d1(), d2())
  const draft = estimate(s, day()).result
  const pair = tradeOff(draft)!
  assert(pair.text.includes('购置总成本少44万'))
  assert(pair.text.includes('建筑面积少21㎡'))
  const trial = thresholdTest(draft)!
  assert.equal(trial.next.gate, '通过')
  assert.equal(trial.next.cells.find(c => c.metric.key === 'cost')!.metric.limit, 421)
  assert.equal(s.profile.metrics.find(m => m.key === 'cost')!.limit, 400)
  const diff = changesBetween(draft, trial.after)
  assert(diff.revised && diff.changes.some(t => t.row.gate === '通过' && t.old.gate === '拦截'))
  assert.equal(analyze(s).ready.length, 0)
})
test('同一原件中的多个对象不会串用原句，值相同但归属含混时保留原文', () => {
  const left = d1(),
    right = d2()
  const text = left.text + right.text
  const d = paper(text),
    r = read(left.text),
    other = read(right.text)
  r.nodes.push(...other.nodes)
  r.observations.push(...other.observations)
  r.observations.push({ ...other.observations[1], target: r.nodes[2].name })
  const out = link(state(d), d, r)
  const costs = out.doc.claims.filter(c => c.key === 'cost')
  assert.deepEqual(
    costs.map(c => c.value),
    [377, 421],
  )
  assert.notEqual(costs[0].target, costs[1].target)
})
test('通勤按各成员地点独立匹配，泛指用时不能自动归给同地点的某个人', () => {
  const d = paper(
    '青芦湾 2 栋 601。小林上班到星桐园通勤 27 分钟。去镜湾大厦通勤 51 分钟。普通通勤 23 分钟。',
  )
  const s = state(d)
  const a = commute('小林', '星桐园', 40, 35),
    b = commute('小陶', '镜湾大厦', 20, 50)
  s.profile.metrics.push(a, b)
  const r = read(d.text)
  r.observations[0].label = a.label
  r.observations[1].label = b.label
  r.observations[2].label = b.label
  const result = link(s, d, r)
  assert.deepEqual(
    result.doc.claims.map(c => [c.key, c.value]),
    [
      [a.key, 27],
      [b.key, 51],
    ],
  )
  const draft = estimate(result.state, day()).result.rows[0]
  assert.equal(draft.blocked[0].metric.key, b.key)
  assert.equal(draft.cells.find(c => c.metric.key === a.key)!.weight, 2 / 3)
})
test('常见敏感号码、邮件和链接在出站前尽量遮盖，原件不改动，带掩码的引文不会取代原件', () => {
  const raw =
    '联系 138-0000-0000 或 fake@example.invalid，证件号 42010019900101999X。详见 https://example.invalid/?secret=flag'
  const d = paper(raw)
  d.title = raw
  const { input } = buildRequest(state(d), [{ doc: d, part: 0, text: raw }])
  for (const part of ['138-0000', 'fake@', '4201001990', 'secret=flag']) assert(!input.includes(part))
  assert.equal(d.text, raw)
  assert(input.includes('手机号已隐藏') && input.includes('证件号已隐藏'))
})
test('按空间授权、单次运行、自动排队、旧资料和仅本机保存隔离，备份不携带授权', async () => {
  const { db, q, provider, rev, sid, close, data } = setup()
  try {
    const first = d1()
    q.save(sid, rev(), { title: '先保存', put: [first] })
    q.act(sid, { action: 'enable', mode: 'chatgpt' })
    await q.work()
    assert.equal(provider.sent.length, 0)
    const local = paper('这句内容不得发送')
    q.save(sid, rev(), { title: '仅保存', understand: 'local', put: [local] })
    q.save(sid, rev(), { title: '添加新资料', put: [d2()] })
    await q.work()
    assert.equal(provider.sent.length, 1)
    assert(!provider.sent[0].includes(local.text))
    assert(!provider.sent[0].includes(first.text))
    assert.equal(data().docs.filter(d => d.ai).length, 1)
    q.act(sid, { action: 'run', ids: [first.id], base: rev() })
    await q.work()
    assert.equal(data().docs.filter(d => d.ai).length, 2)
    assert.equal((await q.status(sid)).requests, 2)
    assert.equal((await q.status(sid)).tokens, 24)
    const copy = db.importBackup(db.backup(sid))
    assert.equal((await q.status(copy)).enabled, false)
    assert.equal((await q.status(copy)).jobs.length, 0)
    assert.equal(asState(db.items(copy)).docs.filter(d => d.ai).length, 2)
    q.act(sid, { action: 'disable' })
    const one = paper('一次性授权')
    q.save(sid, rev(), { title: '只做一次', put: [one], understand: 'once', aiMode: 'chatgpt' })
    await q.work()
    assert(!(await q.status(sid)).enabled)
    assert.equal(provider.sent.length, 3)
    const changed = data().docs.find(d => d.id === first.id)!
    q.save(sid, rev(), { title: '改原文', put: [{ ...changed, text: '现在没有公开数据' }] })
    const now = data().docs.find(d => d.id === first.id)!
    assert(!now.ai && now.claims.length === 0 && !now.edges.length)
    assert.equal(provider.sent.length, 3)
  } finally {
    close()
  }
})
test('任务在途修改或删除原文后，不写回旧结果。新资料可安全跨过后台版本', async () => {
  const { q, provider, rev, sid, close, data } = setup()
  try {
    const old = d1(),
      other = d2()
    q.save(sid, rev(), { title: '自动阅读', put: [old, other], understand: 'on', aiMode: 'chatgpt' })
    provider.f = async req => {
      q.save(sid, rev(), { title: '只改其中一篇', put: [{ ...old, text: '修订版' }] })
      return provider.answer(req.input)
    }
    await q.work()
    let now = data()
    assert.equal(now.docs[0].text, '修订版')
    assert.equal(now.docs[0].ai, undefined)
    assert.equal(now.docs[1].ai?.digest, digest(other))
    assert(!now.entities.some(e => e.name.includes('青芦湾')))
    const base = rev() - 1
    assert.throws(() => q.save(sid, base, { title: '并发改同一原件', put: [other] }), /刚更新/)
    q.save(sid, base, { title: '同时新增独立资料', put: [paper('仍然可以顺利保存')], understand: 'local' })
    assert.equal(data().docs.length, 3)
    provider.f = async req => {
      q.save(sid, rev(), { title: '原文删除', drop: [old.id] })
      assert(req.signal.aborted)
      return provider.answer(req.input)
    }
    await q.work()
    assert(!data().docs.some(d => d.id === old.id))
  } finally {
    close()
  }
})
test('超出批次阈值时等待，授权后合批，失败暂停，可按原文续跑，取消可阻止晚到结果', async () => {
  const { q, provider, rev, sid, close, data } = setup()
  try {
    const docs = Array.from({ length: 21 }, (_, i) => paper('资料' + i))
    q.save(sid, rev(), { title: '大量', put: docs, understand: 'on', aiMode: 'chatgpt' })
    await q.work()
    assert.equal(provider.sent.length, 0)
    assert((await q.status(sid)).jobs.every(j => j.state === '待授权'))
    q.act(sid, { action: 'release', base: rev() })
    provider.f = async () => {
      throw Error('内部信息不应暴露')
    }
    await q.work()
    const status = await q.status(sid)
    assert.equal(status.jobs.filter(j => j.state === '失败').length, 5)
    assert.equal(status.jobs.filter(j => j.state === '已暂停').length, 16)
    assert(!JSON.stringify(status).includes('内部信息'))
    q.act(sid, { action: 'retry', base: rev() })
    provider.f = undefined
    await q.work()
    assert.equal(data().docs.filter(d => d.ai).length, 5)
    provider.f = async req => {
      q.act(sid, { action: 'cancel' })
      assert.equal(req.signal.aborted, true)
      return provider.answer(req.input)
    }
    await q.work()
    assert.equal(data().docs.filter(d => d.ai).length, 5)
    assert(!(await q.status(sid)).active)
  } finally {
    close()
  }
})
test('长文保留重叠与尾部，完成前不写入部分判断，重启后续跑，备份只保存完整结果', async () => {
  const { db, q, provider, rev, sid, data } = setup()
  const d = paper('前言' + '中间。'.repeat(3590) + d1().text)
  const split = splitText(d.text)
  assert.equal(split.length, 2)
  assert(split[1].startsWith(split[0].slice(-160)))
  q.save(sid, rev(), { title: '长文', put: [d], understand: 'on', aiMode: 'chatgpt' })
  await q.work()
  assert.equal((await q.status(sid)).jobs[0].completed, 1)
  assert(!data().docs[0].ai)
  q.close()
  const restarted = new IntelligenceQueue(db, provider, 60000)
  try {
    await restarted.work()
    assert.equal(data().docs[0].ai!.parts, 2)
    assert.equal(data().docs[0].claims.find(c => c.key === 'cost')?.value, 377)
    assert.equal(db.db.prepare('SELECT payload FROM ai_jobs').get()!.payload, '[]')
    assert.equal(provider.sent.length, 2)
  } finally {
    restarted.close()
    db.db.close()
  }
})
test('登录改变或缺失时停发，已在途任务重启后需用户确认，历史恢复关闭自动理解', async () => {
  const { db, q, provider, rev, sid, data } = setup()
  const d = d1()
  q.save(sid, rev(), { title: '测试登录', put: [d], understand: 'on', aiMode: 'chatgpt' })
  provider.auth = { ...ready, mode: 'api' }
  await q.work()
  assert.equal(provider.sent.length, 0)
  assert.equal((await q.status(sid)).enabled, false)
  assert.equal((await q.status(sid)).jobs[0].state, '已暂停')
  provider.auth = ready
  q.act(sid, { action: 'enable', mode: 'chatgpt' })
  q.act(sid, { action: 'retry', base: rev() })
  provider.f = async req => {
    q.close()
    return provider.answer(req.input)
  }
  await q.work()
  const next = new IntelligenceQueue(db, provider, 60000)
  try {
    const j = await next.status(sid)
    assert.equal(j.jobs[0].state, '已暂停')
    assert(!data().docs[0].ai)
    db.restore(sid, rev(), 1)
    next.restored(sid)
    assert.equal((await next.status(sid)).jobs.length, 0)
    assert.equal((await next.status(sid)).enabled, false)
  } finally {
    next.close()
    db.db.close()
  }
})

test('一篇仍有结构错误时，经确认才限制输出，原文不裁减，来源与核验规则不变', async () => {
  const { q, provider, rev, sid, close, data, db } = setup()
  let next: IntelligenceQueue | undefined
  try {
    const doc = d1()
    q.save(sid, rev(), { title: '虚构的短文', put: [doc], understand: 'on', aiMode: 'chatgpt' })
    provider.f = async () => {
      throw new ReadingBatchError('模型输出被截断。', 17)
    }
    await q.work()
    assert.ok((await q.status(sid)).jobs[0].message.includes('精简'))
    assert.equal(data().docs[0].ai, undefined)
    q.close()
    next = new IntelligenceQueue(db, provider, 60000)
    await next.work()
    assert.equal(provider.sent.length, 1)
    const confirm = () => next!.act(sid, { action: 'retry', base: rev(), ids: [doc.id] })
    provider.f = async req => {
      assert.match(req.input, /精简/)
      assert.match(JSON.stringify(req.schema), /"maxItems":12/)
      const reading = blank()
      reading.tags = Array(20).fill('虚构')
      return { ...provider.answer(req.input), body: { readings: [reading] } }
    }
    confirm()
    await next.work()
    assert.equal((await next.status(sid)).jobs[0].state, '失败')
    assert.equal(data().docs[0].ai, undefined)
    provider.f = undefined
    confirm()
    await next.work()
    assert.equal(provider.sent.length, 3)
    assert.equal(provider.sent.at(-1)!.split('\n').at(-1), provider.sent[0].split('\n').at(-1))
    assert.ok((await next.status(sid)).jobs[0].message.includes('精简'))
    assert.ok(data().docs[0].ai?.summary.includes('精简'))
    assert.ok(data().docs[0].claims.length > 0)
    assert.ok(data().docs[0].claims.every(c => c.check !== '已核实'))
  } finally {
    next?.close()
    close()
  }
})

test('批次遭截断或对应不全时不自动重发，重启后只按用户确认的单篇重试', async () => {
  for (const failure of ['截断', '漏条']) {
    const { q, provider, rev, sid, close, data, db } = setup()
    let next: IntelligenceQueue | undefined
    try {
      const docs = Array.from({ length: 4 }, (_, i) => paper('虚构整理材料' + i))
      q.save(sid, rev(), { title: '校验', put: docs, understand: 'on', aiMode: 'chatgpt' })
      provider.f = async req => {
        if (failure === '截断') throw new ReadingBatchError('模型输出被截断。', 47)
        return { ...provider.answer(req.input), body: { readings: [] } }
      }
      await q.work()
      await q.work()
      const state = await q.status(sid)
      assert.equal(state.tokens, failure === '截断' ? 47 : 12)
      assert.equal(provider.sent.length, 1)
      assert.ok(state.jobs.every(j => j.state === '失败' && j.message.includes('单篇')))
      assert.equal(data().docs.filter(x => x.ai).length, 0)
      q.close()
      next = new IntelligenceQueue(db, provider, 60000)
      await next.work()
      assert.equal(provider.sent.length, 1)
      provider.f = undefined
      next.act(sid, { action: 'retry', base: rev(), ids: docs.slice(0, 3).map(d => d.id) })
      for (let i = 0; i < 3; i++) {
        await next.work()
        assert.equal(JSON.parse(provider.sent.at(-1)!.split('\n').at(-1)!).sources.length, 1)
        assert.equal(data().docs.filter(d => d.ai).length, i + 1)
      }
      assert.equal((await next.status(sid)).jobs.filter(j => j.state === '失败').length, 1)
      assert.equal(provider.sent.length, 4)
    } finally {
      next?.close()
      close()
    }
  }
})
