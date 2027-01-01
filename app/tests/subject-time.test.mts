import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeReadings } from '../src/backend/ai/linker.ts'
import { buildRequest, validateReadings } from '../src/backend/ai/reading.ts'
import type { Reading } from '../src/backend/ai/reading.ts'
import { asState, makeProfile, newDoc, newEntity, itemSchema, toItems } from '../src/core/model.ts'
import { statementAt } from '../src/core/statement.ts'
import { observe } from '../src/engines/cognition/observe.ts'
import { ingest } from '../src/engines/cognition/intake.ts'
import { subjectProblem } from '../src/engines/cognition/subject.ts'

const owner = '虚构星屿台'
const offer = '报价 427 万，建面 87 平方米'
const read = (text: string, excerpt = text): Reading => ({
  key: 's1',
  summary: '虚构练习',
  tags: [],
  nodes: [
    { kind: '小区', name: owner, parent: '', quote: owner },
    { kind: '房源', name: '本条房源', parent: owner, quote: excerpt },
  ],
  ideas: [],
  links: [],
  observations: [
    {
      target: '本条房源',
      value: 427,
      unit: '万',
      label: '报价',
      quote: '报价 427 万',
      nature: '事实',
      condition: '',
    },
    {
      target: '本条房源',
      value: 87,
      unit: '平方米',
      label: '建面',
      quote: '建面 87 平方米',
      nature: '事实',
      condition: '',
    },
  ],
})
function build(body: string, excerpt?: string, local = false) {
  const text = owner + '。' + body,
    d = newDoc({ title: '纯虚构练习', text, check: '已核实' })
  const s = asState([makeProfile(), d])
  if (local) {
    const a = ingest({ ...s, docs: [] }, [d])
    s.docs = a.docs
    s.entities = a.entities
  }
  const parts = [{ reading: read(text, excerpt), text }]
  const r = mergeReadings(s, s.docs[0], parts, 'test')
  for (const item of toItems(r.state)) itemSchema.parse(item)
  return { ...r, parts }
}

