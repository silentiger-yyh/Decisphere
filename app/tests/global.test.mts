import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nearest, scalar } from '../src/engines/memory/neighbors.ts'
import { normalize } from '../src/engines/memory/contract.ts'
import { CpuMatrix } from '../src/backend/adapters/matrix.ts'
import { day, newDoc } from '../src/core/model.ts'
import { groupSources } from '../src/core/engine.ts'
import { overlap } from '../src/engines/cognition/discovery/conditions.ts'
import { explore } from '../src/engines/cognition/discovery/atlas.ts'
import { explainTrail } from '../src/engines/cognition/discovery/trails.ts'
import { collectSegments } from '../src/engines/cognition/discovery/corpus.ts'
import { roster, planFirst } from '../src/engines/cognition/discovery/reading.ts'
import { masked } from '../src/backend/ai/reading.ts'

test('全段相似度 · 分块和单对标量相同，增量、删减和全量重建一致', async () => {
  const matrix = new CpuMatrix()
  const initial = new Map(
    Array.from(
      { length: 280 },
      (_, i) =>
        [
          String(i),
          normalize(Float32Array.from({ length: 23 }, (_, j) => Math.sin(i * 61 + j * j))),
        ] as const,
    ),
  )
  try {
    const actual = await nearest(initial, matrix)
    assert.equal(actual.pairs, 39060)
    const base = await nearest(initial, scalar)
    const close = (x: typeof actual, y: typeof actual) => {
      for (let i = 0; i < x.ids.length; i++) {
        assert(Math.abs(x.scores[i] - y.scores[i]) <= 1)
        if (x.ids[i] !== y.ids[i])
          assert(
            Math.abs(x.scores[i] - x.scores[i - 1]) <= 1 || Math.abs(x.scores[i] - x.scores[i + 1]) <= 1,
          )
      }
    }
    close(actual, base)
    const reused = await nearest(initial, matrix, actual)
    assert.equal(reused.computed, 0)
    assert.deepEqual(reused.ids, actual.ids)
    initial.set('a', normalize(Float32Array.from({ length: 23 }, () => 1)))
    const added = await nearest(initial, matrix, reused)
    assert.equal(added.computed, 280)
    close(added, await nearest(initial, matrix))
    initial.delete('33')
    initial.delete('140')
    initial.delete('a')
    const after = await nearest(initial, matrix, added)
    assert(after.computed < after.pairs)
    close(after, await nearest(initial, matrix))
    const fixed = new Map(Array.from({ length: 36 }, (_, i) => [String(i), Float32Array.from([0, 1])]))
    const eq = await nearest(fixed, scalar)
    fixed.set('01', Float32Array.from([0, 1]))
    assert.deepEqual((await nearest(fixed, scalar, eq)).ids, (await nearest(fixed, scalar)).ids)
  } finally {
    await matrix.close()
  }
})
test('时间是证据的适用条件，跨午夜、临界时刻、缺时间和不确定的说法分开处理', () => {
  assert.equal(overlap(['周二 21:00', '每周二 20:30 至 22:00 停运']).classification, '重叠')
  assert.equal(overlap(['周二 22:00', '每周二 20:30 至 22:00 停运']).classification, '错开')
  assert.equal(overlap(['周一 00:18', '每周日 23:55 至 00:20 检修']).classification, '重叠')
  assert.equal(overlap(['周二全天', '每周二 19:00']).classification, '同日')
  assert.equal(overlap(['每周一、三、五 09:00', '周五 09:00']).classification, '未知')
  assert.equal(overlap(['周五 09:00以后', '周五 10:00']).classification, '未知')
  assert.equal(overlap(['下周五 09:00', '上周五 10:00']).classification, '未知')
  for (const sep of ['至', '-', '–', '—', '～', '~', '到', '－']) {
    assert.equal(overlap(['每周二 20:40 经过', '每周二 20:00' + sep + '22:00 检修']).classification, '重叠')
  }
  assert.equal(overlap(['周二 20:40', '周一至周五 20:00–22:00']).classification, '重叠')
  assert.equal(overlap(['周二 20:40', '周末 20:00–22:00']).classification, '错开')
  assert.equal(overlap(['周一 00:08', '周末 23:45 到次日00:15']).classification, '重叠')
  for (const label of [
    '周二 2026-07-03 20:00-22:00',
    '周二 20:00–22:00 节假日除外',
    '周二 20:00–25:00',
    '周二 20:00–',
    '周二 20:00–20:00',
    '周二 20:00 和21:00',
    '周二 20:40 左右',
  ]) {
    assert.equal(overlap(['周二 20:40', label]).classification, '未知', label)
  }
})
test('原始文字无主题、无向量、未声明对象，也可搭起三个接点的四份资料路径，撤回即断开', async () => {
  const texts = [
    '轮椅出行需要经过紫杉渡口。',
    '管理备案。紫杉渡口由青羽公司托管。',
    '内部清单把青羽公司编为 KW-894。',
    'KW-894 暂停周末营业。',
    'KW-8941 暂停周末营业。',
    '原文内容，资料标签不应成为证据。',
  ]
  const docs = texts.map((text, i) =>
    newDoc({ text, id: 'text' + i, title: '同名标题', tags: ['紫杉渡口'] }),
  )
  const run = async (list: typeof docs) =>
    explore({
      space: 'syn',
      model: 'none',
      date: day(),
      docs: list,
      groups: groupSources(list).group,
      vectors: () => [],
      matrix: scalar,
      current: () => true,
      onProgress: () => {},
    })
  for (const order of [docs, [...docs].reverse(), [docs[4], docs[1], docs[3], docs[2], docs[5], docs[0]]]) {
    const r = await run(order)
    assert(r.fault)
    const four = r.graph.routes.find(t => t.ids.length === 4)!
    assert(four)
    assert.deepEqual(four.via.sort(), ['青羽公司', 'KW-894', '紫杉渡口'].sort())
    const anchors = explainTrail(r.corpus, four).anchors
    assert(anchors.every(a => docs.find(d => d.id === a.doc)!.text.includes(a.quote)))
    assert(!r.pathsByDoc.has(docs[4].id))
    assert(!r.pathsByDoc.has(docs[5].id))
  }
  docs[1].inactiveAt = Date.now()
  assert.equal((await run(docs)).graph.routes.length, 0)
})
test('送读前对整份资料脱敏，长文末段、孤立资料不漏，禁止重复和同源互证', () => {
  const long =
    '不公开电话。'.repeat(58) +
    ' 13800138000 后续公开的有用说明。' +
    '新的不同部分。'.repeat(46) +
    '补充条款在这里。'
  const docs = [
    newDoc({ text: long }),
    newDoc({ text: long }),
    newDoc({ text: '可以对照的另一条原文' }),
    newDoc({ text: '不应跨网络的文字', localOnly: true }),
    newDoc({ text: '不应跨网络的文字' }),
  ]
  const corpus = collectSegments(docs, groupSources(docs).group, day())
  const list = roster(corpus, masked)
  const pages = planFirst(list, undefined, [], [])
  const raw = pages.flatMap(b => b.items.map(i => i.text)).join(' ')
  assert.doesNotMatch(raw, /13800|13800138000|38000|不应跨网络/)
  assert.match(raw, /补充条款在这里/)
  assert.equal(list.eligible, 2)
  for (const page of pages) {
    assert.equal(page.items.length, 2)
    assert.equal(new Set(page.items.map(i => i.chain)).size, 2)
  }
})

