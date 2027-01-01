import test from 'node:test'
import assert from 'node:assert/strict'
import { newDoc } from '../src/core/model.ts'
import type { Provider } from '../src/backend/ai/codex.ts'
import { ResearchService } from '../src/backend/application/research.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { Projects } from '../src/backend/application/project.ts'
import { MemoryEngine } from '../src/engines/memory/index.ts'
import { SqliteMemory } from '../src/backend/adapters/sqlite-memory.ts'
import { SqliteNeighbors } from '../src/backend/adapters/sqlite-neighbors.ts'
import { scalar } from '../src/engines/memory/neighbors.ts'
import { DiscoveryIndex } from '../src/backend/application/discovery.ts'
import { discoveryView } from '../src/backend/views/discovery.ts'
import { limits } from '../src/engines/cognition/discovery/reading.ts'
import { combineGroups } from '../src/engines/cognition/discovery/recombine.ts'
import { analysisOf } from './rounds-fixture.mts'

function session(n: number, infer: Provider['infer']) {
  const db = new Store(':memory:', false),
    sid = db.newSpace('武汉市', '隔离试验', true)
  const docs = Array.from({ length: n }, (_, i) =>
    newDoc({ title: '测试' + i, text: '虚构生活记录 ' + (215000 + i) + '，供批次回归。' }),
  )
  db.save(sid, 1, { title: '放入', put: docs })
  const memory = new MemoryEngine(new SqliteMemory(db.db), {
    version: 'test',
    async encode(xs) {
      return xs.map(() => Float32Array.of(1, 0))
    },
  })
  const engine = new DiscoveryIndex(scalar, new SqliteNeighbors(db.db))
  const p = new Projects(db, memory, engine)
  const r = new ResearchService(p, {
    selected: () => 'codex',
    assertMode: () => {},
    forSpace: () => ({
      infer,
      async status() {
        return { mode: 'chatgpt', ready: true, message: '', version: 'test' }
      },
    }),
  })
  const plan = async (limit = 1) => r.preview(sid, db.get(sid).rev, 'chatgpt', limit)
  const run = async (limit = 1) => {
    const page = await plan(limit)
    await r.start(sid, db.get(sid).rev, 'chatgpt', limit, page.ticket)
    return r.read(sid)
  }
  return {
    r,
    p,
    db,
    sid,
    docs,
    plan,
    run,
    close: async () => {
      await r.close()
      await engine.close()
      await memory.close()
      db.db.close()
    },
  }
}
test('模型通读跨批复核完全隔离；按原件查真实已送读、待送读、概念和实际引文，修订后不重用失效证据', async t => {
  let cross = 0
  const x = session(86, async req => {
    const primary = 'facets' in (req.schema.properties as object)
    const sources = JSON.parse(req.input.split('\n').at(-1)!).sources as { key: string; text: string }[]
    assert(!req.input.includes('仅为检索线索'))
    if (!primary) cross++
    return analysisOf(sources, primary)
  })
  t.after(x.close)
  const first = await x.run()
  assert.equal(first.calls, 1)
  assert.equal(first.coverage?.delivered, 42)
  const inspect = (kind: string, doc = '') => discoveryView(x.p, x.sid, x.r, { kind, doc })
  const pending = inspect('尚未送读')
  assert('total' in pending && pending.total === 44)
  const map = await x.run(20)
  assert.equal(map.coverage?.first, 3)
  assert.equal(map.coverage?.docs, 86)
  assert.equal(map.coverage?.annotated, 86)
  assert.equal(map.coverage?.cited, 0)
  assert.equal(cross, 0)
  await x.r.start(x.sid, 2, 'chatgpt', 1, '', true)
  assert.equal(x.r.read(x.sid).calls, 0)
  assert.equal(x.r.read(x.sid).coverage?.phase, '交叉复核')
  assert.equal(cross, 0)
  const final = await x.run(20)
  assert(cross > 0)
  assert.equal(final.coverage?.pending, 0)
  assert.equal(final.coverage?.reviewed, 86)
  assert(final.coverage!.cited >= 2)
  assert(final.result!.links[0].method?.includes('交叉复核'))
  const one = inspect('已送读', x.docs[0].id)
  assert('sourceStatus' in one && one.sourceStatus?.facets[0].probe === '仅为检索线索')
  assert(one.totals && one.totals.paired > 0 && one.totals.paired <= one.totals.reviewed)
  assert(one.totals.together <= one.totals.paired)
  const related = one.sourceStatus.details[0].matches
  assert(related.length > 0)
  assert(
    related.every(
      m =>
        m.doc !== x.docs[0].id &&
        m.reason &&
        m.explanation &&
        x.docs.find(d => d.id === m.doc)?.text.includes(m.quote),
    ),
  )
  const n = cross
  await x.run(1)
  assert.equal(cross, n)
  x.db.save(x.sid, 2, { title: '撤回一条', put: [{ ...x.docs[0], localOnly: true }] })
  const updated = await x.plan()
  assert.equal(updated.coverage.eligible, 85)
  assert(updated.coverage.delivered < 86)
  const removed = inspect('已送读', x.docs[0].id)
  assert('total' in removed && removed.total === 0)
  for (const peer of related) {
    const fresh = inspect('已送读', peer.doc)
    assert(
      'sourceStatus' in fresh &&
        !fresh.sourceStatus?.details.some(item => item.matches.some(m => m.doc === x.docs[0].id)),
    )
  }
  x.r.stop(x.sid, true)
  assert.equal(x.db.db.prepare('SELECT COUNT(*) n FROM research_pages').get()!.n, 0)
})
test('预览约束调用上限；中途停下、失败和模型切换均不把未完成批次计入已读', async t => {
  let count = 0
  let pause!: () => void, finish!: () => void
  const ready = new Promise<void>(ok => (pause = ok)),
    resume = new Promise<void>(ok => (finish = ok))
  const x = session(95, async req => {
    count++
    if (count === 2) {
      pause()
      await resume
    }
    if (count === 3) throw Error('模拟断线')
    return analysisOf(JSON.parse(req.input.split('\n').at(-1)!).sources, true)
  })
  t.after(x.close)
  const plan = await x.plan(3)
  await x.r.start(x.sid, 2, 'chatgpt', 5, plan.ticket)
  assert.equal(count, 0)
  const task = x.r.start(x.sid, 2, 'chatgpt', 3, plan.ticket)
  await ready
  x.r.stop(x.sid)
  finish()
  await task
  assert.equal(x.r.read(x.sid).status, '已取消')
  assert.equal((await x.plan()).coverage.delivered, 42)
  const failed = await x.run()
  assert.equal(failed.status, '未完成')
  assert.equal(failed.coverage?.delivered, 42)
  const done = await x.run(3)
  assert.equal(done.coverage?.delivered, 95)
  assert.equal(count, 5)
  x.r.stop(x.sid, true)
  assert.equal((await x.plan()).coverage.delivered, 0)
})
test('一段在多个联系中复用时合并送读，同源不能合并到同一请求', () => {
  const u = (id: string, chain = id) => ({
    id,
    chain,
    doc: newDoc({ id }),
    hash: id,
    start: 0,
    text: '内容 ' + id,
  })
  const a = u('a'),
    b = u('b'),
    c = u('c'),
    d = u('d', 'a')
  assert.deepEqual(
    combineGroups([
      [a, b],
      [b, c],
    ]),
    [[a, b, c]],
  )
  const saved = limits.perCall
  try {
    limits.perCall = 2
    assert.deepEqual(
      combineGroups([
        [a, b],
        [b, c],
      ]),
      [
        [a, b],
        [b, c],
      ],
    )
  } finally {
    limits.perCall = saved
  }
  const groups = combineGroups([
    [a, b],
    [b, c],
    [c, d],
  ])
  assert.equal(groups.length, 2)
  for (const g of groups) assert.equal(g.length, new Set(g.map(t => t.chain)).size)
})

