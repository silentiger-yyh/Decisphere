import test from 'node:test'
import assert from 'node:assert/strict'
import { quoteLocator, windowLocator } from '../src/core/anchors.ts'
import { asState, newDoc, newEntity, makeClaim, makeProfile } from '../src/core/model.ts'
import { decide } from '../src/engines/decision/index.ts'
import { prepareResearch, validateResearch, validateBatch } from '../src/engines/cognition/synthesis.ts'
import { masked } from '../src/backend/ai/reading.ts'

test('原文坐标 · 保留 UTF-16 偏移，拒绝跨段拼接、断开的编号、残缺数字和重复句', () => {
  const raw = '🐟虚构。空气流量  23 升。重复词条，重复词条。器号 X 38。'
  const locate = quoteLocator(raw),
    hit = locate('空气流量23 升')!
  assert.equal(raw.slice(hit.start, hit.end), '空气流量  23 升')
  assert.equal(hit.alignment, '空白差异')
  for (const q of ['3 升', '器号 X38', '重复词条', '空气流量  2', '空气流量  33 升', '空气流量23升。器号'])
    assert.equal(locate(q), undefined, q)
  assert.equal(quoteLocator('长度 1 23 厘米')('长度123厘米'), undefined)
  assert.equal(quoteLocator('前一段\n\n后一段')('前一段后一段'), undefined)
  const second = raw.lastIndexOf('重复词条')
  assert.equal(windowLocator(raw, '重复词条', second)('重复词条')?.start, second)
  assert.equal(windowLocator(raw, '重复词条')('重复词条'), undefined)
  assert.ok(!windowLocator('一次通知。未提供内容', '一次通知', 0)('未提供内容'))
})
test('脱敏窗口 · 原文偏移不随掩码长度漂移，不能跨过遮盖内容', () => {
  const raw = '示例邮箱 mail@example.test。夜间货梯  22 秒。'
  const locate = windowLocator(raw, masked(raw))
  const q = locate('夜间货梯22秒')!
  assert.equal(q.start, raw.indexOf('夜间'))
  assert.equal(q.quote, '夜间货梯  22 秒')
  assert.ok(!locate('示例邮箱[邮箱已隐藏]。夜间货梯'))
  assert.ok(!locate('示例邮箱。夜间货梯'))
  assert.ok(!locate('mail@example.test'))
})
const sourceA = '风机甲。出风量： 18 升。晚班噪声较低。'
const sourceB = '风机乙。出风量： 31 升。只在白班测量。'
const ref = (source: string, quote: string, role = '支持', measurement = '') => ({
  source,
  quote,
  role,
  measurement,
})
const refs = [ref('s1', '出风量：18升'), ref('s1', '晚班噪声较低'), ref('s2', '出风量： 31 升')]
function exercise(a = sourceA, b = sourceB) {
  const docs = [a, b].map((text, i) => newDoc({ title: '虚构工坊 ' + i, text }))
  const s = asState([makeProfile(), ...docs])
  const d = decide(s, 1)
  const request = prepareResearch(s, d, [], [], [], masked, {
    phase: '通读',
    items: docs.map(doc => ({ doc, text: masked(doc.text) })),
  })
  const finding = {
    title: '出风量的测量条件',
    explanation: 's1的出风量比s2低。',
    check: '用同一台仪表复测。',
    references: refs,
    label: '供风均匀度',
    unit: '分',
    direction: '先调查',
  }
  const run = (changes: Partial<typeof finding> = {}) =>
    validateResearch({ findings: [{ ...finding, ...changes }] }, request, s)
  return { s, request, run, docs }
}
test('证据 · 同源分段逐段回指，独立性按来源链计算；多次重复不投票', () => {
  const { run, docs } = exercise()
  const result = run({ references: [...refs, refs[0]] })
  assert.equal(result.rejected, 0)
  const link = result.links[0]
  assert.equal(link.anchors.length, 3)
  assert.equal(link.support?.origins, 2)
  assert.equal(link.support?.comparisons[0].delta, -13)
  assert.equal(result.ideas[0].origins, 2)
  assert.equal(result.ideas[0].trial, false)
  for (const r of link.anchors)
    assert.equal(docs.find(d => d.id === r.doc)!.text.slice(r.start, r.end), r.quote)
  assert.equal(run({ references: refs.slice(0, 2) }).links.length, 0)
  assert.equal(run({ references: [...refs, { ...refs[0], role: '反例' }] }).links.length, 0)
  assert.equal(run({ references: [...refs, { ...refs[1], source: 's55' }] }).links.length, 0)
  assert.equal(run({ references: [...refs, { ...refs[0], measurement: 'm2' }] }).links.length, 0)
  assert.equal(
    run({ references: refs.map(r => ({ ...r, role: '反例' })) }).links[0].support?.status,
    '有反证或前提',
  )
})
test('语义边界 · 引文确实存在也不能推出错误数字、缺失来源、相反方向或确定身份', () => {
  const { run } = exercise()
  for (const explanation of [
    's1的出风量比s2高。',
    '出风量达到 33 升。',
    's3的出风量偏低。',
    '出风量相近，一定是同一套。',
    '可以确认已经验收。',
    '海面出现向西流动的暖流。',
  ]) {
    const r = run({ explanation })
    assert.equal(r.links.length, 0, explanation)
    assert.equal(r.ideas.length, 0)
    assert.equal(r.reviews?.[0].stage, '依据')
  }
  assert.equal(run({ title: '同一项目的测量', explanation: '出风量来自不同项目。' }).links.length, 0)
  const week = exercise('风机周一 07:00 启动', '风机周二 07:00 检查')
  const r = week.run({
    title: '风机时段重合',
    references: week.docs.map((d, i) => ref('s' + (i + 1), d.text)),
    explanation: '两条风机记录的时间相同。',
  })
  assert.equal(r.links.length, 0)
})
test('证据 · 可按原句定位概念，拒绝旧版本、局部删改、停用或切换隐私属性后的响应', () => {
  const { s, request, run, docs } = exercise()
  const batch = () =>
    validateBatch(
      {
        findings: [],
        facets: [{ source: 's1', quote: '出风量：18升', concept: '风量', condition: '', probe: '设备' }],
      },
      request,
      s,
      '通读',
    )
  assert.equal(batch().facets[0].quote, '出风量： 18 升')
  docs[0].localOnly = true
  assert.throws(() => run(), /变更/)
  assert.throws(batch, /变更/)
  docs[0].localOnly = false
  docs[0].text = '新通知'
  assert.throws(() => run(), /变更/)
})
test('读数编号 · 数值引用须带上完整限定词，作用域只归给对应对象', () => {
  const p = makeProfile(),
    one = newEntity('例甲'),
    two = newEntity('例乙')
  const docs = [one, two].map((e, i) => {
    const q = '仅早班传送耗时 ' + (i + 3) + ' 秒'
    return newDoc({
      title: '虚构实测' + i,
      targets: [one.id, two.id],
      text: e.name + '。' + q,
      claims: [
        makeClaim(e.id, { key: 'belt', label: '传送耗时', unit: '秒' }, i + 3, {
          quote: q,
          check: '已核实',
        }),
      ],
    })
  })
  const s = asState([p, one, two, ...docs]),
    job = prepareResearch(s, decide(s, 1), [], [], [], masked, {
      phase: '通读',
      items: docs.map(doc => ({ doc, text: masked(doc.text) })),
    })
  const references = docs.map((d, i) => ref('s' + (i + 1), d.claims[0].quote, '支持', 'm1'))
  const run = () =>
    validateResearch(
      {
        findings: [
          {
            title: '传送耗时',
            explanation: '早班传送耗时有差别',
            check: '再测一次',
            label: '',
            direction: '先调查',
            unit: '',
            references,
          },
        ],
      },
      job,
      s,
    )
  assert.equal(run().links[0].support?.comparisons[0].delta, -1)
  const published = job.outgoing().sources
  for (const [i, src] of published.entries()) {
    const pointer = src.observations[0]
    assert(pointer.quoteRef)
    assert(src.quotes[pointer.quoteRef].includes(docs[i].claims[0].quote))
    references[i].quote = pointer.quoteRef
    references[i].measurement = pointer.id
  }
  assert.equal(run().links[0].support?.comparisons[0].delta, -1)
  references[0].quote = references[1].quote
  assert.equal(run().rejected, 1)
  references[0].quote = docs[0].claims[0].quote.slice(3)
  assert.equal(run().rejected, 1)
})
test('语义边界 · 来源内核数，可复算差值，不能交换数字、偷偷换单位或借另一条引文', () => {
  const { run } = exercise()
  assert.equal(run({ explanation: 's1出风量为18升，s2出风量为31升。' }).links.length, 1)
  assert.equal(run({ explanation: 's1与s2出风量相差13升。' }).links.length, 1)
  for (const explanation of [
    's1出风量为31升，s2出风量为18升。',
    's1的出风量是18吨。',
    's1与s2出风量相差31升。',
    's1与s2出风量相差13吨。',
  ]) {
    const result = run({ explanation })
    assert.equal(result.rejected, 1, explanation)
    assert.equal(result.reviews![0].stage, '依据')
  }
})