test('对象作用域 · 记录形态和确切属性足以提出临时对象，不能按相同的值并户', () => {
  for (const suffix of [
    '。',
    '。另有设备保养说明。',
    '，厨房面积 11 平，卧室面积 19 平。',
    '。楼盘显示暂无在售。',
  ]) {
    const r = build(offer + suffix)
    assert.equal(r.doc.claims.length, 2)
    assert.ok(r.doc.claims.every(c => c.check === '待核实' && c.nature === '事实'))
    assert.equal(r.added.filter(x => x.listingDoc === r.doc.id).length, 1)
    if (suffix.includes('在售')) assert.match(r.doc.ai!.summary, /是否仍可交易/)
    const repeat = mergeReadings(r.state, r.doc, r.parts, 'test')
    assert.equal(repeat.added.length, 0)
    assert.equal(repeat.doc.claims.length, 2)
    const other = newDoc({ title: '另一份虚构练习', text: r.doc.text })
    const merged = mergeReadings({ ...r.state, docs: [r.doc, other] }, other, r.parts, 'test')
    assert.notEqual(merged.doc.claims[0].target, r.doc.claims[0].target)
  }
  const local = build('虚构云湾。' + offer, undefined, true)
  assert.equal(local.doc.claims.length, 2)
  assert.equal(local.state.entities.filter(e => e.kind === '小区').length, 1)
})
test('对象作用域 · 不能把否定、另一套、附属空间、汇总、预期和孤立称谓当成唯一对象', () => {
  for (const t of [
    '并非本套。' + offer,
    '另一套' + offer,
    '已经有两套，' + offer,
    offer + '。另有一套。',
    offer + '，报价 533 万。',
    offer + '，建面 77 平。',
    '小区均价。' + offer,
    '已下架。' + offer,
    '如果' + offer,
    '购房预算上限。' + offer,
    '本套报价 427 万，厨房面积 9 平。',
    '本套报价 427 万，可改三房。',
    '报价 427 万元/平方米，建面 87 平方米。',
  ]) {
    const r = build(t)
    assert.equal(r.doc.claims.length, 0, t)
    assert.equal(r.added.filter(e => e.kind === '房源').length, 0, t)
    assert.ok(r.doc.ai?.review?.length, t)
  }
  assert.equal(build(offer, '报价 427 万').doc.claims.length, 0)
})
test('作用域判定与具体业务名词无关，缺少一列或出现互斥值时保留待核', () => {
  const p = {
    parent: true,
    competing: false,
    excluded: false,
    signals: [
      { group: '功率', value: '8', start: 0, end: 2 },
      { group: '续航', value: '16', start: 4, end: 6 },
    ],
    excerpt: [0, 7] as [number, number],
    required: ['功率', '续航'],
  }
  assert.equal(subjectProblem(p), '')
  assert.ok(subjectProblem({ ...p, excerpt: [0, 5] }))
  assert.ok(subjectProblem({ ...p, signals: [...p.signals, { ...p.signals[0], value: '9' }] }))
})
test('时点 · 属性日期、历史报价、观测日期与修订不互相污染', () => {
  for (const field of [
    '竣工时间为2016年',
    '2016年3月7日建成',
    '制造于2016年',
    '注册日期 2016-03-07',
    '交付年份 2016年',
  ]) {
    for (const sep of ['。', '，', '；', ' | ']) {
      const text = field + sep + offer
      const scope = statementAt(text, text, 427)!
      assert.equal(scope.observed, '', text)
      assert.equal(scope.forecast, false, text)
      const merged = build(text)
      const attribute = field.startsWith('交付') ? 'handoverYear' : 'builtYear'
      assert.deepEqual(
        merged.doc.claims.filter(c => c.key !== attribute).map(c => c.key),
        ['quote', 'area'],
        text,
      )
      assert.ok(
        merged.doc.claims
          .filter(c => c.key === attribute)
          .every(c => c.value === 2016 && c.extraction === '原句' && c.check === '待核实'),
      )
      assert.ok(
        merged.doc.claims.every(c => !c.observedOn && c.nature === '事实'),
        text,
      )
    }
  }
  const text = '2012年建成，2024-11-22，报价 391 万，2024-12-19 报价 368 万，目前报价 356 万'
  for (const [n, date] of [
    [391, '2024-11-22'],
    [368, '2024-12-19'],
    [356, ''],
  ] as const) {
    assert.equal(statementAt(text, text, n)?.observed, date)
    assert.equal(statementAt(text, '报价 ' + n + ' 万', n)?.observed, date)
  }
  assert.equal(statementAt('2025-02-30 报价 356 万', '报价 356 万', 356)?.observed, null)
  assert.equal(statementAt('2021年报价 356 万', '报价 356 万', 356)?.forecast, true)
  const prior = '去年报价 391 万，现在报价 368 万'
  assert.equal(statementAt(prior, '报价 391 万', 391)?.forecast, true)
  assert.equal(statementAt(prior, '报价 368 万', 368)?.forecast, false)
})
test('AI 与离线读数就时点、转述、否定和条件保持保守', () => {
  const a = build('2025年6月2日，' + offer)
  assert.ok(a.doc.claims.every(c => c.observedOn === '2025-06-02'))
  for (const [prefix, kind] of [
    ['中介说，', '传闻'],
    ['去年，', '推断'],
    ['开通后，', '推断'],
  ]) {
    const r = build(prefix + offer)
    assert.equal(r.doc.claims.length, 2)
    assert.ok(r.doc.claims.every(c => c.nature === kind))
  }
  const home = newEntity('虚构屋', '房源')
  const claims = observe(
    '建成于2010年，2024年2月7日，报价 388 万，2025年2月5日，报价 366 万',
    home,
    makeProfile().metrics,
  )
  assert.deepEqual(
    claims.filter(c => c.key === 'quote').map(c => c.observedOn),
    ['2024-02-07', '2025-02-05'],
  )
  assert.ok(!build('原记录有误，' + offer).doc.claims.length)
})

