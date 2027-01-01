import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DecisionService } from '../src/backend/application/service.ts'
import { ResearchService } from '../src/backend/application/research.ts'
import { BgeChinese } from '../src/backend/adapters/bge.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { records, expected, docId } from './discovery-corpus.mts'
import { newDoc } from '../src/core/model.ts'
import { explainTrail } from '../src/engines/cognition/discovery/trails.ts'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('.work/full-pass-'))
const file = join(root, 'synthetic.sqlite')
let calls = 0
const map = new Set(),
  bridged = new Set()
let failAt = 0
const fake = {
  async infer(req) {
    calls++
    const primary = !!req.schema.properties.facets
    assert(!/内部联络|13900001111|仅家庭可见|已作废|早已恢复/.test(req.input))
    const sources = JSON.parse(req.input.split('\n').at(-1)).sources
    assert(sources.length >= 2 && sources.length <= 42)
    assert(sources.reduce((n, s) => n + s.text.length, 0) <= 9800)
    if (calls === failAt) throw Error('模拟中断')
    for (const s of sources) (primary ? map : bridged).add(s.text)
    const facets = sources.map(s => ({
      source: s.key,
      quote: s.text.slice(0, 22),
      concept: '批次验证',
      condition: '',
    }))
    return {
      body: primary ? { findings: [], facets } : { findings: [] },
      usage: { input: 1, output: 1 },
      model: '离线测试替身',
    }
  },
}
let rss = process.memoryUsage.rss()
const sampler = setInterval(() => {
  rss = Math.max(rss, process.memoryUsage.rss())
}, 100).unref()
const start = performance.now()
const now = () => Math.round(performance.now() - start)
const provider = {
  forSpace: () => fake,
  selected: () => 'codex',
  assertMode: (_, mode) => assert.equal(mode, 'chatgpt'),
}
function open() {
  const store = new Store(file, false)
  const service = new DecisionService({
    store,
    encoder: new BgeChinese('.work/bge-small-zh-v1.5'),
    hosted: false,
    watch: false,
    corpus: '../推演资料/来稿流水.json',
  })
  const research = new ResearchService(service.projects, provider)
  return {
    service,
    store,
    research,
    async close() {
      await research.close()
      await service.close()
    },
  }
}
let ctx = open()
const space = ctx.store.newSpace('武汉市', '全库合成试验', true)
const go = async limit => {
  const rev = ctx.store.get(space).rev
  const plan = await ctx.research.preview(space, rev, 'chatgpt', limit)
  await ctx.research.start(space, rev, 'chatgpt', limit, plan.ticket)
  return ctx.research.read(space)
}
const qa = {
  fixture: 'synthetic only',
  encoder: 'BGE 本机真实推理',
  languageModel: '模拟接口，仅验证调度与引文，零外部请求',
}
try {
  const docs = records()
  ctx.store.save(space, 1, { title: '仅供试验', put: docs })
  ctx.service.projects.get(space)
  await ctx.service.projects.memory.drain(space)
  qa.indexMs = now()
  const atlas = await ctx.service.projects.discovery.wait(space)
  const browse = async args => (await ctx.service.command({ op: 'discovery', space, args })).data
  const startScene = await browse({ kind: '多步路径' })
  assert.equal(startScene.rows[0].type, '时间相交')
  assert.equal((await browse({ kind: '尚未送读' })).total, 9996)
  assert.equal((await browse({ kind: '已送读' })).total, 0)
  assert.equal((await browse({ kind: '语义呼应' })).rows[0].anchors.length, 2)
  assert((await browse({ kind: '条件错开' })).total >= 1)
  qa.linkMs = now() - qa.indexMs
  qa.stats = atlas.stats
  assert.equal(atlas.stats.docs, 9998)
  assert.equal(atlas.stats.unique, 9999)
  assert.equal(atlas.stats.computed, 49985001)
  assert.equal(atlas.fault, '')
  const all = [...atlas.graph.routes, ...atlas.graph.direct]
  const path = ids =>
    all.find(
      t =>
        ids.length === t.ids.length &&
        ids.every(i => t.ids.some(k => atlas.corpus.all[k].doc.id === docId(i))),
    )
  assert.equal(path(expected.timeOverlap).kind, '时间相交')
  assert.equal(path(expected.differentDay).kind, '条件错开')
  assert.equal(path(expected.paraphrase).kind, '语义呼应')
  assert.equal(path(expected.tail).kind, '跨资料路径')
  assert(!atlas.pathsByDoc.has(docId(expected.decoy)))
  assert(!path(expected.copies))
  for (const id of expected.invalid) assert(!atlas.corpus.ids.has(docId(id)))
  qa.paths = Object.entries(expected)
    .slice(0, 4)
    .map(([label, ids]) => {
      const t = path(ids)
      const finding = explainTrail(atlas.corpus, t)
      for (const anchor of finding.anchors)
        assert(docs[Number(anchor.doc.slice(3))].text.includes(anchor.quote))
      return {
        label,
        sourceIds: finding.anchors.map(a => a.doc),
        via: t.via,
        kind: t.kind,
        detail: finding.body,
      }
    })
  console.log('real offline comparison', qa.indexMs, qa.linkMs, qa.stats)
  const plan = await ctx.research.preview(space, 2, 'chatgpt', 1000)
  assert.equal(plan.coverage.segments, 9998)
  assert.equal(plan.calls, 239)
  await ctx.research.start(space, 2, 'chatgpt', 100, plan.ticket)
  assert.equal(calls, 0, 'wrong limit must not reuse preview')
  failAt = 4
  let r = await go(20)
  assert.equal(calls, 4)
  assert.equal(r.status, '未完成')
  assert.equal(r.coverage.delivered, 126)
  assert.equal(r.coverage.first, 3)
  assert.equal(map.size, 126)
  const old = now()
  await ctx.close()
  ctx = open()
  ctx.service.projects.get(space)
  const restarted = await ctx.service.projects.discovery.wait(space)
  assert.equal(restarted.stats.computed, 0)
  qa.restartMs = now() - old
  console.log('reopen', qa.restartMs, 'ms, remaining', r.coverage.pending)
  r = await go(1000)
  assert.equal(r.status, '已完成')
  assert.equal(r.calls, 236)
  assert.equal(map.size, 9998)
  assert.equal(calls, 240)
  assert.equal(r.coverage.docs, 9996)
  assert.equal(r.coverage.first, 239)
  // All segments must be read. The mock intentionally returns the first
  // 22 characters. Three windows of the repeated log have no unique offset
  // for that fragment. Counting them as grounded annotations would lie.
  const ambiguous = [...map].filter(text => text.indexOf(text.slice(0, 22), 1) !== -1)
  assert.equal(ambiguous.length, 3)
  assert.ok(ambiguous.every(text => docs[expected.tail.at(-1)].text.includes(text)))
  assert.equal(r.coverage.delivered, 9998)
  assert.equal(r.coverage.annotated, 9998 - ambiguous.length)
  assert.equal(r.coverage.cited, 0)
  assert.equal(r.coverage.phase, '交叉复核')
  qa.map = r.coverage
  console.log('first pass', qa.map)
  let cross = r.coverage.pending
  r = await go(1000)
  assert.equal(r.status, '已完成')
  assert.equal(r.coverage.pending, 0)
  assert.equal(calls, 240 + cross)
  assert.equal(r.coverage.cross, cross)
  assert.equal(r.coverage.reviewed, bridged.size)
  assert.equal(bridged.size, 9998)
  assert(cross <= 241)
  qa.final = r.coverage
  assert.equal((await browse({ kind: '尚未送读' })).total, 0)
  assert.equal((await browse({ kind: '已送读' })).total, 9996)
  const tail = (await browse({ doc: docId(expected.tail[2]) })).sourceStatus
  assert.equal(tail.delivered, 3)
  assert.equal(tail.eligible, 3)
  assert.equal((await browse({ doc: docId(expected.local) })).sourceStatus.eligible, 0)
  assert.equal((await browse({ kind: '模型研判' })).total, 0)
  r = await go(5)
  assert.equal(calls, 240 + cross)
  assert.equal(r.calls, 0)
  ctx.store.save(space, 2, {
    title: '补充一条',
    put: [newDoc({ title: '新增公告', text: '只有这份新增资料，已确认槐序廊桥有临时绕行方案。' })],
  })
  assert.equal(ctx.research.read(space).status, '已过时')
  ctx.service.projects.get(space)
  const added = await ctx.service.projects.discovery.wait(space)
  assert.equal(added.stats.computed, 9999)
  const incremental = await ctx.research.preview(space, 3, 'chatgpt', 1000)
  assert.equal(incremental.coverage.delivered, 9998)
  assert.equal(incremental.calls, 1)
  const revoked = docs[expected.timeOverlap[1]]
  ctx.store.save(space, 3, { title: '撤销台账', put: [{ ...revoked, inactiveAt: Date.now() }] })
  ctx.service.projects.get(space)
  const removed = await ctx.service.projects.discovery.wait(space)
  assert(!removed.pathsByDoc.has(revoked.id))
  assert(!removed.graph.routes.some(t => t.ids.some(k => removed.corpus.all[k].doc.id === revoked.id)))
  qa.changed = {
    addedComparisons: added.stats.computed,
    newBatches: incremental.calls,
    afterRemovalComparisons: removed.stats.computed,
    revocation: true,
  }
  qa.failures = 1
  qa.calls = calls
  qa.ms = now()
  qa.sampledPeakRssMiB = Math.round(rss / 1048576)
  qa.testedAt = new Date().toISOString()
  console.log('complete', qa.final, qa.changed, qa.ms, qa.sampledPeakRssMiB)
  writeFileSync('test-results/global-scale.json', JSON.stringify(qa, null, 2))
} finally {
  clearInterval(sampler)
  await ctx.close()
}