test('比较陈述 · 即使没有写来源编号，相等与不等也必须服从同口径原句', () => {
  const { run } = exercise()
  for (const title of ['同出风量的两台风机', '风机的出风量一样', '出风量相等，噪音有别']) {
    const r = run({ title, explanation: '两组出风量来自不同班次。' })
    assert.equal(r.links.length, 0)
    assert.match(r.reviews?.[0].reason ?? '', /相等/)
  }
  for (const title of [
    '出风量不同',
    '出风量是否相同？',
    '出风量不一定相同',
    '并非同出风量',
    '出风量大致相同',
  ])
    assert.equal(run({ title }).links.length, 1, title)
  const m = exercise('柜甲。托盘面积：11㎡。', '柜乙。托盘面积：16㎡。')
  const refs2 = m.docs.map((d, i) => ref('s' + (i + 1), d.text))
  assert.equal(
    m.run({ title: '同面积的差异', explanation: '托盘面积需要实测。', references: refs2 }).links.length,
    0,
  )
  assert.equal(
    m.run({ title: '同面积段的样本', explanation: '托盘面积需要实测。', references: refs2 }).links.length,
    1,
  )
  const same = exercise('灯具甲。功耗：21瓦。', '灯具乙。功耗：21瓦。')
  for (const [title, n] of [
    ['功耗相同', 1],
    ['两灯功耗不等', 0],
  ] as const)
    assert.equal(
      same.run({
        title,
        explanation: '灯具功耗需要核对。',
        references: same.docs.map((d, i) => ref('s' + (i + 1), d.text)),
      }).links.length,
      n,
    )
})

