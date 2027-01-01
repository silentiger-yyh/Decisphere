import assert from 'node:assert/strict'
import { classifyMeetings, countMeetings } from './retrieval-metrics.mts'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { DecisionService } from '../src/backend/application/service.ts'
import { BgeChinese } from '../src/backend/adapters/bge.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { varied } from './varied-distractors.mjs'
import { cases, distractors } from './contrast-fixture.mjs'
import { roster, planFirst } from '../src/engines/cognition/discovery/reading.ts'
import { concepts, recombine } from '../src/engines/cognition/discovery/recombine.ts'
import { newDoc } from '../src/core/model.ts'
import { masked } from '../src/backend/ai/reading.ts'
// Each of the two saved annotation calls contained only one side. No pair key,
// correct answer, external call or example-specific rule enters the discovery code.
// The other 9,976 records and all their annotations are generated distractors.
const hard = process.argv.includes('--varied')
const root = resolve('.work/reserved-discovery-qa')
mkdirSync(root, { recursive: true })
mkdirSync('test-results', { recursive: true })
const files = [0, 1].map(i => JSON.parse(readFileSync('tests/fixtures/blind-' + i + '.json', 'utf8')))
const texts = new Map()
for (const [j, { facets }] of files.entries()) {
  for (const { item, quote, concept, condition, probe } of facets) {
    const t = cases[item][j]
    assert(t.includes(quote))
    const fields = texts.get(t) ?? []
    fields.push({ quote, concept, condition, probe })
    texts.set(t, fields)
  }
}
assert.equal(texts.size, 24)
const places = [
  '外围街区',
  '楼道东侧',
  '楼下空间',
  '进户门外',
  '中层卧房',
  '地下车位',
  '西侧道路',
  '街角菜场',
  '换乘大厅',
  '楼顶平台',
  '高层走廊',
  '校门东侧',
  '商铺后巷',
  '公交站旁',
  '架空区域',
  '送学路上',
  '单元大厅',
]
const conditions = [
  '老人夜间独自出行',
  '停车场涨水',
  '接孩子后买菜',
  '末班车晚点',
  '换乘下雨',
  '轮椅推车经过',
  '早高峰用电',
  '送学后上班',
  '大货车经过',
  '货梯维修',
  '视频信号忽强忽弱',
  '家有易醒的老人',
  '托管老师请假',
  '商铺装修',
  '门诊楼搬迁',
  '网络拥堵',
  '斜坡封路',
  '过敏性咳嗽',
  '停电应急',
  '无障碍坡道临时封闭',
  '买菜返程打车',
  '睡前开窗',
  '搬家预约货梯',
]
if (hard) for (const [k, v] of varied()) texts.set(k, v)
else
  for (let i = 0; i < 9976; i++) {
    const topic = distractors[(i * 167) % distractors.length]
    const place = places[(i * 7) % places.length]
    const condition = conditions[(i * 11) % conditions.length]
    const quote = place + '的' + topic
    const t = quote + '，' + condition + '时的影响有待实测。记录 ' + (230000 + i) + '。'
    texts.set(t, [
      { quote, concept: topic, condition, probe: condition + '与' + topic.slice(0, -2) + '是否冲突' },
    ])
  }
assert.equal(texts.size, 10000)
const rows = [...texts.keys()]
const docs = rows.map((_, i) =>
  newDoc({
    id: 'note' + i,
    text: rows[(i * 3167 + 1123) % rows.length],
    origin: '独立记录' + i,
    title: '随手记 ' + i,
    date: '2026-10-20',
    addedAt: 1792928000000 + i,
  }),
)
const store = new Store(
  resolve(root, hard ? 'unrelated-varied.sqlite' : 'unrelated-synthetic.sqlite'),
  false,
)
const service = new DecisionService({
  store,
  encoder: new BgeChinese('.work/bge-small-zh-v1.5'),
  hosted: false,
  watch: false,
  corpus: '',
})
const space =
  store.db.prepare('SELECT id FROM spaces WHERE rev>=1 ORDER BY rev DESC').get()?.id ??
  store.newSpace('武汉市', '无预设验证', true)