test('台账连接旧通知时，同时寻找同编号的例外或恢复通知；相近编号不可进入', async () => {
  const docs = [
    '家庭每周三 19:20 推着轮椅去白兰艺馆。',
    '白兰艺馆无障碍设备的编号是 AR-521。',
    'AR-521 每周三 18:00 至 21:00 暂停使用。',
    '新通知，AR-521 已恢复，原检修计划取消。',
    'AR-521B 也已恢复。',
  ].map((text, i) => newDoc({ id: 'proof' + i, text, title: '虚构资料' }))
  const run = () =>
    explore({
      space: 't',
      model: 't',
      date: day(),
      docs,
      groups: groupSources(docs).group,
      vectors: () => [],
      matrix: scalar,
      current: () => true,
      onProgress: () => {},
    })
  const a = await run()
  const t = a.graph.routes.find(t => t.kind === '时间相交')!
  const proof = explainTrail(a.corpus, t)
  assert.deepEqual(
    proof.anchors.filter(a => a.role === '核对变更').map(a => a.doc),
    ['proof3'],
  )
  assert(!proof.anchors.some(a => a.doc === 'proof4'))
  docs[3].inactiveAt = Date.now()
  assert.equal((await run()).graph.routes.find(t => t.kind === '时间相交')!.exceptions, undefined)
})
test('同一高频量表和句子残片不能连接不相干的时间事实', async () => {
  const docs = [
    '甲房周二 19:30 从小区公共入口出发，统一按小区入口口径比较。',
    '乙房周二 18:00 至 22:00 从小区公共入口出发，统一按小区入口口径比较。',
    '武汉市牡丹公园每周三 18:00 至 23:00 检修。',
    '长沙市牡丹公园每周三 18:30 接人。',
  ].map((text, i) => newDoc({ id: 'q' + i, text, title: '虚构' }))
  const r = await explore({
    space: 't',
    model: 't',
    date: day(),
    docs,
    groups: groupSources(docs).group,
    vectors: () => [],
    matrix: scalar,
    current: () => true,
    onProgress: () => {},
  })
  assert(!r.graph.direct.some(d => d.kind === '时间相交'))
})