test('唯一父节点可以定位描述性称谓，楼层、地址和错误引文不能获得房号身份', () => {
  const text = owner + '。虚构森灯路 765 号，中楼层，' + offer + '。'
  const inspect = (name: string, parentQuote: string, quote = text) => {
    const doc = newDoc({ text, title: '虚构资料' })
    const r = read(text)
    r.nodes[0].quote = parentQuote
    Object.assign(r.nodes[1], { name, quote })
    for (const c of r.observations) c.target = name
    return mergeReadings(asState([makeProfile(), doc]), doc, [{ text, reading: r }], '测试')
  }
  const name = owner + ' 中楼层 87 平方米'
  const ok = inspect(name, '')
  assert.ok(ok.doc.claims.length === 2)
  const temp = ok.added.find(e => e.kind === '房源')!
  assert.equal(temp.listingDoc, ok.doc.id)
  assert.notEqual(temp.name, name)
  assert.deepEqual(temp.aliases, [])
  for (const bad of [
    inspect(name, '虚构的错误引文'),
    inspect('虚构森灯路 765 号', owner),
    inspect(name, owner, '这段话不在文中'),
    inspect(owner + ' 1205 室', owner),
  ]) {
    assert.equal(bad.added.filter(x => x.kind === '房源').length, 0)
    assert.equal(bad.doc.claims.length, 0)
  }
})
test('批次约束 · 请求端限定篇数和来源集合，返回端仍逐条核查，不能借用另一条的结果', () => {
  const pieces = ['练习甲', '练习乙', '练习丙'].map(text => ({ doc: newDoc({ text }), text, part: 0 }))
  const req = buildRequest(asState([makeProfile()]), pieces)
  const list = (req.schema.properties as any).readings
  assert.equal(list.minItems, 3)
  assert.equal(list.maxItems, 3)
  assert.deepEqual(list.items.properties.key.enum, ['s1', 's2', 's3'])
  const data = pieces.map((p, i) => ({ ...read(p.text), key: 's' + (i + 1) }))
  assert.throws(() => validateReadings({ readings: data.slice(0, -1) }, pieces))
  assert.throws(() => validateReadings({ readings: [data[0], data[0], data[2]] }, pieces))
})
test('连续数列不是单值，裁掉前文也不能升格，单个对象多次实测仍可取中位数', () => {
  const phrase = '托盘甲乙丙的边长依次为 25 / 47 / 61 米'
  const text = owner + '。' + offer + '。' + phrase + '。'
  for (const q of [phrase, '61 米']) {
    const doc = newDoc({ text, title: '虚构资料' })
    const r = read(text)
    r.observations.push({ ...r.observations[0], label: '托盘边长', unit: '米', value: 61, quote: q })
    const out = mergeReadings(asState([makeProfile(), doc]), doc, [{ text, reading: r }], '测试')
    assert.equal(out.doc.claims.length, 2)
    assert.match(out.doc.ai!.summary, /共用单位/)
  }
  const item = newEntity('虚构仓库', '房源')
  assert.equal(observe(phrase, item, []).length, 0)
  assert.equal(observe('转运耗时三次依次为 6 / 8 / 7 分钟', item, [])[0]?.value, 7)
  const past = statementAt('听说，2023年8月4日，' + offer, '报价 427 万', 427)!
  assert.equal(past.observed, '2023-08-04')
  assert.equal(past.report, true)
})