test('片段编号仅限本请求本来源，原句与编号走相同的语义、读数和坐标核验', () => {
  const { s, request, run, docs } = exercise()
  const [a, b] = request.outgoing().sources
  const id = (src: typeof a, term: string) =>
    Object.keys(src.quotes).find(k => src.quotes[k].includes(term))!
  const x = id(a, '出风量'),
    y = id(b, '出风量'),
    z = id(a, '晚班')
  assert.match(x, /^@s1\.[0-9]+$/)
  const result = run({ references: [ref(a.key, x), ref(b.key, y)] })
  assert.equal(result.links.length, 1)
  for (const r of result.links[0].anchors) {
    assert.equal(r.quote, docs.find(d => d.id === r.doc)!.text.slice(r.start, r.end))
    assert(!r.quote.includes('@'))
  }
  for (const q of [y, x + 'xyz', x + ' ' + z, '@s1.0', '@s1.99000']) {
    assert.equal(run({ references: [ref(a.key, q), ref(b.key, y)] }).links.length, 0)
  }
  assert.equal(run({ references: [ref(a.key, z, '支持', 'm1'), ref(b.key, y)] }).links.length, 0)
  const quote = (source: string, quote: string) => ({
    source,
    quote,
    concept: '夜班感受',
    condition: '风机运转',
    probe: '低速',
  })
  const r = validateBatch({ findings: [], facets: [quote('s1', z), quote('s2', x)] }, request, s, '通读')
  assert.equal(r.facets.length, 1)
  assert.equal(r.facets[0].quote, a.quotes[z])
  const masked = exercise(
    '虚构的地址 person@example.invalid。🌗夜间回声较小。\n反复出现的观察记录。\n反复出现的观察记录。',
  ).request.outgoing()
  assert.deepEqual(Object.values(masked.sources[0].quotes), ['🌗夜间回声较小。'])
})
