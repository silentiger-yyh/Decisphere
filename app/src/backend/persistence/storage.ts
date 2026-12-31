import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { z } from 'zod'
import { apply, asState, day, id, itemSchema, makeProfile, validate } from '../../core/model.ts'
import type { Change, Item, Space, Version } from '../../core/model.ts'
import { trackedItem } from '../../core/traces.ts'
import type { LinkPeriod } from '../../core/traces.ts'
import { example } from '../../core/demo.ts'

export const MB = 1024 * 1024
export const FILE_MAX = 40 * MB
export const BUNDLE_MAX = 420 * MB
const delta = z.object({
  title: z.string().trim().min(1).max(320),
  put: z.array(itemSchema).max(100000).default([]),
  drop: z.array(z.string().max(180)).max(100000).default([]),
})
const revision = z.object({ at: z.number().int(), date: z.iso.date(), change: delta })
export const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
export class LocalError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}
export class Store {
  db: DatabaseSync
  constructor(path: string, seed = true) {
    this.db = new DatabaseSync(path)
    this.db.exec(
      'PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;PRAGMA busy_timeout=4000;PRAGMA foreign_keys=ON;PRAGMA secure_delete=ON;',
    )
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY, name TEXT, city TEXT, demo INT, rev INTEGER, updated INTEGER);' +
        'CREATE TABLE IF NOT EXISTS changes(space TEXT REFERENCES spaces(id) ON DELETE CASCADE, rev INTEGER, at INTEGER, date TEXT, title TEXT, delta TEXT,PRIMARY KEY(space,rev));' +
        'CREATE TABLE IF NOT EXISTS current(space TEXT REFERENCES spaces(id) ON DELETE CASCADE,id TEXT, body TEXT, PRIMARY KEY(space,id));' +
        'CREATE TABLE IF NOT EXISTS files(space TEXT REFERENCES spaces(id) ON DELETE CASCADE, hash TEXT, body BLOB, uploaded INTEGER, committed INTEGER DEFAULT 0, PRIMARY KEY(space,hash));' +
        'CREATE TABLE IF NOT EXISTS saved_searches(space TEXT REFERENCES spaces(id) ON DELETE CASCADE,id TEXT, name TEXT NOT NULL, conditions TEXT NOT NULL, PRIMARY KEY(space,id),UNIQUE(space,name));' +
        'CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT);',
    )
    this.db.prepare('DELETE FROM files WHERE committed=0 AND uploaded<?').run(Date.now() - 24 * 3600000)
    if (seed && !this.list().length) this.sample()
  }
  transaction<T>(action: () => T) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = action()
      this.db.exec('COMMIT')
      return value
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  list() {
    return this.db
      .prepare('SELECT * FROM spaces ORDER BY updated DESC')
      .all()
      .map(s => ({ ...s, demo: !!s.demo }) as Space)
  }
  get(sid: string) {
    const s = this.db.prepare('SELECT * FROM spaces WHERE id=?').get(sid)
    if (!s) throw new LocalError('该空间不存在或已被删除', 404)
    return { ...s, demo: !!s.demo } as Space
  }
  empty(demo = false) {
    const sid = id('space')
    this.db.prepare('INSERT INTO spaces VALUES(?,?,?,?,?,?)').run(sid, '', '', Number(demo), 0, Date.now())
    return sid
  }
  newSpace(
    city: string,
    title: string,
    blank = false,
    budget: number | null = null,
    beds: number | null = null,
  ) {
    return this.transaction(() => {
      const sid = this.empty()
      const profile = makeProfile(city, title)
      if (blank)
        profile.metrics.forEach(m => {
          m.weight = 0
        })
      profile.metrics[0].limit = budget
      profile.metrics[1].limit = beds
      if (!blank && budget !== null && budget > 0) {
        profile.metrics[0].ideal = Math.round(budget * 0.8 * 10) / 10
        profile.metrics[0].worst = Math.max(
          Math.round(budget * 1.1 * 10) / 10,
          profile.metrics[0].ideal + 0.1,
        )
      }
      this.commit(sid, 0, { title: '建立 ' + city + ' 决策空间', put: [profile] })
      return sid
    })
  }
  sample() {
    const { first, changes } = example()
    return this.transaction(() => {
      const sid = this.empty(true)
      this.commit(sid, 0, { title: '导入虚构案例与家庭需求', put: first }, Date.now() - 3 * 86400000)
      changes.forEach((c, i) => this.commit(sid, i + 1, c, Date.now() - (2 - i) * 86400000))
      return sid
    })
  }
  timeline(sid: string) {
    return this.db
      .prepare('SELECT rev,at,date,title FROM changes WHERE space=? ORDER BY rev DESC')
      .all(sid) as Version[]
  }
  references(sid: string, key: string) {
    const latest = this.get(sid).rev
    if (!key || key.length > 160) throw new LocalError('请指定追溯对象')
    const events: LinkPeriod[] = []
    const tracked = new Map<string, string>()
    let docs = 0,
      scenarios = 0
    function remove(id: string) {
      const name = tracked.get(id)
      if (!name) return false
      if (name.startsWith('资料')) docs--
      if (name.startsWith('情景')) scenarios--
      tracked.delete(id)
      return true
    }
    for (const x of this.db
      .prepare('SELECT rev,at,date,title,delta FROM changes WHERE space=? ORDER BY rev')
      .iterate(sid)) {
      const changes = JSON.parse(String(x.delta)) as Change
      let affected = false
      for (const id of changes.drop ?? []) if (remove(id)) affected = true
      for (const t of changes.put ?? []) {
        if (remove(t.id)) affected = true
        const name = trackedItem(t, key)
        if (!name) continue
        tracked.set(t.id, name)
        if (t.type === 'scenario') scenarios++
        if (t.type === 'evidence') docs++
        affected = true
      }
      if (!affected) continue
      const rev = Number(x.rev)
      if (events.length && !events.at(-1)!.removed) events.at(-1)!.to = rev - 1
      events.push({
        rev,
        at: Number(x.at),
        date: String(x.date),
        title: String(x.title),
        to: tracked.size ? latest : rev,
        docs,
        scenarios,
        examples: Array.from(tracked.values()).slice(0, 3),
        removed: !tracked.size,
      })
    }
    return events.reverse()
  }
  items(sid: string, rev?: number) {
    if (rev === undefined)
      return this.db
        .prepare('SELECT body FROM current WHERE space=? ORDER BY rowid')
        .all(sid)
        .map(x => JSON.parse(String(x.body)) as Item)
    if (!Number.isInteger(rev) || rev < 1 || rev > this.get(sid).rev)
      throw new LocalError('版本不存在', 404)
    let items: Item[] = []
    for (const x of this.db
      .prepare('SELECT delta FROM changes WHERE space=? AND rev<=? ORDER BY rev')
      .iterate(sid, rev))
      items = apply(items, JSON.parse(String(x.delta)))
    return items
  }
  publicState(sid: string, rev?: number) {
    const space = this.get(sid),
      history = this.timeline(sid)
    return { space, history, items: this.items(sid, rev) }
  }
  commit(sid: string, base: number, input: Change, at = Date.now(), date = day(0, new Date(at))) {
    const existing = this.get(sid)
    if (base !== existing.rev)
      throw new LocalError('另一窗口已更新当前空间，请刷新后重新提交。未覆盖新版本。', 409)
    const d = delta.parse(input)
    if (!d.put.length && !d.drop.length) throw new LocalError('未提交改动')
    if (d.put.length !== new Set(d.put.map(i => i.id)).size) throw new LocalError('重复提交了同一对象')
    const items = this.items(sid)
    const old = new Map(items.map(i => [i.id, i.type]))
    for (const i of d.put)
      if (old.has(i.id) && old.get(i.id) !== i.type) throw new LocalError('不能修改数据类型')
    const next = apply(items, d)
    validate(next)
    const p = asState(next).profile
    const put = this.db.prepare(
      'INSERT INTO current VALUES(?,?,?) ON CONFLICT(space,id) DO UPDATE SET body=excluded.body',
    )
    const drop = this.db.prepare('DELETE FROM current WHERE space=? AND id=?')
    const attach = this.db.prepare(
      'UPDATE files SET committed=1 WHERE space=? AND hash=? AND length(body)=?',
    )
    for (const k of d.drop) drop.run(sid, k)
    for (const item of d.put) {
      if (item.type === 'evidence')
        for (const f of item.files) {
          const r = attach.run(sid, f.hash, f.size)
          if (!r.changes) throw new LocalError('附件不完整，请重新添加 ' + f.name)
        }
      put.run(sid, item.id, JSON.stringify(item))
    }
    this.db
      .prepare('INSERT INTO changes VALUES(?,?,?,?,?,?)')
      .run(sid, base + 1, at, date, d.title, JSON.stringify(d))
    this.db
      .prepare('UPDATE spaces SET name=?,city=?,rev=?,updated=? WHERE id=?')
      .run(p.title, p.city, base + 1, at, sid)
    return this.get(sid)
  }
  save(sid: string, base: number, input: Change) {
    return this.transaction(() => this.commit(sid, base, input))
  }
  restore(sid: string, base: number, rev: number) {
    const items = this.items(sid, rev),
      before = this.items(sid)
    const keys = new Set(items.map(i => i.id))
    const live = new Map(before.map(i => [i.id, i]))
    const put = items.filter(i => {
      const prior = live.get(i.id)
      if (i.type === 'feed' && i.auto && (prior?.type !== 'feed' || !prior.auto || prior.url !== i.url))
        i.auto = false
      return i.type === 'profile' || JSON.stringify(prior) !== JSON.stringify(i)
    })
    this.save(sid, base, {
      title: '恢复至版本 ' + rev + '，保留其后历史',
      put,
      drop: before.filter(i => !keys.has(i.id)).map(i => i.id),
    })
  }
  remove(sid: string, name: string, base: number) {
    const s = this.get(sid)
    if (s.name !== name || s.rev !== base) throw new LocalError('名称或版本已变化，未执行删除')
    if (this.list().length === 1) throw new LocalError('请先创建另一个空间，再删除此空间')
    this.db.prepare('DELETE FROM spaces WHERE id=?').run(sid)
  }
  upload(sid: string, data: Buffer) {
    this.get(sid)
    if (!data.length || data.length > FILE_MAX) throw new LocalError('文件为空或超过 40 MB')
    const key = hash(data)
    this.db.prepare('INSERT OR IGNORE INTO files VALUES(?,?,?,?,0)').run(sid, key, data, Date.now())
    return key
  }
  file(sid: string, key: string) {
    const row = this.db.prepare('SELECT body FROM files WHERE space=? AND hash=?').get(sid, key)
    if (!row) throw new LocalError('找不到附件', 404)
    return row.body as Uint8Array
  }
  backup(sid: string) {
    const s = this.get(sid)
    const total = Number(
      this.db
        .prepare('SELECT coalesce(sum(length(body)),0) AS size FROM files WHERE space=? AND committed=1')
        .get(sid)?.size,
    )
    if (total > BUNDLE_MAX) throw new LocalError('资料超过单次备份上限，请退出服务后复制整个本地数据目录')
    const revisions = this.db
      .prepare('SELECT at,date,delta FROM changes WHERE space=? ORDER BY rev')
      .all(sid)
      .map(r => ({ at: r.at, date: r.date, change: JSON.parse(String(r.delta)) }))
    const manifest = strToU8(JSON.stringify({ format: 'Decisphere/1', demo: s.demo, revisions }))
    if (manifest.length + total > BUNDLE_MAX)
      throw new LocalError('备份超过 420 MB，请退出服务后复制整个本地数据目录')
    const files: Record<string, Uint8Array> = { 'decisphere.json': manifest }
    for (const r of this.db
      .prepare('SELECT hash,body FROM files WHERE space=? AND committed=1')
      .iterate(sid))
      files['files/' + r.hash] = r.body as Uint8Array
    return zipSync(files, { level: 1 })
  }
  importBackup(data: Uint8Array) {
    let total = 0
    const files = unzipSync(data, {
      filter: f => {
        if (!/^(decisphere\.json|files\/[a-f0-9]{64})$/.test(f.name)) throw new LocalError('非择境备份文件')
        total += f.originalSize
        if (total > BUNDLE_MAX || (f.name.startsWith('files/') && f.originalSize > FILE_MAX))
          throw new LocalError('备份超出限制')
        return true
      },
    })
    if (!files['decisphere.json']) throw new LocalError('缺少择境备份清单')
    const unpacked = z
      .object({
        format: z.literal('Decisphere/1'),
        demo: z.boolean(),
        revisions: z.array(revision).min(1).max(100000),
      })
      .parse(JSON.parse(strFromU8(files['decisphere.json'])))
    return this.transaction(() => {
      const sid = this.empty(unpacked.demo)
      for (const [k, file] of Object.entries(files)) {
        if (k.startsWith('files/') && this.upload(sid, Buffer.from(file)) !== k.slice(6))
          throw new LocalError('附件校验失败')
      }
      for (const [j, r] of unpacked.revisions.entries()) {
        // Never resume network activity from someone else's exported data.
        for (const i of r.change.put) if (i.type === 'feed') i.auto = false
        this.commit(sid, j, r.change, r.at, r.date)
      }
      const p = asState(this.items(sid)).profile
      this.commit(sid, unpacked.revisions.length, {
        title: '从备份建立独立副本，已关闭来源自动检查',
        put: [{ ...p, title: p.title.slice(0, 210) + ' · 恢复副本' }],
      })
      return sid
    })
  }
}
