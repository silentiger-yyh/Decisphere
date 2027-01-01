import assert from 'node:assert/strict'
import test from 'node:test'
import { makeProfile, newEntity, newDoc, makeClaim, asState, day } from '../src/core/model.ts'
import type { Evidence } from '../src/core/model.ts'
import { analyze, evidenceSlice, claimCheck, groupSources } from '../src/core/engine.ts'
import {
  attention,
  archiveIndex,
  archiveResults,
  emptyFilters,
  validity,
  reviewDate,
  freshness,
  recordChanges,
  excerpt,
} from '../src/core/archive.ts'
import { edition, editions, savedSearches } from '../src/backend/persistence/editions.ts'
import { estimate } from '../src/engines/decision/estimate.ts'
import { aiIdeas, graphEvidence } from '../src/core/intelligence.ts'
import { reviewQueue } from '../src/core/review.ts'
import { relationScene } from '../src/core/geometry.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { mergeReadings } from '../src/backend/ai/linker.ts'
import { buildRequest } from '../src/backend/ai/reading.ts'
import { sample } from '../src/core/connections.ts'
import { responseFor } from './connection-fixture.mts'
import { checkFeed } from '../src/backend/application/monitor.ts'
function fixture() {
  const profile = makeProfile()
  const metric = profile.metrics.find(m => m.key === 'quote')!
  metric.maxAge = 7
  metric.limit = 310
  metric.weight = 1
  profile.metrics = [metric]
  const estate = newEntity('星潮里', '小区')
  const building = newEntity('2 栋', '楼栋', estate.id)
  const home = newEntity('901 室', '房源', building.id)
  const quote = (price: number, date: string, extra: Partial<Evidence> = {}) =>
    newDoc({
      title: '星潮里报价',
      text: '901 室挂牌价 ' + price + ' 万',
      date,
      source: '挂牌页',
      addedAt: new Date('2026-05-18T09:22:00').getTime(),
      check: '已核实',
      targets: [home.id],
      claims: [makeClaim(home.id, metric, price)],
      ...extra,
    })
  const docs = [quote(318, '2026-03-01'), quote(298, '2026-03-04')]
  const state = () => asState([profile, estate, building, home, ...docs])
  const row = (date = '2026-03-06') => analyze(state(), {}, date).rows[0]
  return { profile, metric, estate, home, quote, docs, state, row }
}
test('真实性与用户有效性相互独立，停用、恢复和有效期影响门槛，不会给旧资料续期', () => {
  const { row, docs, metric, state } = fixture()
  assert.equal(row().gate, '通过')
  docs[1] = validity(docs[1], false, 1234, '房源已撤回')
  assert.equal(docs[1].check, '已核实')
  assert.equal(docs[1].inactiveNote, '房源已撤回')
  assert.equal(claimCheck(docs[1], docs[1].claims[0]), '已核实')
  assert.equal(row().gate, '拦截')
  assert.equal(row().cells[0].val, 318)
  assert.equal(row().cells[0].refs[0].skip, '手动设为无效')
  assert.equal(evidenceSlice(docs).length, 1)
  assert.equal(row('2026-03-09').gate, '待核')
  docs[1] = validity(docs[1], true)
  assert(!docs[1].inactiveAt)
  assert.equal(row().cells[0].val, 298)
  assert.equal(reviewDate(docs[1], docs[1].claims[0], metric), '2026-03-11')
  assert.equal(row('2026-03-11').cells[0].val, 298)
  assert.equal(row('2026-03-12').cells[0].flag, '过期')
  docs[1].check = '待核实'
  assert.equal(row().cells[0].flag, '冲突')
  assert.equal(row().gate, '待核')
  docs[1].inactiveAt = 88
  assert.equal(reviewQueue(analyze(state(), {}, '2026-03-06')).length, 0)
  docs[1].check = '已否定'
  docs[1] = validity(docs[1], true)
  assert.equal(row().cells[0].val, 318)
})
test('新快照过期后更早的长效值不会复活。未核新报价、同日矛盾和不同口径不能覆盖', () => {
  const { docs, quote, row, home, metric } = fixture()
  metric.maxAge = 0
  docs[1].until = '2026-03-05'
  assert.equal(row().cells[0].flag, '过期')
  docs[1].until = ''
  docs.push(quote(301, '2026-03-04'))
  assert.equal(row().cells[0].flag, '冲突')
  const changes = recordChanges(docs, home.id, metric.key, '万')
  assert(changes[0].conflict && changes[1].conflict && changes.every(r => r.diff === null))
  docs[2].check = '已否定'
  assert.equal(row().cells[0].val, 298)
  docs[2].check = '待核实'
  docs[2].date = '2026-03-05'
  assert.equal(row().cells[0].flag, '冲突')
  const data = recordChanges(docs, home.id, metric.key, '万')
  assert.equal(data[0].diff, null)
  assert.equal(data[1].diff, -20)
  docs[2].claims[0].key = 'cost'
  assert.equal(row().cells[0].val, 298)
  assert.equal(recordChanges(docs, home.id, 'quote', '万').length, 2)
})
test('一份材料多日期多指标，单项到期仍保留其他有效值；手动无效不产生时效提醒', () => {
  const { docs, metric, home } = fixture()
  const d = docs[1],
    map = new Map([[metric.key, metric]])
  d.claims.push(
    makeClaim(home.id, { key: 'area', label: '建筑面积', unit: '㎡' }, 106, { observedOn: '2026-03-02' }),
  )
  const a = freshness(d, map, '2026-03-09')
  assert(a.soon && !a.late)
  assert.equal(a.next, '2026-03-11')
  assert.equal(a.last, '2026-03-04')
  const b = freshness(d, map, '2026-03-12')
  assert(b.late && b.label === '部分过期' && b.expired === 1)
  assert(!freshness(validity(d, false), map, '2026-03-12').due)
  d.claims[0].until = '2026-03-05'
  assert.equal(reviewDate(d, d.claims[0], metric), '2026-03-05')
})
test('按发生日与收集日找回补录，支持多字段关键词、祖先对象、标签、来源与日期交集', () => {
  const { docs, estate, metric, state } = fixture()
  const d = docs[1]
  d.tags = ['重点', '单独标签']
  d.memo = '物业通知'
  d.text = '前文'.repeat(150) + '邻居说降价 20 万。'
  d.source = '群聊记录'
  d.claims.push({ ...d.claims[0], observedOn: '2026-02-10', value: 321 })
  docs.push(validity(newDoc({ title: '无日期', date: '', text: '历史现场' }), false))
  const idx = archiveIndex(state(), '2026-03-06')
  const f = {
    ...emptyFilters,
    basis: '发生日' as const,
    q: '星潮里 物业 降价',
    source: '群聊记录',
    tag: '重点',
    month: '2026-02',
    target: estate.id,
  }
  const hit = archiveResults(idx.records, f)
  assert.equal(hit.results.length, 1)
  assert.equal(hit.results[0].date, '2026-02-10')
  assert(excerpt(hit.results[0].row, hit.query).text.includes('降价'))
  assert.deepEqual(hit.buckets, [
    ['2026-03', 1],
    ['2026-02', 1],
  ])
  assert.equal(archiveResults(idx.records, { ...f, basis: '收集日' }).results.length, 0)
  assert.equal(archiveResults(idx.records, { ...f, basis: '收集日', month: '2026-05' }).results.length, 1)
  assert.equal(archiveResults(idx.records, { ...f, month: '', from: '2026-03-05' }).results.length, 0)
  assert.equal(
    archiveResults(idx.records, { ...emptyFilters, manual: '无效' }).results[0].row.d.title,
    '无日期',
  )
  assert.equal(
    archiveResults(idx.records, { ...emptyFilters, basis: '发生日', month: '待补' }).results.length,
    1,
  )
  assert.equal(archiveResults(idx.records, { ...emptyFilters, metric: metric.key }).results.length, 2)
})
test('无效快照仍可在资料库回看，不能把两个独立证据错误合并为同源', () => {
  const { docs, state } = fixture()
  docs[0].url = 'https://example.org/test'
  docs[1].origin = '说明'
  docs.push(validity(newDoc({ title: '中间转发', text: '无效', url: docs[0].url, origin: '说明' }), false))
  assert.equal(groupSources(docs).members.size, 3)
  assert.equal(archiveIndex(state(), '2026-03-04').records[0].chain, 3)
})
test('AI 唯一来源停用后，指标、三维图、待核数字、后续提示词与候选对象同时退出', () => {
  const d = newDoc({ text: sample, title: '虚构材料' }),
    p = makeProfile()
  const reading = responseFor()
  reading.ideas[0].label = '未确认的自定义指标'
  const s = mergeReadings(asState([p, d]), d, [{ reading, text: sample }], '样本').state
  assert.equal(estimate(s, day()).result.rows.length, 1)
  assert(aiIdeas(s, day()).length > 0)
  s.docs[0] = validity(s.docs[0], false)
  const a = analyze(s)
  assert.equal(estimate(s, day()).result.rows.length, 0)
  assert.equal(aiIdeas(s, day()).length, 0)
  assert.equal(reviewQueue(a).length, 0)
  assert.equal(relationScene(s, a, '', false, true).nodes.length, 0)
  const next = newDoc({ title: '新材料', text: '星潮里又有消息了。' })
  const input = buildRequest(s, [{ doc: next, text: next.text, part: 0 }]).input
  assert(!input.includes('未确认的自定义指标'))
  assert(!input.includes('901'))
})
test('同一网页正文变化才新增，失败不改旧指纹，检查日不自动当发生日', async () => {
  const p = makeProfile()
  const s = asState([p])
  const f = {
    type: 'feed' as const,
    id: 'feed_test',
    name: '测试网页',
    url: 'https://example.org/test',
    last: 0,
    stamp: '',
    error: '',
    target: '',
    auto: true,
  }
  let stamp = 'a'
  {
    const read = async () => ({ title: '虚构房源', text: sample, url: f.url, stamp })
    const first = await checkFeed(f, s, read)
    assert(first.doc && first.doc.date === '' && first.feed.lastSuccess)
    assert.equal(first.doc.origin, f.id)
    const second = await checkFeed(first.feed, s, read)
    assert.equal(second.doc, null)
    stamp = 'b'
    const next = await checkFeed(second.feed, s, read)
    assert(next.doc && next.doc.id !== first.doc.id && next.doc.origin === f.id)
    const html = sample + ' 2026年1月2日挂牌价 318 万元'
    const d = { ...first.doc, text: html }
    const reading = responseFor()
    reading.observations[0].quote = '2026年1月2日挂牌价 318 万元'
    const merged = mergeReadings(asState([p, d]), d, [{ reading, text: html }], '样本')
    assert.equal(merged.doc.claims.find(c => c.key === 'quote')?.observedOn, '2026-01-02')
    const failed = await checkFeed(next.feed, s, async () => {
      throw Error('站点暂不可读')
    })
    assert.equal(failed.doc, null)
    assert.equal(failed.feed.stamp, 'b')
    assert.equal(failed.feed.lastSuccess, next.feed.lastSuccess)
    assert(failed.feed.error.includes('暂不可读'))
  }
})
test('版本检索可查修改前和已移除的原件，不跨空间，不改当前版本，支持多页与附件', () => {
  const db = new Store(':memory:', false)
  try {
    const sid = db.newSpace('武汉市', '历史'),
      other = db.newSpace('武汉市', '另一空间')
    const bytes = Buffer.from('附件测试')
    const hash = db.upload(sid, bytes)
    const d = newDoc({
      title: '测试资料',
      text: '第一稿 降价 20 万',
      files: [{ hash, size: bytes.length, name: '附件.txt', mime: 'text/plain' }],
    })
    const docs = Array.from({ length: 38 }, (_, i) =>
      newDoc({ title: '额外记录 ' + i, text: '另一批 ' + i }),
    )
    db.save(sid, 1, { title: '第一笔', put: [d, ...docs] })
    db.save(sid, 2, { title: '修改', put: [{ ...d, text: '修改后降价 12 万' }] })
    db.save(sid, 3, { title: '无效', put: [validity({ ...d, text: '修改后降价 12 万' }, false)] })
    assert.equal(editions(db, sid, { id: d.id }).results.length, 3)
    assert.equal(editions(db, sid, { q: '降价' }).results.length, 2)
    assert.equal(editions(db, sid, { q: '降价', removed: true }).results.length, 0)
    db.save(sid, 4, { title: '移除', drop: [d.id] })
    const hits = editions(db, sid, { q: '降价 第一稿', removed: true }).results
    assert.equal(hits.length, 1)
    assert.equal(hits[0].rev, 2)
    assert.equal(edition(db, sid, d.id, 2).text, d.text)
    assert.deepEqual(Buffer.from(db.file(sid, hash)), bytes)
    assert(edition(db, sid, d.id, 4).inactiveAt)
    assert.throws(() => edition(db, other, d.id, 2))
    assert.equal(editions(db, other, { q: '降价' }).results.length, 0)
    const page = editions(db, sid, { q: '另一批' })
    assert.equal(page.next, 35)
    assert.equal(editions(db, sid, { q: '另一批', cursor: page.next }).results.length, 3)
    const copy = db.importBackup(db.backup(sid))
    assert(edition(db, copy, d.id, 4).inactiveAt)
    assert.equal(db.get(sid).rev, 5)
    assert(!db.items(sid).some(x => x.id === d.id))
  } finally {
    db.db.close()
  }
})
test('首页只提醒当前计分证据，预告到期后的硬门槛变化，有长期同值佐证时不误报', () => {
  const { docs, metric, state } = fixture()
  const today = analyze(state(), {}, '2026-03-05')
  const hits = attention(today)
  assert.equal(hits.length, 1)
  assert(hits[0].gate && hits[0].lead && !hits[0].expired)
  assert.equal(hits[0].next, '2026-03-12')
  const future = analyze(state(), {}, hits[0].next)
  assert.equal(future.rows[0].gate, '待核')
  assert(attention(future)[0].expired)
  metric.maxAge = 0
  docs[1].until = '2026-03-06'
  docs.push({ ...structuredClone(docs[1]), id: 'independent', until: '', text: '独立核实同一数值' })
  assert.equal(attention(analyze(state(), {}, '2026-03-05')).length, 0)
})
test('单项停用仅撤下该项，整份资料的其他事实、原文、历史版本及已核实状态保留', () => {
  const { docs, metric, home, profile, state } = fixture()
  const area = makeProfile().metrics.find(m => m.key === 'area')!
  profile.metrics.push(area)
  docs.splice(0, 1)
  const d = docs[0]
  d.claims.push(makeClaim(home.id, area, 106))
  d.claims[0].inactiveAt = 1234
  const a = analyze(state(), {}, '2026-03-05')
  assert.equal(a.rows[0].gate, '待核')
  assert.equal(a.rows[0].cells[0].refs[0].skip, '单项设为无效')
  assert.equal(a.rows[0].cells[1].val, 106)
  assert.equal(evidenceSlice(docs)[0].claims.length, 1)
  assert.equal(recordChanges(docs, home.id, metric.key, '万')[0].verified, false)
  assert(!attention(a).length)
  assert.equal(claimCheck(d, d.claims[0]), '已核实')
  d.claims[0].inactiveAt = undefined
  assert.equal(analyze(state(), {}, '2026-03-05').rows[0].cells[0].val, 298)
  assert.equal(analyze(state(), {}, '2026-03-12').rows[0].gate, '待核')
})
test('AI 重新阅读不会偷偷恢复用户停用的数值，内容修改需重新核实', () => {
  const d = newDoc({ text: sample, title: '原文' }),
    p = makeProfile()
  const pieces = [{ reading: responseFor(), text: sample }]
  const first = mergeReadings(asState([p, d]), d, pieces, '虚构 A')
  first.doc.claims[0].inactiveAt = 123
  const next = mergeReadings(first.state, first.doc, pieces, '虚构 B')
  assert.equal(next.doc.claims.length, 2)
  assert.equal(next.doc.claims.filter(c => c.key === 'quote' && c.inactiveAt).length, 1)
  assert(!aiIdeas(next.state, day()).some(g => g.metric.label === '挂牌价'))
  const projected = { ...next.state, docs: graphEvidence(next.state) }
  assert(!estimate(projected, day()).ideas.some(g => g.metric.label === '挂牌价'))
  assert(next.state.docs[0].ai!.ideas.some(i => i.label === '挂牌价'))
  assert(estimate(next.state, day()).result.rows[0].cells.some(c => c.val === 106))
})
test('选定指标后按对应对象与该项实际日期检索，不用同份资料中其他数值的日期', () => {
  const { docs, metric, estate, home, state } = fixture()
  const other = newEntity('虚构房源 B', '房源')
  docs.splice(0, 1)
  const d = docs[0]
  d.claims[0].observedOn = '2026-02-02'
  d.claims.push(
    makeClaim(home.id, { key: 'area', label: '建筑面积', unit: '㎡' }, 106, { observedOn: '2026-03-03' }),
  )
  d.claims.push(makeClaim(other.id, metric, 400, { observedOn: '2026-04-04' }))
  const s = state()
  s.entities.push(other)
  const idx = archiveIndex(s, '2026-05-10')
  const f = { ...emptyFilters, basis: '发生日' as const, metric: metric.key, target: estate.id }
  assert.deepEqual(archiveResults(idx.records, f).buckets, [['2026-02', 1]])
  assert.equal(archiveResults(idx.records, { ...f, month: '2026-03' }).results.length, 0)
  assert.equal(archiveResults(idx.records, { ...f, target: other.id }).results[0].date, '2026-04-04')
  assert.equal(archiveResults(idx.records, { ...f, target: other.id, metric: 'area' }).results.length, 0)
  assert.equal(archiveResults(idx.records, { ...f, basis: '收集日' }).results[0].date, '2026-05-18')
})
test('常用筛选随新增资料变化、按空间隔离，不写入历史或备份，删空间后清除', () => {
  const db = new Store(':memory:', false)
  try {
    const sid = db.newSpace('武汉市', '查询甲'),
      other = db.newSpace('武汉市', '查询乙')
    const { subset, ...criteria } = emptyFilters
    const save = {
      action: 'save',
      name: '仅自己查看的查询',
      conditions: { ...criteria, q: '降价 重点', basis: '发生日' },
    }
    const row = savedSearches(db, sid, save)[0]
    assert.equal(db.get(sid).rev, 1)
    assert.throws(() => savedSearches(db, sid, save), /同名/)
    assert.throws(
      () =>
        savedSearches(db, sid, {
          ...save,
          name: '非法日期',
          conditions: { ...criteria, from: '2026-04-09', to: '2026-01-01' },
        }),
      /起始日/,
    )
    assert.throws(() => savedSearches(db, sid, { ...save, conditions: { ...criteria, subset: ['d1'] } }))
    assert.throws(() => savedSearches(db, other, { action: 'remove', id: row.id }), /不存在/)
    assert.deepEqual(savedSearches(db, other), [])
    const find = () =>
      archiveResults(archiveIndex(asState(db.items(sid)), day()).records, {
        ...savedSearches(db, sid)[0].conditions,
        subset: null,
      }).results.length
    assert.equal(find(), 0)
    db.save(sid, 1, { title: '新增', put: [newDoc({ title: '降价', text: '新信息', tags: ['重点'] })] })
    assert.equal(find(), 1)
    const backup = db.importBackup(db.backup(sid))
    assert.deepEqual(savedSearches(db, backup), [])
    assert.equal(savedSearches(db, sid, { action: 'remove', id: row.id }).length, 0)
    savedSearches(db, sid, save)
    db.remove(sid, db.get(sid).name, 2)
    assert.equal(db.db.prepare('SELECT count(*) AS n FROM saved_searches').get()?.n, 0)
  } finally {
    db.db.close()
  }
})
