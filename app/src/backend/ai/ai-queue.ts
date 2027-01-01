import { ReadingBatchError } from './reading-error.ts'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { LocalError, Store } from '../persistence/storage.ts'
import { reasonInactive } from '../../core/engine.ts'
import { asState, itemSchema, day } from '../../core/model.ts'
import type { Evidence, Change, Item } from '../../core/model.ts'
import { dropAuto, batchChars, batchCount } from '../../core/intelligence.ts'
import type { JobInfo, QueueState, JobState } from '../../core/intelligence.ts'
import { buildRequest, MAX_DOCS, MAX_TEXT, validateReadings, digest, splitText } from './reading.ts'
import type { Reading, Piece } from './reading.ts'
import { mergeReadings } from './linker.ts'
import type { Provider } from './codex.ts'
import type { Connections } from './connections.ts'
import { isConnection } from '../../core/connections.ts'

type Job = JobInfo & {
  separate?: number
  brief?: number
  space: string
  digest: string
  mode: string
  token: string
  payload: string
}
const consent = z.union([z.enum(['api', 'chatgpt']), z.string().refine(isConnection)])
const control = z.object({
  action: z.enum(['enable', 'disable', 'run', 'retry', 'pause', 'cancel', 'release', 'once']),
  ids: z.array(z.string().min(1).max(180)).max(100000).optional(),
  mode: consent.optional(),
  base: z.number().int().optional(),
})
const eligible = (d: Evidence) => !d.localOnly && !reasonInactive(d, day()) && !!d.text.trim()
const active = (state: JobState) => state === '排队' || state === '理解中'
const sameMessage = '原文已变动，未采用旧结果'
const byDate = ' ORDER BY updated,rowid'
// Consent is per space, outside the item log and backups. No credential is stored here.
export class IntelligenceQueue {
  private store: Store
  private provider: Provider | Connections
  private resolve(sid: string) {
    return 'forSpace' in this.provider ? this.provider.forSpace(sid) : this.provider
  }
  private check(sid: string, mode: string) {
    consent.parse(mode)
    if ('assertMode' in this.provider) this.provider.assertMode(sid, mode)
    else if (isConnection(mode)) throw new LocalError('模型连接不可用。')
    return mode
  }
  choose(sid: string, id: unknown, previous: unknown) {
    const hub = this.provider
    if (!('use' in hub)) throw new LocalError('模型切换不可用。')
    this.store.transaction(() => {
      const old = hub.selected(sid)
      if (previous !== old) throw new LocalError('当前空间的模型已经切换，请关闭后重新打开。', 409)
      if (id === old) return
      hub.use(sid, id)
      // Partial results and job tokens are never reused by another provider.
      this.enable(sid, '')
      this.db.prepare("DELETE FROM ai_jobs WHERE space=? AND state!='完成'").run(sid)
    })
    this.stopIfObsolete()
  }
  private delay: number
  private timer?: ReturnType<typeof setTimeout>
  private current?: { space: string; jobs: Job[]; signal: AbortController }
  private working = false
  private closed = false
  private get db() {
    return this.store.db
  }
  constructor(store: Store, provider: Provider | Connections, delay = 850, resume = true) {
    this.store = store
    this.provider = provider
    this.delay = delay
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS ai_settings(space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,mode TEXT, requests INTEGER DEFAULT 0,tokens INTEGER DEFAULT 0);' +
        'CREATE TABLE IF NOT EXISTS ai_jobs(space TEXT REFERENCES spaces(id) ON DELETE CASCADE,doc TEXT,digest TEXT,token TEXT,mode TEXT,state TEXT,total INTEGER,completed INTEGER,updated INTEGER,started INTEGER,message TEXT,payload TEXT,PRIMARY KEY(space,doc));' +
        'CREATE TABLE IF NOT EXISTS ai_separate(space TEXT,doc TEXT,mode TEXT,PRIMARY KEY(space,doc),FOREIGN KEY(space,doc) REFERENCES ai_jobs(space,doc) ON DELETE CASCADE);' +
        'CREATE TABLE IF NOT EXISTS ai_brief(space TEXT,doc TEXT,mode TEXT,part INTEGER,PRIMARY KEY(space,doc),FOREIGN KEY(space,doc) REFERENCES ai_jobs(space,doc) ON DELETE CASCADE);' +
        'CREATE INDEX IF NOT EXISTS ai_jobs_state ON ai_jobs(state,updated);' +
        'CREATE TABLE IF NOT EXISTS ai_revs(space TEXT REFERENCES spaces(id) ON DELETE CASCADE,rev INTEGER,PRIMARY KEY(space,rev));',
    )
    if (!resume) return
    // Interrupted calls can already have consumed quota. Never automatically resend those on boot.
    this.db
      .prepare(
        "UPDATE ai_jobs SET state='已暂停',message='上次运行中断，请确认后继续。',updated=? WHERE state='理解中'",
      )
      .run(Date.now())
    this.db
      .prepare(
        "UPDATE ai_jobs SET state='已暂停',message='请确认后继续。' WHERE state='排队' AND NOT EXISTS(SELECT 1 FROM ai_settings a WHERE a.space=ai_jobs.space AND a.mode=ai_jobs.mode)",
      )
      .run()
    this.schedule()
  }
  private settings(sid: string) {
    const r = this.db.prepare('SELECT mode,requests,tokens FROM ai_settings WHERE space=?').get(sid)
    return {
      mode: String(r?.mode ?? ''),
      requests: Number(r?.requests || 0),
      tokens: Number(r?.tokens || 0),
    }
  }
  enable(sid: string, mode: string) {
    if (mode) this.check(sid, mode)
    this.store.get(sid)
    this.db
      .prepare(
        'INSERT INTO ai_settings(space,mode) VALUES(?,?) ON CONFLICT(space) DO UPDATE SET mode=excluded.mode',
      )
      .run(sid, mode)
  }
  async status(sid: string, fresh = false): Promise<QueueState> {
    const hub = 'selected' in this.provider ? this.provider : undefined
    const old = hub?.selected(sid)
    const provider = await this.resolve(sid).status(fresh)
    if (!this.closed && hub && hub.selected(sid) !== old) return this.status(sid)
    if (this.closed) throw new LocalError('服务正在退出')
    const rev = this.store.get(sid).rev
    const jobs = this.db
      .prepare(
        'SELECT doc,state,completed,total,message,updated,started FROM ai_jobs WHERE space=? ORDER BY updated DESC,rowid DESC',
      )
      .all(sid) as JobInfo[]
    const config = this.settings(sid),
      pending = jobs.filter(j => active(j.state))
    return {
      space: sid,
      rev,
      provider,
      ...config,
      enabled: !!config.mode,
      jobs,
      active: pending.length > 0,
      latest: jobs[0]?.updated ?? 0,
      remaining: pending.reduce((n, j) => n + j.total - j.completed, 0),
    }
  }
  private enqueue(sid: string, docs: Evidence[], mode: string, confirmed = false) {
    if (!docs.length) return
    this.check(sid, mode)
    const count = Number(
      this.db
        .prepare("SELECT count(*) AS n FROM ai_jobs WHERE space=? AND state IN ('排队','理解中')")
        .get(sid)?.n || 0,
    )
    const hold =
      !confirmed &&
      (docs.length + count > batchCount || docs.reduce((sum, d) => sum + d.text.length, 0) > batchChars)
    const insert = this.db.prepare('INSERT OR REPLACE INTO ai_jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    for (const d of docs) {
      insert.run(
        sid,
        d.id,
        digest(d),
        randomUUID(),
        mode,
        hold ? '待授权' : '排队',
        splitText(d.text).length,
        0,
        Date.now(),
        0,
        hold ? '批量或长文，等待确认用量。' : '等待模型理解。',
        '[]',
      )
    }
  }
  // A background revision must not block saving a fresh note or overwrite another editor's changes.
  private safeBase(sid: string, base: number, change: Change) {
    const now = this.store.get(sid).rev
    if (base === now || !Number.isInteger(base) || base < 1 || base > now) return base
    const differ = this.db
      .prepare(
        'SELECT c.delta FROM changes c JOIN ai_revs r ON c.space=r.space AND c.rev=r.rev WHERE c.space=? AND c.rev>?',
      )
      .all(sid, base)
    if (differ.length !== now - base) return base
    const touched = new Set([...(change.drop || []), ...(change.put || []).map(t => t.id)])
    for (const r of differ) {
      const d = JSON.parse(String(r.delta)) as Change
      if (d.put?.some(t => touched.has(t.id)) || d.drop?.some(id => touched.has(id)))
        throw new LocalError(
          'AI 刚更新了这份资料。你的内容还在编辑器里，请先复制更改，再关闭并重新打开。',
          409,
        )
    }
    return now
  }
  save(sid: string, base: number, change: Change) {
    this.store.transaction(() => {
      const rev = this.safeBase(sid, base, change)
      const previous = new Map(this.store.items(sid).map(e => [e.id, e]))
      const selected: Evidence[] = []
      const remove = this.db.prepare('DELETE FROM ai_jobs WHERE space=? AND doc=?')
      for (const id of change.drop ?? []) remove.run(sid, id)
      const put = change.put?.map(entry => {
        if (entry.type !== 'evidence') return entry
        let d = itemSchema.parse(entry) as Evidence
        const last = previous.get(d.id)
        const changed = last?.type !== 'evidence' || digest(last) !== digest(d)
        if (changed || !eligible(d)) remove.run(sid, d.id)
        if (d.ai && d.ai.digest !== digest(d)) d = dropAuto(d, true)
        if (changed && eligible(d)) selected.push(d)
        return d
      })
      this.store.commit(sid, rev, { title: change.title, put, drop: change.drop })
      if (change.understand === 'on') this.enable(sid, consent.parse(change.aiMode))
      const mode =
        change.understand === 'local'
          ? ''
          : change.understand === 'once'
            ? consent.parse(change.aiMode)
            : this.settings(sid).mode
      if (
        !change.understand &&
        selected.length &&
        mode &&
        (isConnection(mode) || change.expectedAuto !== undefined) &&
        mode !== change.expectedAuto
      )
        throw new LocalError(
          '自动理解的连接已变更，本次没有发送。请重新检查当前模型或选择仅保存本机。',
          409,
        )
      if (mode) this.enqueue(sid, selected, mode)
    })
    this.stopIfObsolete()
    this.schedule()
  }
  act(sid: string, input: unknown) {
    const { action, ids, mode, base } = control.parse(input)
    this.store.transaction(() => {
      const space = this.store.get(sid)
      const settings = this.settings(sid)
      if (action === 'enable') {
        this.enable(sid, consent.parse(mode))
        return
      }
      if (action === 'disable') this.enable(sid, '')
      const selected = new Set(ids)
      if (action === 'run' || action === 'once') {
        if (base !== space.rev) throw new LocalError('资料已有更新，请检查后再选择。', 409)
        const docs = asState(this.store.items(sid)).docs.filter(d => selected.has(d.id) && eligible(d))
        if (!docs.length) throw new LocalError('请先选择允许模型读取且有正文的有效资料。')
        if (docs.length !== selected.size)
          throw new LocalError('部分原件已变更、设为无效或没有正文，请重新选择。', 409)
        const busy = new Set(
          this.db
            .prepare("SELECT doc FROM ai_jobs WHERE space=? AND state IN ('排队','理解中')")
            .all(sid)
            .map(j => j.doc),
        )
        this.enqueue(
          sid,
          docs.filter(d => !busy.has(d.id)),
          consent.parse(mode || settings.mode),
          true,
        )
        return
      }
      const jobs = this.db
        .prepare("SELECT doc,state,mode FROM ai_jobs WHERE space=? AND state!='完成'")
        .all(sid) as Pick<Job, 'doc' | 'state' | 'mode'>[]
      for (const j of jobs) {
        if (action !== 'disable' && ids && !selected.has(j.doc)) continue
        if (action === 'cancel' || action === 'disable') {
          if (j.state !== '已取消')
            this.db
              .prepare(
                "UPDATE ai_jobs SET state='已取消',message='已取消，原文保留。',payload='[]',token=?,updated=?,completed=0 WHERE space=? AND doc=?",
              )
              .run(randomUUID(), Date.now(), sid, j.doc)
        } else if (action === 'pause') {
          if (active(j.state))
            this.db
              .prepare(
                "UPDATE ai_jobs SET state='已暂停',message='已暂停，可继续。',token=?,updated=? WHERE space=? AND doc=?",
              )
              .run(randomUUID(), Date.now(), sid, j.doc)
        } else if (
          (action === 'retry' && ['已暂停', '失败', '已取消'].includes(j.state)) ||
          (action === 'release' && j.state === '待授权')
        ) {
          if (base !== space.rev) throw new LocalError('资料已有更新，请检查后再继续。', 409)
          const retryMode = this.check(sid, consent.parse(mode || settings.mode))
          if (j.mode !== retryMode)
            this.db
              .prepare("UPDATE ai_jobs SET payload='[]',completed=0 WHERE space=? AND doc=?")
              .run(sid, j.doc)
          this.db
            .prepare(
              "UPDATE ai_jobs SET state='排队',message='等待理解。',mode=?,token=?,updated=?,started=0 WHERE space=? AND doc=?",
            )
            .run(retryMode, randomUUID(), Date.now(), sid, j.doc)
        }
      }
    })
    this.stopIfObsolete()
    this.schedule()
  }
  restored(sid: string) {
    this.db.prepare('DELETE FROM ai_jobs WHERE space=?').run(sid)
    this.enable(sid, '')
    this.stopIfObsolete()
  }
  removed() {
    this.stopIfObsolete()
  }
  close() {
    this.closed = true
    clearTimeout(this.timer)
    this.current?.signal.abort()
  }
  private live(j: Job) {
    return (
      !this.closed &&
      !!this.db
        .prepare("SELECT 1 FROM ai_jobs WHERE space=? AND doc=? AND token=? AND state='理解中'")
        .get(j.space, j.doc, j.token)
    )
  }
  private stopIfObsolete() {
    if (this.current && !this.current.jobs.some(j => this.live(j))) this.current.signal.abort()
  }
  private schedule() {
    if (this.timer || this.closed || this.working) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.work()
    }, this.delay)
    this.timer.unref()
  }
  private finish(j: Job, state: JobState, message: string) {
    if (!this.live(j)) return
    this.db
      .prepare(
        "UPDATE ai_jobs SET state=?,message=?,completed=CASE WHEN ?='完成' THEN total ELSE completed END,updated=?,payload=CASE WHEN ? IN ('完成','已取消') THEN '[]' ELSE payload END WHERE space=? AND doc=? AND token=?",
      )
      .run(state, message, state, Date.now(), state, j.space, j.doc, j.token)
  }
  async work() {
    if (this.working || this.closed) return
    clearTimeout(this.timer)
    this.timer = undefined
    this.working = true
    const jobs: Job[] = [],
      pieces: Piece[] = []
    let sid = ''
    try {
      const first = this.db
        .prepare("SELECT space,mode FROM ai_jobs WHERE state='排队'" + byDate + ' LIMIT 1')
        .get()
      if (!first) return
      sid = String(first.space)
      const mode = String(first.mode)
      const list = this.db
        .prepare(
          'SELECT j.*,EXISTS(SELECT 1 FROM ai_separate x WHERE x.space=j.space AND x.doc=j.doc AND x.mode=j.mode) AS separate,' +
            "EXISTS(SELECT 1 FROM ai_brief b WHERE b.space=j.space AND b.doc=j.doc AND b.mode=j.mode AND b.part=j.completed) AS brief FROM ai_jobs AS j WHERE state='排队' AND space=? AND mode=?" +
            byDate +
            ' LIMIT ' +
            MAX_DOCS,
        )
        .all(sid, mode) as Job[]
      const s = asState(this.store.items(sid))
      const docs = new Map(s.docs.map(d => [d.id, d]))
      let length = 0
      for (const j of list) {
        const doc = docs.get(j.doc)
        const text =
          doc && eligible(doc) && digest(doc) === j.digest ? splitText(doc.text)[j.completed] : undefined
        if (!text || !doc) {
          this.db.prepare('DELETE FROM ai_jobs WHERE space=? AND doc=?').run(sid, j.doc)
          continue
        }
        if (jobs.length && (j.separate || jobs[0].separate || j.brief || jobs[0].brief)) break
        if (length + text.length > MAX_TEXT) break
        jobs.push(j)
        pieces.push({ doc, part: j.completed, text })
        length += text.length
        this.db
          .prepare(
            "UPDATE ai_jobs SET state='理解中',message='正在理解原文并核对证据。',updated=?,started=? WHERE space=? AND doc=?",
          )
          .run(Date.now(), Date.now(), sid, j.doc)
      }
      if (!pieces.length) return
      const signal = new AbortController()
      this.current = { space: sid, jobs, signal }
      const provider = this.resolve(sid)
      const p = await provider.status(true)
      if (this.closed || signal.signal.aborted) return
      // If consent or text changes during the login check, regroup before sending anything.
      if (jobs.some(j => !this.live(j))) {
        for (const j of jobs) this.finish(j, '排队', '正在更新批次。')
        return
      }
      if (!p.ready || p.mode !== mode) {
        const msg = !p.ready ? p.message : '模型或登录方式已切换，请核对计费方式后重新授权。'
        this.db
          .prepare(
            "UPDATE ai_jobs SET state='已暂停',message=?,updated=? WHERE space=? AND mode=? AND state IN ('排队','理解中')",
          )
          .run(msg, Date.now(), sid, mode)
        if (this.settings(sid).mode === mode && p.ready) this.enable(sid, '')
        return
      }
      const brief = !!jobs[0].brief
      const req = buildRequest(s, pieces, brief)
      this.db
        .prepare(
          "INSERT INTO ai_settings(space,mode,requests) VALUES(?,'',1) ON CONFLICT(space) DO UPDATE SET requests=requests+1",
        )
        .run(sid)
      const response = await provider.infer({ ...req, signal: signal.signal, expectedMode: mode })
      if (this.closed || signal.signal.aborted) return
      this.db
        .prepare('UPDATE ai_settings SET tokens=tokens+? WHERE space=?')
        .run(response.usage.input + response.usage.output, sid)
      const readings = validateReadings(response.body, pieces, brief)
      if (!jobs.some(j => this.live(j))) return
      this.store.transaction(() => {
        let state = asState(this.store.items(sid))
        const put: Item[] = []
        let count = 0,
          read = 0
        for (const [i, j] of jobs.entries()) {
          if (!this.live(j)) continue
          const doc = state.docs.find(t => t.id === j.doc)
          if (!doc || !eligible(doc) || digest(doc) !== j.digest) {
            this.finish(j, '已取消', sameMessage)
            continue
          }
          const prior = JSON.parse(j.payload) as Reading[]
          const item = readings[i].reading
          prior.push(brief ? { ...item, summary: '精简重读，可能未覆盖全部线索。' + item.summary } : item)
          if (prior.length < j.total) {
            this.db
              .prepare(
                "UPDATE ai_jobs SET state='排队',message='已完成部分长文。',completed=?,updated=?,payload=? WHERE space=? AND doc=?",
              )
              .run(prior.length, Date.now(), JSON.stringify(prior), sid, j.doc)
            continue
          }
          const texts = splitText(doc.text)
          const result = mergeReadings(
            state,
            doc,
            prior.map((reading, k) => ({ reading, text: texts[k] })),
            response.model,
          )
          state = result.state
          put.push(...result.put)
          const n = result.doc.claims.filter(c => c.ai).length
          count++
          read += n
          this.finish(
            j,
            '完成',
            (brief ? '精简重读 · ' : '') +
              n +
              ' 条读数 · ' +
              result.doc.edges.filter(e => e.ai).length +
              ' 条关系 · ' +
              result.doc.ai!.ideas.length +
              ' 个指标提议',
          )
        }
        if (put.length) {
          const updated = this.store.commit(sid, this.store.get(sid).rev, {
            title: 'AI 理解 ' + count + ' 份资料 · ' + read + ' 条读数待复核',
            put,
          })
          this.db.prepare('INSERT INTO ai_revs VALUES(?,?)').run(sid, updated.rev)
        }
      })
    } catch (e) {
      if (!this.closed && jobs.some(j => this.live(j))) {
        // Never put model output, OS paths, raw stderr or source text into the status response.
        const message =
          e instanceof Error &&
          /^(模型|本机 Codex|未能取得|当前 Codex|Codex 登录|无法将模型|原文已|原文状态)/.test(e.message)
            ? e.message.slice(0, 180)
            : '本批未能安全写入，原文还在。请重试或拆分资料。'
        const separate = e instanceof ReadingBatchError && jobs.length > 1
        const brief = e instanceof ReadingBatchError && jobs.length === 1
        const hint = separate
          ? ' 本批未写入。确认继续后按单篇重试，会增加请求次数。'
          : brief
            ? jobs[0].brief
              ? ' 精简重读也未通过，请拆分原文或调整模型。'
              : ' 确认继续后精简重读本段，原文不变，可能遗漏次要线索。'
            : ''
        if (e instanceof ReadingBatchError && e.usedTokens)
          this.db.prepare('UPDATE ai_settings SET tokens=tokens+? WHERE space=?').run(e.usedTokens, sid)
        for (const j of jobs) {
          if (!this.live(j)) continue
          if (separate)
            this.db
              .prepare('INSERT OR REPLACE INTO ai_separate(space,doc,mode) VALUES(?,?,?)')
              .run(sid, j.doc, j.mode)
          if (brief)
            this.db
              .prepare('INSERT OR REPLACE INTO ai_brief(space,doc,mode,part) VALUES(?,?,?,?)')
              .run(sid, j.doc, j.mode, j.completed)
          this.finish(j, '失败', message + hint)
        }
        this.db
          .prepare(
            "UPDATE ai_jobs SET state='已暂停',updated=?,message='上一批失败，已暂停后续请求，避免继续消耗用量。' WHERE state='排队' AND space=?",
          )
          .run(Date.now(), sid)
      }
    } finally {
      this.working = false
      this.current = undefined
      if (!this.closed && this.db.prepare("SELECT 1 FROM ai_jobs WHERE state='排队' LIMIT 1").get())
        this.schedule()
    }
  }
}