if (store.get(space).rev === 1) store.save(space, 1, { title: '一万份虚构短记录', put: docs })
const start = performance.now()
try {
  service.projects.get(space)
  const atlas = await service.projects.discovery.wait(space)
  assert.equal(atlas.stats.pairs, 49995000)
  const list = roster(atlas.corpus, masked)
  const keys = new Map([...list.units.values()].map(u => [u.text, u.id]))
  assert.equal(keys.size, 10000)
  const pages = planFirst(list, atlas, service.projects.cognition(space).links, [])
  const primary = pages.map(page => ({
    phase: '通读',
    keys: page.items.map(u => u.id),
    facets: page.items.flatMap(u => texts.get(u.text).map(f => ({ source: u.id, ...f }))),
  }))
  const head = primary.slice(0, 5)
  const idxEarly = concepts(head)
  const preview = recombine(
    list,
    atlas,
    head,
    idxEarly,
    await service.projects.discovery.compareConcepts(
      service.projects.memory,
      [...idxEarly.keys()],
      () => true,
      head,
    ),
  )
  const partial = cases.map(([a, b]) => {
    const x = keys.get(a),
      y = keys.get(b)
    const end = Math.max(...[x, y].map(id => primary.findIndex(t => t.keys.includes(id)) + 1))
    const together = head.some(t => t.keys.includes(x) && t.keys.includes(y))
    const batch =
      preview.batches.findIndex(t => t.items.some(u => u.id === x) && t.items.some(u => u.id === y)) + 1
    return { end, together, batch }
  })
  assert(preview.batches.every(t => t.items.every(u => head.some(b => b.keys.includes(u.id)))))
  const idx = concepts(primary)
  console.log('local atlas and annotations', atlas.stats, idx.size, Math.round(performance.now() - start))
  const sem = await service.projects.discovery.compareConcepts(
    service.projects.memory,
    [...idx.keys()],
    () => true,
    primary,
  )
  const r = recombine(list, atlas, primary, idx, sem)
  const baseline = recombine(list, atlas, primary, idx, { ...sem, joint: undefined })
  const targetIds = cases.map(([a, b]) => [keys.get(a), keys.get(b)])
  const totals = (plan, budget) => countMeetings(targetIds, primary, plan, budget)
  const directedAt = (plan, budget) => totals(plan, budget).directedPlusFirst
  const classify = classifyMeetings(primary, r, r.batches.length)
  const items = cases.map(([a, b]) => {
    const { category, first: same, meeting: batch, reason: route } = classify(keys.get(a), keys.get(b))
    return { a, b, same, route, seen: !!batch, batch, category }
  })
  const report = {
    background: hard ? '相近主题与竞争搭配' : '重复模板与干扰条件',
    missedEarly: partial.flatMap((t, i) => (!t.together && (!t.batch || t.batch > 5) ? [cases[i]] : [])),
    source: '虚构 10000 段。24 段取两轮相互隔离的真实标注，另 9976 段及其标注为合成。仅测候选汇合。',
    pairs: atlas.stats.pairs,
    terms: idx.size,
    joint: {
      views: sem.joint.views,
      pairs: sem.joint.pairs,
      nominations: r.reasons.联合检索,
      reviewBudget: baseline.batches.length,
      before: directedAt(baseline, baseline.batches.length),
      after: directedAt(r, baseline.batches.length),
    },
    fixedBudget: { budget: 284, withoutJoint: totals(baseline, 284), withJoint: totals(r, 284) },
    comparisons: sem.pairs,
    first: pages.length,
    cross: r.batches.length,
    groups: r.routes.length,
    reasons: r.reasons,
    small: {
      first: head.length,
      eligible: [...new Set(head.flatMap(t => t.keys))].length,
      review: preview.batches.length,
      firstBoth: partial.filter(t => t.end <= 5).length,
      firstTogether: partial.filter(t => t.together).length,
      firstAndReview: partial.filter(t => t.together || (t.batch && t.batch <= 5)).length,
    },
    firstMet: items.filter(e => e.same).length,
    selected: items.filter(e => e.category === 'directed').length,
    combined: items.filter(e => e.same || e.seen).length,
    targets: items.length,
    early: [1, 5, 20, 50, 100, 250].map(budget => ({
      budget,
      directedPlusFirst: directedAt(r, budget),
      reviewMeetings: items.filter(t => t.batch && t.batch <= budget).length,
    })),
    items,
  }
  console.log(
    { ...report, items: items.filter(e => !e.same && !e.seen) },
    Math.round(performance.now() - start),
  )
  writeFileSync(
    hard ? 'test-results/global-blind-varied.json' : 'test-results/global-blind.json',
    JSON.stringify(report, null, 2),
  )
  // A regression guard for these exact fixtures. Same-batch coincidence
  // does not count as a directed nomination. Never assume every target is found.
  assert(report.combined >= 9 && report.selected + report.firstMet >= 8)
  assert(report.joint.after >= report.joint.before)
  if (hard) {
    assert(report.joint.after > report.joint.before)
    assert(
      report.fixedBudget.withJoint.directedPlusFirst > report.fixedBudget.withoutJoint.directedPlusFirst,
    )
  }
  assert(report.joint.nominations <= Math.ceil(list.units.size / 25))
  assert(report.small.firstAndReview >= 6 && report.small.eligible <= 210)
  assert.equal(new Set(primary.flatMap(t => t.keys)).size, 10000)
  assert(
    r.batches.every(
      t => t.items.length <= 42 && new Set(t.items.map(u => u.chain)).size === t.items.length,
    ),
  )
} finally {
  await service.close()
}
