import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Store, hash } from '../src/backend/persistence/storage.ts'
import { externalAddress, webPage } from '../src/backend/adapters/web.ts'
import { id, newDoc, newEntity, asState } from '../src/core/model.ts'
import type { Feed } from '../src/core/model.ts'
import { analyze } from '../src/core/engine.ts'
import { importRows } from '../src/core/extract.ts'
import { readFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { tmpdir } from 'node:os'
const make = () => new Store(':memory:', false)
test('恢复版本时保留已撤销的联网授权，不自动恢复旧地址的轮询', () => {
  const store = make(),
    sid = store.newSpace('武汉市', '来源权限')
  const feed: Feed = {
    type: 'feed',
    id: id('feed'),
    name: '当时页面',
    url: 'https://example.org/a',
    auto: true,
    last: 0,
    stamp: '',
    error: '',
    target: '',
  }
  store.save(sid, 1, { title: '开启自动检查', put: [feed] })
  store.save(sid, 2, { title: '关闭自动检查', put: [{ ...feed, auto: false }] })
  store.restore(sid, 3, 2)
  assert.equal(asState(store.items(sid)).feeds[0].auto, false)
  assert.equal(asState(store.items(sid, 2)).feeds[0].auto, true)
  store.save(sid, 4, { title: '更换授权地址', put: [{ ...feed, url: 'https://example.org/changed' }] })
  store.restore(sid, 5, 2)
  assert.equal(asState(store.items(sid)).feeds[0].auto, false)
  store.db.close()
})
test('断开数据库、重新打开、按版本回看、恢复产生新版本', () => {
  const dir = mkdtempSync(join(tmpdir(), 'DecisphereAudit-'))
  const path = join(dir, 'local.sqlite')
  let db = new Store(path, false)
  const sid = db.newSpace('武汉市', '我的空间')
  const o = newEntity('东区', '板块')
  db.save(sid, 1, { title: '我收藏的板块', put: [o] })
  db.db.close()
  db = new Store(path)
  assert.equal(db.get(sid).rev, 2)
  assert.deepEqual(db.items(sid)[1], o)
  db.restore(sid, 2, 1)
  assert.equal(db.items(sid).length, 1)
  assert.equal(db.items(sid, 2).length, 2)
  assert.equal(db.get(sid).rev, 3)
  db.db.close()
})
test('过期版本拒绝写入，提交中验证失败会整体回滚', () => {
  const db = make(),
    sid = db.newSpace('武汉市', '一')
  db.save(sid, 1, { title: '首次更新', put: [newEntity('天泉里')] })
  assert.throws(
    () => db.save(sid, 1, { title: '不能覆盖', put: [newDoc({ title: '另一窗口' })] }),
    /另一窗口/,
  )
  const missing = newDoc({
    title: '附件丢失',
    files: [{ name: 'not.txt', size: 3, hash: '1'.repeat(64), mime: 'text/plain' }],
  })
  assert.throws(
    () => db.save(sid, 2, { title: '附件异常', put: [newEntity('不应落盘'), missing] }),
    /附件不完整/,
  )
  assert.equal(db.items(sid).length, 2)
  assert.equal(db.timeline(sid).length, 2)
  db.db.close()
})
test('来源、资料、附件及历史备份，恢复副本关闭自动联网', () => {
  const db = make(),
    sid = db.newSpace('武汉市', '一')
  const f = Buffer.from('真实附件内容'),
    k = db.upload(sid, f)
  const doc = newDoc({
    title: '材料1',
    files: [{ hash: k, name: '原件.txt', mime: 'text/plain', size: f.length }],
  })
  const feed: Feed = {
    type: 'feed',
    id: id('feed'),
    name: '公开页面',
    url: 'https://example.com',
    auto: true,
    last: 0,
    stamp: '',
    error: '',
    target: '',
  }
  db.save(sid, 1, { title: '新增带附件的资料', put: [doc, feed] })
  db.save(sid, 2, { title: '编辑标题', put: [{ ...doc, title: '材料2' }] })
  const z = db.backup(sid)
  const copy = db.importBackup(z)
  assert.equal(db.get(copy).rev, 4)
  assert.notEqual(sid, copy)
  assert.equal(asState(db.items(copy, 2)).docs[0].title, '材料1')
  assert.equal(asState(db.items(copy)).docs[0].title, '材料2')
  assert.equal(asState(db.items(copy)).feeds[0].auto, false)
  assert.equal(asState(db.items(sid)).feeds[0].auto, true)
  assert.equal(hash(db.file(copy, k)), k)
  const items = unzipSync(z)
  items['files/' + k] = strToU8('故意损坏的一份备份')
  assert.throws(() => db.importBackup(zipSync(items)), /附件校验失败/)
  assert.equal(db.list().length, 2)
  db.db.close()
})
test('城市空间与附件相互隔离，删除必须给出最新版本及原名', () => {
  const db = make(),
    a = db.newSpace('武汉市', '一'),
    b = db.newSpace('成都市', '二')
  const k = db.upload(a, Buffer.from('仅一可见'))
  assert.throws(() => db.file(b, k))
  assert.throws(() => db.remove(a, '其他名称', 1))
  assert.throws(() => db.remove(b, '二', 2))
  db.remove(a, '一', 1)
  assert.equal(db.list().length, 1)
  assert.equal(db.list()[0].city, '成都市')
  assert.throws(() => db.file(a, k))
  assert.throws(() => db.remove(b, '二', 1))
  db.db.close()
})
test('1200 份来稿批次提交、恢复和回放', () => {
  const db = make(),
    sid = db.newSpace('武汉市', '原文', true)
  const s = asState(db.items(sid))
  const docs = importRows(JSON.parse(readFileSync('../推演资料/来稿流水.json', 'utf8')), s).docs
  db.save(sid, 1, { title: '批次', put: docs })
  const copy = db.importBackup(db.backup(sid))
  assert.equal(db.items(copy).length, 1201)
  assert.equal(
    analyze(asState(db.items(copy, 2))).members.size,
    analyze(asState(db.items(sid))).members.size,
  )
  db.db.close()
})
test('不可用来源拒绝联网，避免意外发送到本地设备', async () => {
  for (const addr of [
    '127.0.0.1',
    '10.0.0.3',
    '169.254.1.1',
    '192.168.0.1',
    '::1',
    '172.20.0.1',
    '100.68.0.1',
    '0.0.0.0',
  ])
    assert(!externalAddress(addr))
  for (const url of [
    'file:///C:/fake.txt',
    'http://example.com',
    'https://127.0.0.1/',
    'https://localhost/',
    'https://[::1]/',
    'https://abc:pass@example.com',
    'https://test.local/',
  ])
    await assert.rejects(webPage(url))
})