test('第一次增量研判把新增原文与已经读过的相关旧证据放在一起，不经由仅本地材料拼批', async () => {
  const texts = [
    '无关的阳台照片，尚未确认尺寸。',
    '家人需要从榆光街口接送孩子。',
    '榆光街口连接的地道编号 RX-912。',
    'RX-912 每天晚间关闭。',
  ]
  const docs = texts.map((text, i) => newDoc({ id: 'new' + i, text, title: '合成记录' }))
  const run = () =>
    explore({
      space: 't',
      model: 't',
      date: day(),
      docs,
      groups: groupSources(docs).group,
      vectors: () => [],
      matrix: scalar,
      current: () => true,
      onProgress: () => {},
    })
  const atlas = await run(),
    a = roster(atlas.corpus, masked)
  const prior = [...a.units.keys()].slice(0, 3)
  const increment = planFirst(a, atlas, [], prior)
  assert.equal(increment.length, 1)
  assert.deepEqual(new Set(increment[0].items.map(u => u.text)), new Set(texts.slice(1)))
  docs[2].localOnly = true
  const updated = await run(),
    b = roster(updated.corpus, masked)
  const incremental = planFirst(b, updated, [], [...b.units.keys()].slice(0, 2))
  assert(!incremental.flatMap(b => b.items).some(u => u.doc.id === 'new2' || u.doc.id === 'new1'))
})

test('高频接点不能消失或展开为稠密图 · 数百次日常提及与一次设施变更', async () => {
  const texts = [
    '每周六 09:10 家里的老人要推着轮椅走樟影栈桥。',
    '樟影栈桥，电梯检验编号为 EL-313。',
    'EL-313 每周六 09:00 至 11:00 停用。',
    'EL-3131 每周六 09:00 至 11:00 停用。',
    ...Array.from(
      { length: 270 },
      (_, i) =>
        ['拍摄樟影栈桥。', '樟影栈桥，日常巡查。', '栈道资料：樟影栈桥。'][i % 3] +
        '照片编号 ' +
        (50000 + i),
    ),
  ]
  const docs = texts.map((text, i) => newDoc({ text, id: 'busy' + i, origin: '来源' + i }))
  const run = async (list: typeof docs) =>
    explore({
      space: 'syn',
      model: 'none',
      date: day(),
      docs: list,
      groups: groupSources(list).group,
      vectors: () => [],
      matrix: scalar,
      current: () => true,
      onProgress: () => {},
    })
  for (const order of [docs, [...docs].reverse()]) {
    const r = await run(order)
    const shared = r.topics.groups.find(t => t.label === '樟影栈桥')
    assert.equal(shared?.ids.length, 272)
    assert((shared?.joined ?? 0) > 0)
    assert(r.stats.direct < 20)
    const target = r.graph.routes.find(t => t.kind === '时间相交')
    assert(target)
    assert.deepEqual(
      target.ids.map(i => r.corpus.all[i].doc.id),
      ['busy0', 'busy1', 'busy2'],
    )
    assert.deepEqual(target.via, ['樟影栈桥', 'EL-313'])
    const list = roster(r.corpus, masked)
    const pages = planFirst(list, r, [], [])
    assert(pages[0].items.some(u => u.doc.id === 'busy1'))
    assert.equal(new Set(pages.flatMap(page => page.items.map(u => u.doc.id))).size, docs.length)
  }
})

