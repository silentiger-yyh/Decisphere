import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../src/backend/persistence/storage.ts'
import { MemoryEngine, splitSource } from '../src/engines/memory/index.ts'
import { SqliteMemory } from '../src/backend/adapters/sqlite-memory.ts'
import { BgeChinese } from '../src/backend/adapters/bge.ts'
import { existsSync } from 'node:fs'

test('片段保留原始坐标，重叠不丢字', () => {
  const source = { id: 'A', text: '🐳武汉第一手资料🚌'.repeat(1300), metadata: '交通' }
  const parts = splitSource(source)
  assert.equal(parts.at(-1)!.start + parts.at(-1)!.text.length, source.text.length)
  let end = 0
  for (const p of parts) {
    assert.equal(source.text.slice(p.start, p.start + p.text.length), p.text)
    assert.ok(p.start <= end && p.text.length <= 360)
    assert.ok(!/[\uD800-\uDFFF]/u.test(p.text))
    end = p.start + p.text.length
  }
})
test('复用相同正文，过滤空间，变更时清除旧命中，不会在删除后写回向量', async () => {
  const store = new Store(':memory:', false)
  const a = store.newSpace('武汉市', 'A'),
    b = store.newSpace('武汉市', 'B')
  const idx = new SqliteMemory(store.db)
  let calls = 0
  const enc = {
    version: 'v1',
    async encode(xs: string[], purpose: string) {
      if (purpose === 'passage') calls += xs.length
      return xs.map(() => new Float32Array([1, 0]))
    },
  }
  const engine = new MemoryEngine(idx, enc)
  const doc = { id: 'A', text: '开窗东侧高架', metadata: '评论' }
  const same = { ...doc, id: 'B', metadata: '转载' }
  engine.reconcile(a, [doc, same])
  engine.reconcile(b, [doc])
  await engine.drain(a)
  assert.equal(calls, 1)
  assert.equal(engine.status(b).pending, 1)
  assert.equal((await engine.search(a, '高架', 5, new Set(['B'])))[0].doc, 'B')
  assert.equal(engine.reconcile(a, [doc, { ...same, metadata: '来源待查' }]).changed, 1)
  await engine.drain(a)
  assert.equal(calls, 1)
  assert.equal(idx.lexical(a, ['转载'], 10).length, 0)
  engine.reconcile(a, [])
  assert.equal((await engine.search(a, '高架')).length, 0)
  assert.equal(idx.lexical(b, ['高架'], 10).length, 1)
  const job = engine.drain(b)
  store.db.prepare('DELETE FROM spaces WHERE id=?').run(b)
  await job
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM memory_fts').get()?.n, 0)
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM memory_vectors').get()?.n, 0)
  await engine.close()
  store.db.close()
})

test(
  '离线 BGE 在无原文词组时召回夜间门禁，重建服务复用 SQLite',
  { skip: !existsSync('.work/bge-small-zh-v1.5/model_quantized.onnx') },
  async () => {
    const store = new Store(':memory:', false)
    const sid = store.newSpace('武汉市', '测试')
    const bge = new BgeChinese('.work/bge-small-zh-v1.5')
    const engine = new MemoryEngine(new SqliteMemory(store.db), bge)
    try {
      const src = [
        '大门晚上十点以后关门，普通居民不能再进。',
        '楼下商场正在装修，美食城新开三家餐馆。',
        '准备卖房，挂牌价格近期下调。',
      ].map((text, i) => ({ text, id: 't' + i, metadata: '' }))
      engine.reconcile(sid, src)
      await engine.drain(sid)
      assert.equal(engine.status(sid).error, '')
      const next = new MemoryEngine(new SqliteMemory(store.db), bge)
      assert.equal(next.reconcile(sid, src).changed, 0)
      assert.equal(next.status(sid).pending, 0)
      const hit = (await next.search(sid, '晚班回家能进去吗'))[0]
      assert.equal(hit.doc, 't0')
      assert.deepEqual(hit.reasons, ['语义相近'])
      await next.close()
    } finally {
      await engine.close()
      await bge.close()
      store.db.close()
    }
  },
)