test('无身份的属性提议不会阻断唯一主体，同句复读不跨段、不覆盖原判断，撤销时一并撤回', async () => {
  const { dropAuto } = await import('../src/core/intelligence.ts')
  const text = owner + '。' + offer + '，标注竣工年份 2022 年。附近地标交付年份 2002 年。'
  const doc = newDoc({ text, title: '虚构的对象' })
  const r = read(text, offer)
  const token = owner + ' 87 平米'
  r.nodes[1].name = token
  r.nodes.push(
    { kind: '小区', name: owner + ' 2022 年', parent: owner, quote: '标注竣工年份 2022 年' },
    { kind: '房源', name: owner + ' 绿化', parent: owner, quote: '绿化' },
  )
  r.observations = r.observations.slice(0, 1).map(c => ({ ...c, target: token }))
  const run = () => mergeReadings(asState([makeProfile(), doc]), doc, [{ text, reading: r }], '虚构')
  const x = run()
  assert.equal(x.added.filter(e => e.kind === '房源').length, 1)
  assert.deepEqual(x.doc.claims.map(c => c.key).sort(), ['area', 'builtYear', 'quote'])
  assert.equal(x.doc.claims.filter(c => c.extraction === '原句').length, 2)
  assert.equal(dropAuto(x.doc).claims.length, 0)
  r.nodes.push({ kind: '房源', name: '本条房源', parent: owner, quote: offer })
  assert.equal(run().doc.claims.length, 0)
})

test('已有同名前缀也不得补齐截掉限定成分的声明', () => {
  const text = owner + '（内庭）｜' + offer
  const doc = newDoc({ text, title: '虚构组团的记录' })
  const known = newEntity(owner, '小区')
  for (const label of [owner, owner + '（内庭）', '']) {
    const r = read(text, offer)
    r.nodes[0].quote = label
    const output = mergeReadings(asState([makeProfile(), known, doc]), doc, [{ text, reading: r }], '虚构')
    assert.equal(output.added.filter(e => e.kind === '房源').length, 0)
    assert.equal(output.doc.claims.length, 0)
  }
})

test('名称是原文指称 · 限定字词全保留才可恢复括注，近似匹配不能改写凭据', () => {
  const run = (surface: string, requested: string, anchor = surface) => {
    const text = surface + '。' + offer + '。'
    const doc = newDoc({ text, title: '纯虚构的称谓' })
    const r = read(text, offer)
    r.nodes[0] = { ...r.nodes[0], name: requested, quote: anchor }
    r.nodes[1].name = requested + ' 87 平方米'
    r.nodes[1].parent = requested
    for (const c of r.observations) c.target = r.nodes[1].name
    return mergeReadings(asState([makeProfile(), doc]), doc, [{ text, reading: r }], '虚构')
  }
  const raw = owner + '（南组团）'
  const label = owner + '南组团'
  const restored = run('位置：' + raw + '，坐北朝南', label)
  assert.equal(restored.doc.claims.length, 2)
  const site = restored.added.find(e => e.kind === '小区')!
  assert.equal(site.name, raw)
  assert.equal(site.aliases.length, 0)
  assert.ok(restored.doc.ai?.review?.some(m => m.includes('括')))
  for (const v of [
    run(raw, owner),
    run(raw, owner + '北组团'),
    run(raw, label, label),
    run(raw + '，' + label, label),
    run(owner + '（南组团', label),
    run(owner + '（南）｜组团', label),
    run(owner + '1（2）', owner + '12'),
  ])
    assert.equal(v.added.filter(e => e.kind === '房源').length, 0)
  const partial = run('虚构投资' + owner + ' | 分栏', owner)
  assert.ok(partial.doc.ai?.review?.some(m => m.includes('全称')))
  assert.ok(!partial.added.some(e => e.name === '虚构投资' + owner))
})

