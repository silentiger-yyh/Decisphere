import { z } from 'zod'
import { LocalError, Store, hash } from './storage.ts'
import { norm, terms, savedTabs } from '../../core/archive.ts'
import type { Change, Evidence } from '../../core/model.ts'
import { id as newId, sources, types } from '../../core/model.ts'
import type { Edition, SavedSearch } from '../../core/archive.ts'

const selection = z.object({
  id: z.string().max(150).optional(),
  q: z.string().max(220).default(''),
  cursor: z.number().int().nonnegative().default(0),
  removed: z.boolean().default(false),
})
// Only explicit history requests scan local revisions. Search a revision once,
// with bounded previews. Opening one version does not rewrite current items.
export function editions(db: Store, sid: string, raw: unknown) {
  db.get(sid)
  const { id, q, cursor, removed } = selection.parse(raw)
  const query = terms(q)
  const seen = new Set<string>()
  const current = new Set(
    db.db
      .prepare("SELECT id FROM current WHERE space=? AND json_extract(body,'$.type')='evidence'")
      .all(sid)
      .map(t => String(t.id)),
  )
  const results: Edition[] = []
  let found = 0
  for (const row of db.db
    .prepare('SELECT rev,at,title,delta FROM changes WHERE space=? ORDER BY rev DESC')
    .iterate(sid)) {
    const delta = JSON.parse(String(row.delta)) as Change
    for (const doc of delta.put ?? []) {
      if (doc.type !== 'evidence' || (id && id !== doc.id) || (removed && current.has(doc.id))) continue
      const body = norm(doc.text)
      const meta = norm(
        [
          doc.title,
          doc.channel,
          doc.source,
          doc.url,
          doc.date,
          doc.origin,
          doc.memo,
          doc.inactiveNote,
          ...doc.tags,
          ...doc.files.map(f => f.name),
          doc.ai?.summary,
          ...doc.claims.map(c => c.label + c.value + c.unit),
        ].join(' '),
      )
      if (!query.every(q => body.includes(q) || meta.includes(q))) continue
      if (!id) {
        const signature =
          doc.id +
          '|' +
          hash(
            Buffer.from(
              JSON.stringify([
                doc.title,
                doc.text,
                doc.date,
                doc.url,
                doc.source,
                doc.files.map(f => f.hash),
              ]),
            ),
          )
        if (seen.has(signature)) continue
        seen.add(signature)
      }
      if (found++ < cursor) continue
      if (results.length >= 35) return { results, next: cursor + results.length }
      const at = Math.max(0, body.indexOf(query.findLast(t => body.includes(t)) || '') - 36)
      results.push({
        id: doc.id,
        rev: Number(row.rev),
        at: Number(row.at),
        title: doc.title,
        action: String(row.title),
        preview: (at ? '…' : '') + doc.text.slice(at, at + 126) + (doc.text.length > at + 126 ? '…' : ''),
        source: doc.source,
        date: doc.date,
        off: !!doc.inactiveAt,
        removed: !current.has(doc.id),
        check: doc.check,
      })
    }
  }
  return { results, next: 0 }
}
export function edition(db: Store, sid: string, id: string, rev: number): Evidence {
  db.get(sid)
  if (!Number.isSafeInteger(rev) || rev <= 0) throw new LocalError('请输入有效的版本号。')
  const r = db.db.prepare('SELECT delta FROM changes WHERE space=? AND rev=?').get(sid, rev)
  if (r) {
    const doc = (JSON.parse(String(r.delta)) as Change).put?.find(item => item.id === id)
    if (doc?.type === 'evidence') return doc
  }
  throw new LocalError('找不到这份原件的对应版本。', 404)
}
const blank = z.literal('')
const date = z.iso.date().or(blank)
const criteria = z
  .object({
    q: z.string().max(220),
    filter: z.enum(savedTabs),
    tag: z.string().max(240),
    nat: z.enum(types).or(blank),
    channel: z.enum(sources).or(blank),
    target: z.string().max(150),
    manual: z.enum(['有效', '无效', '']),
    source: z.string().max(240),
    metric: z.string().max(150),
    basis: z.enum(['收集日', '发生日']),
    month: z.string().regex(/^(?:\d{4}-(?:0[1-9]|1[0-2])|待补)?$/),
    from: date,
    to: date,
  })
  .strict()
const action = z.discriminatedUnion('action', [
  z
    .object({ action: z.literal('save'), name: z.string().trim().min(1).max(48), conditions: criteria })
    .strict(),
  z.object({ action: z.literal('remove'), id: z.string().regex(/^search_[a-f0-9]{20}$/) }).strict(),
])
// Queries are local preferences. They contain no stored result lists, never
// change the evidence history and are deleted along with their workspace.
export function savedSearches(db: Store, sid: string, input?: unknown): SavedSearch[] {
  db.get(sid)
  if (input !== undefined) {
    const op = action.parse(input)
    if (op.action === 'remove') {
      if (!db.db.prepare('DELETE FROM saved_searches WHERE space=? AND id=?').run(sid, op.id).changes)
        throw new LocalError('这条常用筛选已不存在，请刷新资料库。', 404)
    } else {
      const { from, to } = op.conditions
      if (from && to && from > to) throw new LocalError('请检查起始日与截止日。')
      if (db.db.prepare('SELECT 1 FROM saved_searches WHERE space=? AND name=?').get(sid, op.name))
        throw new LocalError('已有同名的常用筛选，请换一个名称。')
      db.db
        .prepare('INSERT INTO saved_searches VALUES(?,?,?,?)')
        .run(sid, newId('search'), op.name, JSON.stringify(op.conditions))
    }
  }
  return db.db
    .prepare('SELECT id,name,conditions FROM saved_searches WHERE space=? ORDER BY rowid DESC')
    .all(sid)
    .map(r => ({
      id: String(r.id),
      name: String(r.name),
      conditions: criteria.parse(JSON.parse(String(r.conditions))),
    }))
}
