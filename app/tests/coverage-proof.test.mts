import test from 'node:test'
import assert from 'node:assert/strict'
import { newDoc, day } from '../src/core/model.ts'
import { groupSources } from '../src/core/engine.ts'
import { cite } from '../src/engines/cognition/relations.ts'
import type { Finding } from '../src/engines/cognition/relations.ts'
import { collectSegments } from '../src/engines/cognition/discovery/corpus.ts'
import { roster } from '../src/engines/cognition/discovery/reading.ts'
import type { StoredBatch } from '../src/engines/cognition/discovery/reading.ts'
import { countMeetings } from './retrieval-metrics.mts'
import { coverageIndex } from '../src/engines/cognition/discovery/coverage.ts'

test('复核预算 · 只有在预算内安排了整组，才计为主动提名的相遇', () => {
  const page = (...ids: string[]) => ({ items: ids.map(id => ({ id })) })
  const plan = {
    batches: [page('a', 'b', 'c'), page('a', 'b', 'd')],
    routes: [
      { why: '跨批路径', ids: ['a', 'b', 'd'] },
      { why: '交错抽查', ids: ['b', 'c'] },
    ],
  }
  const result = (budget: number) =>
    countMeetings(
      [
        ['a', 'b'],
        ['b', 'c'],
        ['a', 'e'],
        ['f', 'g'],
      ],
      [{ keys: ['f', 'g'] }],
      plan,
      budget,
    )
  assert.deepEqual(result(1), { first: 1, directed: 0, incidental: 2, missed: 1, directedPlusFirst: 1 })
  assert.deepEqual(result(2), { first: 1, directed: 1, incidental: 1, missed: 1, directedPlusFirst: 2 })
})

test('复核凭据 · 计划配对、抽查、同批出现、分别引用与整组共同引用分开', () => {
  const docs = [
    '活动安排在18点以后',
    '停靠站更换通知',
    '末班车辆班次说明',
    '虚构的村口修路记录',
    '面包烤箱预约办法',
    '楼下儿童合唱班',
  ].map((text, i) => newDoc({ title: '虚构' + i, text }))
  const list = roster(collectSegments(docs, groupSources(docs).group, day()), x => x)
  const ids = docs.map(d => list.byDoc.get(d.id)![0].id)
  const link = (...indexes: number[]): Finding => ({
    type: '模型研判',
    title: '虚构',
    body: '',
    action: '',
    priority: 1,
    subjects: [],
    anchors: indexes.map(i => cite(docs[i], '支持', docs[i].text)),
  })
  const b: StoredBatch = {
    id: 'cross',
    phase: '交叉复核',
    keys: ids,
    facets: [],
    usage: 0,
    date: day(),
    routes: [
      { ids: ids.slice(0, 3), why: '跨批路径' },
      { ids: ids.slice(2, 4), why: '联合检索', basis: '双向问题' },
      { ids: ids.slice(3, 5), why: '交错抽查' },
    ],
    result: { links: [link(0, 1), link(1, 2), link(2, 3), link(3, 4), link(4, 5)], ideas: [], rejected: 0 },
  }
  const index = coverageIndex(list, [b])
  assert.equal(index.totals.reviewed, 6)
  assert.equal(index.totals.paired, 4)
  assert.equal(index.totals.together, 2)
  const items = docs.map(d => index.source(d.id).details[0])
  assert(items.every(d => d.cited))
  assert(items[0].matches.every(m => !m.cited))
  assert.equal(items[2].matches.filter(m => m.cited).length, 1)
  assert.match(items[2].matches.find(m => m.cited)!.explanation, /两边的问题/)
  assert.equal(items[2].matches.find(m => m.cited)!.doc, docs[3].id)
  assert.match(items[5].pairingNote, /同批/)
  const old = coverageIndex(list, [{ ...b, routes: undefined }])
  assert.equal(old.totals.together, 0)
  assert.equal(old.totals.paired, 0)
  assert.match(old.source(docs[1].id).details[0].pairingNote, /旧批次/)
  const joint = coverageIndex(list, [{ ...b, result: { ...b.result, links: [link(0, 1, 2)] } }])
  assert.equal(joint.totals.together, 3)
})
