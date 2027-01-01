// Local load test. Simulates provider output only. No real requests, no paid usage.
import assert from 'node:assert/strict'
import { Store } from '../src/backend/persistence/storage.ts'
import { IntelligenceQueue } from '../src/backend/ai/ai-queue.ts'
import { newDoc, day, asState } from '../src/core/model.ts'
import { estimate } from '../src/engines/decision/estimate.ts'
import { analyze } from '../src/core/engine.ts'
const db = new Store(':memory:', false)
const sid = db.newSpace('武汉市', '虚构批次', true, 380)
let requests = 0
const provider = {
  async status() {
    return { mode: 'chatgpt', ready: true, message: 'offline', version: 'test' }
  },
  async infer({ input }) {
    requests++
    const { sources } = JSON.parse(input.split('\n').at(-1))
    const readings = sources.map(({ key, text }) => {
      const [target, times] = text.split('，')
      const name = target.split(' ')[0]
      const parent = target.split(' ').slice(0, 3).join(' ')
      return {
        key,
        summary: times,
        tags: ['受控测试'],
        nodes: [
          { name, kind: '小区', parent: '', quote: name },
          { name: parent, kind: '楼栋', parent: name, quote: parent },
          { name: target, kind: '房源', parent, quote: target },
        ],
        observations: [
          {
            target,
            label: '购置总成本',
            unit: '万',
            value: +times.split(' ')[1],
            condition: '',
            quote: times,
            nature: '事实',
          },
        ],
        links: [],
        ideas: [
          {
            label: '购置总成本',
            unit: '万',
            direction: '越低越好',
            reason: '预算',
            question: '费用是否齐全？',
            quote: times,
          },
        ],
      }
    })
    return { body: { readings }, model: '离线受控测试', usage: { input: 1, output: 1 } }
  },
}
const queue = new IntelligenceQueue(db, provider, 60000)
const n = 1200
const docs = Array.from({ length: n }, (_, i) =>
  newDoc({
    text:
      '虚构苑' +
      Math.floor(i / 100) +
      '区 ' +
      (1 + (Math.floor(i / 10) % 10)) +
      ' 栋 ' +
      (101 + (i % 10)) +
      '，购置总成本 ' +
      (350 + (i % 50)) +
      ' 万',
    title: '条目 ' + i,
  }),
)
const start = performance.now()
try {
  queue.save(sid, 1, { title: '导入虚构批次', put: docs, understand: 'on', aiMode: 'chatgpt' })
  assert.equal((await queue.status(sid)).jobs.filter(j => j.state === '待授权').length, n)
  assert.equal(requests, 0)
  queue.act(sid, { action: 'release', base: 2 })
  for (let i = 0; i < n / 5; i++) await queue.work()
  const batch = performance.now()
  const status = await queue.status(sid)
  assert.equal(requests, n / 5)
  assert(status.jobs.every(j => j.state === '完成'))
  const s = asState(db.items(sid))
  const draft = estimate(s, day()).result
  const actual = analyze(s)
  const blocked = draft.rows.filter(r => r.gate === '拦截').length
  assert.equal(draft.rows.length, n)
  assert.equal(blocked, 456)
  assert(actual.rows.every(r => r.gate === '待核'))
  console.log('PASS 1,200 份本地虚构原文 · 模拟模型输出 · 未调用云端', {
    requests,
    documents: s.docs.length,
    entities: s.entities.length,
    blocked,
    localSeconds: +((batch - start) / 1000).toFixed(2),
    analysisMs: Math.round(performance.now() - batch),
  })
} finally {
  queue.close()
  db.db.close()
}