test('提前交叉核对仅使用通读过的段落，不能替换授权阶段，复核完能接着通读', async t => {
  const first = new Set<string>()
  let review = 0
  const x = session(119, async req => {
    const read = 'facets' in (req.schema.properties as object)
    const sources = JSON.parse(req.input.split('\n').at(-1)!).sources as { key: string; text: string }[]
    if (read) for (const s of sources) first.add(s.text)
    else {
      assert(sources.every(t => first.has(t.text)))
      review++
    }
    return analysisOf(sources, read)
  })
  t.after(x.close)
  const stop = await x.run(2)
  assert.equal(stop.coverage?.delivered, 84)
  assert.equal(stop.coverage?.unread, 35)
  const a = await x.r.preview(x.sid, 2, 'chatgpt', 5, true)
  assert(a.calls > 0)
  assert(a.coverage.partial)
  await x.r.start(x.sid, 2, 'chatgpt', 5, a.ticket)
  assert.equal(first.size, 84)
  assert.equal(review, 0)
  await x.r.start(x.sid, 2, 'chatgpt', 5, a.ticket, false, true)
  const done = x.r.read(x.sid)
  assert.equal(done.coverage?.reviewed, 84)
  assert.equal(done.coverage?.phase, '通读')
  assert.equal(done.coverage?.delivered, 84)
  assert.equal((await x.r.preview(x.sid, 2, 'chatgpt', 5, true)).calls, 0)
  const full = await x.run(5)
  assert.equal(full.coverage?.delivered, 119)
  assert.equal(full.coverage?.phase, '交叉复核')
  const paired = await x.run(5)
  assert.equal(paired.coverage?.reviewed, 119)
  assert.equal(paired.coverage?.pending, 0)
})

test('预览能逐批核对实际脱敏上下文，翻页不调用语言模型', async t => {
  const payloads: unknown[] = []
  const x = session(58, async req => {
    const data = JSON.parse(req.input.split('\n').at(-1)!)
    payloads.push(data)
    return analysisOf(data.sources, true)
  })
  t.after(x.close)
  x.db.save(x.sid, 2, {
    title: '处理隐私',
    put: [
      { ...x.docs[0], text: '样本咨询 13900001111，仅核对联络信息。' },
      { ...x.docs[1], localOnly: true },
    ],
  })
  const first = await x.plan(2)
  const next = await x.r.preview(x.sid, 3, 'chatgpt', 2, false, 1)
  assert.equal(first.ticket, next.ticket)
  assert.equal(first.sample?.next, 1)
  assert.equal(next.sample?.next, -1)
  assert.equal(next.sample?.prev, 0)
  assert(!JSON.stringify([first, next]).includes('13900001111'))
  assert(!JSON.stringify([first, next]).includes(x.docs[1].text))
  assert.equal(payloads.length, 0)
  await x.run(2)
  assert.equal(payloads.length, 2)
  assert.deepEqual(
    payloads,
    [first, next].map(t => ({ city: t.sample?.city, goals: t.sample?.goals, sources: t.sample?.sources })),
  )
})
