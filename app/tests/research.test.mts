import test from 'node:test'
import assert from 'node:assert/strict'
import { day, newDoc, asState, makeProfile } from '../src/core/model.ts'
import { decide } from '../src/engines/decision/index.ts'
import { discoverThemes } from '../src/engines/cognition/themes.ts'
import { relations } from '../src/engines/cognition/relations.ts'
import { prepareResearch, validateResearch } from '../src/engines/cognition/synthesis.ts'
import { masked } from '../src/backend/ai/reading.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { Projects } from '../src/backend/application/project.ts'
import { ResearchService } from '../src/backend/application/research.ts'
import { MemoryEngine } from '../src/engines/memory/index.ts'
import { SqliteMemory } from '../src/backend/adapters/sqlite-memory.ts'
import type { Provider } from '../src/backend/ai/codex.ts'
import { validateEndpoint } from '../src/backend/transport/http.ts'

const docs = [
  newDoc({ title: '甲', text: '甲小区 1 栋 301，周一北门不能进入。咨询 13800138000 或 me@example.test' }),
  newDoc({ title: '乙', text: '周一轮班，推儿童车只能从北门经过，需要独立复核。' }),
  newDoc({ title: '转载', text: '转发：周一轮班，推儿童车只能从北门经过，需要独立复核。' }),
  newDoc({ title: '仅离线', text: '家庭内部约定不可送出', localOnly: true }),
  newDoc({ title: '无效材料', text: '无效资料不可送出', inactiveAt: Date.now() }),
  newDoc({ title: '过期材料', text: '过期材料不可送出', until: day(-1), date: day(-7) }),
]
const state = asState([makeProfile(), ...docs])
function response(input: string) {
  const materials = JSON.parse(input.split('\n').at(-1)!).sources
  const refs = materials.map((x: { key: string; text: string }) => ({
    role: '支持',
    quote: x.text.slice(0, 12),
    source: x.key,
    measurement: '',
  }))
  return {
    findings: [
      {
        title: '周一轮班遇到门禁',
        explanation: '核对周一出行条件。',
        check: '周一实测。',
        label: '周一额外耗时',
        unit: '分钟',
        direction: '越低越好',
        references: refs,
      },
    ],
  }
}
test('正文原位校验和来源去重，不能引用过期、停用、虚构或只来自同一来源链的文字', () => {
  const d = decide(state, 1),
    job = prepareResearch(state, d, [], [], [], masked)
  assert.equal(job.slots.size, 2)
  assert(!/13800138000|me@example|不可送出/.test(job.input))
  assert(job.input.includes('[手机号已隐藏]'))
  const raw = response(job.input)
  const result = validateResearch(raw, job, state)
  assert.equal(result.links.length, 1)
  assert.equal(result.ideas[0].trial, false)
  assert(!state.profile.metrics.some(m => m.label === '周一额外耗时'))
  const f = raw.findings[0]
  f.references[0].quote = '这句话从来没有出现在材料里面'
  assert.equal(validateResearch(raw, job, state).rejected, 1)
  f.references[0] = f.references[1]
  assert.equal(validateResearch(raw, job, state).links.length, 0)
  f.references[0] = { ...f.references[1], source: 's987' }
  assert.equal(validateResearch(raw, job, state).links.length, 0)
  assert.throws(() => validateResearch({ findings: [], score: 100 }, job, state))
})
test('同一空间写入新版本后不保存旧研判，切换模式时取消授权且清除缓存', async () => {
  const store = new Store(':memory:', false)
  const sid = store.newSpace('武汉市', '安全隔离', true)
  store.save(sid, 1, { title: '加入', put: docs })
  const projects = new Projects(
    store,
    new MemoryEngine(new SqliteMemory(store.db), {
      version: 'test',
      async encode(xs) {
        return xs.map(() => new Float32Array([1, 0]))
      },
    }),
  )
  let ready!: () => void, finish!: () => void
  const started = new Promise<void>(ok => {
      ready = ok
    }),
    waiting = new Promise<void>(ok => {
      finish = ok
    })
  const provider: Provider = {
    async status() {
      return { mode: 'chatgpt', version: 'test', message: '', ready: true }
    },
    async infer(req) {
      assert.equal(req.purpose, 'synthesis')
      ready()
      await waiting
      return { model: 'test', usage: { input: 3, output: 2 }, body: response(req.input) }
    },
  }
  const research = new ResearchService(projects, {
    forSpace: () => provider,
    selected: () => 'codex',
    assertMode: (_space, mode) => {
      if (mode !== 'chatgpt') throw Error('模型已切换')
    },
  })
  try {
    assert.throws(() => research.start(sid, 2, 'api'))
    const first = research.start(sid, 2, 'chatgpt')
    await started
    store.save(sid, 2, { title: '撤回', put: [{ ...docs[1], inactiveAt: Date.now() }] })
    finish()
    await first
    assert.equal(research.read(sid).status, '已过时')
    assert.equal(research.read(sid).result, undefined)
    await research.start(sid, 3, 'chatgpt')
    assert.equal(research.read(sid).status, '已完成')
    assert.equal(research.read(sid).result!.links.length, 1)
    research.automation(sid, 'chatgpt')
    research.stop(sid, true)
    assert.equal(research.read(sid).auto, '')
    assert.equal(research.read(sid).result, undefined)
  } finally {
    await research.close()
    await projects.memory.close()
    store.db.close()
  }
})
test('非回环地址不能配置明文端口，短令牌拒绝监听', () => {
  const token = 'a'.repeat(48)
  assert.throws(() => validateEndpoint({ host: '0.0.0.0', port: 18420, token }))
  assert.throws(() => validateEndpoint({ host: '127.0.0.1', port: 18420, token: 'a' }))
  assert.doesNotThrow(() => validateEndpoint({ host: '127.0.0.1', port: 18420, token }))
})
test('前面的无关话题挤满索引后，仍能发现后段新证据，用实际命中的段落命名、引用并研判', async t => {
  const a = '雨季无障碍坡道可能积水，推车需要绕过北门。'
  const b = '在物业现场确认，无障碍坡道大雨时积水封闭。'
  const items = [
    '与目标无关的早餐',
    '一张演出票',
    '餐具清单',
    '封面前言内容。'.repeat(210) + a,
    '活动通知。'.repeat(230) + b,
  ].map(text => newDoc({ text, title: '附录' }))
  const s = asState([makeProfile(), ...items])
  const vectors = items.map((doc, i) => ({
    doc: doc.id,
    text: i < 3 ? doc.text : i === 3 ? a : b,
    hash: String(i),
    start: i < 3 ? 0 : doc.text.indexOf(i === 3 ? a : b),
    vector: Float32Array.from([0, 1, 2, 3], n => +(n === Math.min(i, 3))),
  }))
  const found = discoverThemes(s, day(), vectors, 0.8, 2)
  assert.equal(found.scanned, 5)
  assert.equal(found.inTopics, 2)
  assert.equal(found.topics.length, 1)
  assert.match(found.topics[0].label, /坡道|积水|障碍/)
  const d = decide(s, 1)
  const linked = relations(s, d.result, d.candidates, found.topics).find(f => f.type === '语义主题')!
  assert.equal(linked.anchors.length, 2)
  assert(linked.anchors.every(r => r.quote.includes('坡道')))
  const req = prepareResearch(s, d, [], found.topics, [{ doc: items[3].id, text: a }], masked)
  assert(req.input.includes(a) && req.input.includes(b))
  const db = new Store(':memory:', false)
  const m = new MemoryEngine(new SqliteMemory(db.db), {
    version: 'synthetic',
    async encode(texts) {
      return texts.map(tx => Float32Array.from(tx.includes('坡道') ? [1, 0] : [0, 1]))
    },
  })
  t.after(async () => {
    await m.close()
    db.db.close()
  })
  const sid = db.newSpace('武汉市', '附录试验', true)
  m.reconcile(
    sid,
    items.map(d => ({ id: d.id, text: d.text, metadata: '' })),
  )
  await m.drain(sid)
  const matches = [...m.vectors(sid, true)].filter(p => p.text?.includes('无障碍'))
  assert.equal(matches.length, 2)
  assert(matches.every(p => p.start! > 900))
  const hits = await m.search(sid, '坡道', 2)
  assert(hits.every(h => h.start > 900 && h.text.includes('坡道')))
  const hitRequest = prepareResearch(s, d, [], [], hits, masked)
  assert(hitRequest.input.includes(a) && hitRequest.input.includes(b))
})