test('时间图以引用原文为准 · 周日跨周、只有星期、临界时段和正文高亮', async () => {
  const { timeBand, markedQuote } = await import('../src/backend/views/time-band.ts')
  const { cite } = await import('../src/engines/cognition/relations.ts')
  function chart(a: string, b: string, kind: '时间相交' | '条件错开' = '时间相交') {
    return timeBand(
      {
        type: kind,
        title: '不能使用标题猜时间',
        body: '周四 11:00',
        action: '',
        priority: 0,
        subjects: [],
        anchors: [cite(newDoc({ text: a }), '前提', a), cite(newDoc({ text: b }), '变更', b)],
      },
      2,
    )!
  }
  const morning = chart('周一 00:30 要经过', '周日 23:30 至 01:00 关闭')
  assert(!morning.weekly)
  const position = morning.rows[0].dots[0].x
  const s = morning.rows[1]
  if (!('spans' in s)) throw Error('没有时段')
  assert(s.spans[0].x < position && s.spans[0].width + s.spans[0].x > position)
  const { scheduled } = await import('../src/engines/cognition/discovery/conditions.ts')
  const triple = ['周二 20:40 经过栈桥', '每周三 20:00-22:00 开放侧厅', '周二 20:00 至 22:00 检修电梯']
  assert.equal(overlap(scheduled(triple).map(t => t.text)).classification, '错开')
  const multi = timeBand(
    {
      type: '条件错开',
      title: '三条依据',
      body: '',
      action: '',
      priority: 0,
      subjects: [],
      anchors: triple.map(t => cite(newDoc({ text: t }), '依据', t)),
    },
    3,
  )!
  assert.deepEqual(
    multi.rows.map(r => r.n),
    [1, 2, 3],
  )
  triple[1] = '工作日节假除外，临时开放'
  assert.equal(overlap(scheduled(triple).map(t => t.text)).classification, '未知')
  triple[1] = '栈桥依赖这里的电梯'
  assert.equal(overlap(scheduled(triple).map(t => t.text)).classification, '重叠')
  const diff = chart('每周五 16:30 出发', '每周三休馆', '条件错开')
  assert(diff.weekly)
  assert.equal(diff.ticks.length, 7)
  assert(diff.rows[0].dots[0].x > diff.rows[1].dots[0].x)
  assert.equal(chart('上周五 16:30 出发', '周六 21:00 关闭'), undefined)
  const envelope = chart('周三 18:50 至 22:23 暂停', '周三 19:30 出发')
  for (const row of envelope.rows) {
    if ('spans' in row) for (const v of row.spans) assert(v.x >= 0 && v.x + v.width <= 1.000001)
    for (const d of row.dots) assert(d.x >= 0 && d.x <= 1)
  }
  const sentence = '春港路下穿桥（代号 GN-779）临时停用'
  const chunks = markedQuote(sentence, ['春港路下穿桥', 'GN-779', '春港路'])
  assert.equal(chunks.map(s => s.body).join(''), sentence)
  assert.deepEqual(
    chunks.filter(s => s.mark).map(s => s.body),
    ['春港路下穿桥', 'GN-779'],
  )
})