test('测量归属 · 单条记录的字段不能扩展到上级，上级专属信息不能反向补入单条', () => {
  function attach(tail: string, target: string, short = false) {
    const token = '本条房源'
    const y = '交付年份 2017 年'
    const text = owner + '。' + offer + '，' + tail + y + '。'
    const doc = newDoc({ text, title: '虚构的归属练习' })
    const r = read(text, offer)
    r.observations.push({
      target: target || token,
      value: 2017,
      unit: '年',
      label: '交付年份',
      nature: '事实',
      condition: '',
      quote: short ? y : text,
    })
    const output = mergeReadings(asState([makeProfile(), doc]), doc, [{ text, reading: r }], '虚构')
    const times = output.doc.claims.filter(c => c.key === 'handoverYear')
    return {
      targets: times.map(c => output.state.entities.find(x => x.id === c.target)!.kind),
      times,
      review: output.doc.ai?.review,
    }
  }
  for (const short of [true, false]) {
    const under = attach('', owner, short)
    assert.deepEqual(under.targets, ['房源'])
    assert.equal(under.times[0].extraction, '原句')
    assert.ok(under.review?.some(m => m.includes('上级')))
    assert.deepEqual(attach('小区整体', owner, short).targets, ['小区'])
    assert.deepEqual(attach('小区整体', '', short).targets, [])
    assert.deepEqual(attach('隔壁楼盘', '', short).targets, [])
    assert.deepEqual(attach('隔壁楼盘', owner, short).targets, [])
    assert.deepEqual(attach('该套', '', short).targets, ['房源'])
  }
})

test('临时对象协议 · 带上级的局部引用和裸引用共用本条身份，不能借后缀伪造身份', () => {
  const localToken = '本条房源'
  const join = (key: string, parent = owner, tail = '', extra = false) => {
    const text = owner + '。' + offer + '。' + tail
    const doc = newDoc({ text, title: '虚构的临时对象' })
    const r = read(text, offer)
    Object.assign(r.nodes[1], { name: key, parent })
    r.observations[0].target = key
    if (extra) r.nodes.push({ kind: '房源', name: localToken, parent: owner, quote: offer })
    return {
      ...mergeReadings(asState([makeProfile(), doc]), doc, [{ text, reading: r }], '虚构'),
      subjectCase: [key, parent, tail, extra].join(' / '),
    }
  }
  for (const sep of [' ', ' · ', '｜', ' / ']) {
    const r = join(owner + sep + localToken)
    const found = r.added.filter(e => e.kind === '房源')
    assert.equal(found.length, 1)
    assert.equal(found[0].listingDoc, r.doc.id)
    assert.equal(found[0].aliases.length, 0)
    assert.ok(!found[0].name.includes(localToken))
    assert.equal(r.doc.claims.length, 2)
    assert.ok(r.doc.claims.every(c => c.target === found[0].id && c.ai === '新增' && !c.extraction))
  }
  const key = owner + ' · ' + localToken
  for (const r of [
    join('虚构乙园 · ' + localToken),
    join(key, '虚构乙园'),
    join(key, owner, '还有一套。'),
    join(key + ' 车库'),
    join(owner + ' 666号 ' + localToken),
    join(key, owner, '', true),
  ]) {
    assert.equal(r.added.filter(e => e.kind === '房源').length, 0, r.subjectCase)
    assert.equal(r.doc.claims.length, 0)
  }
})

test('单条作用域独立取证 · 读者漏掉归属时仅补录原文同句的明确值，保留不确定和否定', () => {
  const text = owner + '。' + offer + '，户型三室。隔壁的日照 11 小时。'
  const doc = newDoc({ text, title: '虚构测例' })
  const r = read(text, offer)
  const run = () => mergeReadings(asState([makeProfile(), doc]), doc, [{ text, reading: r }], '测试')
  r.observations.forEach(c => (c.target = '不存在的目标'))
  const a = run()
  assert.deepEqual(a.doc.claims.map(c => c.key).sort(), ['area', 'layoutRooms', 'quote'])
  assert.ok(a.doc.claims.every(c => c.aiQuote && text.includes(c.aiQuote) && c.check === '待核实'))
  r.observations[0].nature = '传闻'
  assert.ok(!run().doc.claims.some(c => c.key === 'quote'))
  doc.nature = '传闻'
  assert.equal(run().doc.claims.length, 0)
})
