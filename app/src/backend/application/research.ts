import { day } from '../../core/model.ts'
import { preparePlan } from './research-plan.ts'
import type { ResearchPlan } from './research-plan.ts'
import { ResearchLedger } from '../persistence/research-ledger.ts'
import { setImmediate as pause } from 'node:timers/promises'
import type { Synthesis } from '../../engines/cognition/synthesis.ts'
import { LocalError } from '../persistence/storage.ts'
import type { Connections } from '../ai/connections.ts'
import { basis, roster, usable } from '../../engines/cognition/discovery/reading.ts'
import { coverageIndex } from '../../engines/cognition/discovery/coverage.ts'
import type { CoverageIndex } from '../../engines/cognition/discovery/coverage.ts'
import { masked } from '../ai/reading.ts'
import type { Snapshot } from './project.ts'
import type { Projects } from './project.ts'

type Phase = {
  message: string
  status: '空闲' | '选取证据' | '研判中' | '已完成' | '已取消' | '未完成' | '已过时'
  rev: number
  stamp: string
  mode: string
  coverage?: ReturnType<ResearchPlan['state']>['coverage']
  calls?: number
  amount: number
  usage: number
  at: number
}
type Research = Phase & { result?: Synthesis }
type Active = { signal: AbortController; task: Promise<void> }
type Access = Pick<Connections, 'forSpace' | 'assertMode' | 'selected'>
const initial = (): Research => ({
  message: '只在服务端本地分析。跨资料模型研判需单独开启。',
  status: '空闲',
  rev: 0,
  stamp: '',
  mode: '',
  amount: 0,
  usage: 0,
  at: 0,
})
export class ResearchService {
  private projects: Projects
  private ledger: ResearchLedger
  private evidence = new WeakMap<Snapshot, { mode: string; coverage: CoverageIndex }>()
  private provider: Access
  private running = new Map<string, Active>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private closed = false
  private get db() {
    return this.projects.store.db
  }
  constructor(projects: Projects, hub: Access) {
    this.projects = projects
    this.provider = hub
    this.ledger = new ResearchLedger(this.db)
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS research(space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,auto TEXT NOT NULL DEFAULT '',body TEXT NOT NULL DEFAULT '{}');",
    )
    for (const r of this.db.prepare('SELECT space,body FROM research').all()) {
      const state = JSON.parse(String(r.body))
      if (['选取证据', '研判中'].includes(state.status))
        this.put(String(r.space), { ...state, status: '未完成', message: '运行曾中断，请手动重试。' })
    }
  }
  private put(sid: string, v: Research) {
    if (this.closed) return
    if (!this.db.prepare('SELECT 1 FROM spaces WHERE id=?').get(sid)) return
    this.db
      .prepare(
        'INSERT INTO research(space,body) VALUES(?,?) ON CONFLICT(space) DO UPDATE SET body=excluded.body',
      )
      .run(sid, JSON.stringify(v))
  }
  read(sid: string) {
    const row = this.db.prepare('SELECT auto,body FROM research WHERE space=?').get(sid)
    const value: Research = { ...initial(), ...JSON.parse(String(row?.body || '{}')) }
    const auto = String(row?.auto || '')
    const old =
      value.rev && (this.projects.store.get(sid).rev !== value.rev || value.stamp !== this.projects.today())
    if (old) {
      value.status = '已过时'
      value.message = '资料或日期有变化，旧研判已退出当前结果。'
      delete value.result
      delete value.coverage
    }
    return { ...value, auto }
  }
  coverage(sid: string) {
    const atlas = this.projects.discovery?.peek(sid)
    if (!atlas) return
    const p = this.projects.get(sid)
    if (atlas !== this.projects.discovery?.peek(sid)) return
    const state = this.read(sid)
    const cached = this.evidence.get(p)
    if (cached && cached.mode === state.mode) return cached.coverage
    const list = roster(atlas.corpus, masked)
    const records = state.mode ? usable(this.ledger.read(sid, basis(p.s, state.mode)), list) : []
    const coverage = coverageIndex(list, records)
    this.evidence.set(p, { mode: state.mode, coverage })
    return coverage
  }
  stop(sid: string, clear = false) {
    clearTimeout(this.timers.get(sid))
    this.timers.delete(sid)
    const run = this.running.get(sid)
    run?.signal.abort()
    if (clear) {
      this.db.prepare('DELETE FROM research WHERE space=?').run(sid)
      this.ledger.clear(sid)
      this.evidence = new WeakMap()
    } else if (run && this.db.prepare('SELECT 1 FROM spaces WHERE id=?').get(sid)) {
      const prior = this.read(sid)
      this.put(sid, {
        ...prior,
        status: '已取消',
        message: '已停止。先前完成的批次会保留，未完成批次不会计入覆盖。',
      })
    }
  }
  automation(sid: string, mode: string) {
    if (!mode) {
      this.stop(sid)
      this.db.prepare("UPDATE research SET auto='' WHERE space=?").run(sid)
      return
    }
    this.provider.assertMode(sid, mode)
    this.db
      .prepare(
        'INSERT INTO research(space,auto) VALUES(?,?) ON CONFLICT(space) DO UPDATE SET auto=excluded.auto',
      )
      .run(sid, mode)
  }
  // Trigger once per settled intake revision. Never automatically retry a failed
  // provider call, send after a mode change, or consume quota merely on opening a space.
  schedule(sid: string) {
    const mode = this.read(sid).auto
    if (!mode || this.closed) return
    if (this.timers.has(sid)) clearTimeout(this.timers.get(sid))
    const next = () => {
      this.timers.delete(sid)
      if (this.closed || !this.db.prepare('SELECT 1 FROM spaces WHERE id=?').get(sid)) return
      const r = this.read(sid)
      if (r.auto !== mode) return
      if (
        this.running.has(sid) ||
        this.db.prepare("SELECT 1 FROM ai_jobs WHERE space=? AND state IN ('排队','理解中')").get(sid)
      ) {
        this.timers.set(sid, setTimeout(next, 5500))
        return
      }
      // A bulk hold or an intentional pause must not result in an automatic
      // cross-document request. Release/resume schedules another check.
      if (
        this.db
          .prepare("SELECT 1 FROM ai_jobs WHERE space=? AND state IN ('待授权','已暂停','失败')")
          .get(sid)
      )
        return
      const rev = this.projects.store.get(sid).rev
      if (r.rev === rev || this.projects.get(sid).chains < 2) return
      try {
        void this.start(sid, rev, mode, 1, '', true)
      } catch {
        this.automation(sid, '')
      }
    }
    this.timers.set(sid, setTimeout(next, 5500))
  }

  async preview(sid: string, rev: number, mode: string, limit: number, reviewRead = false, at = 0) {
    if (this.closed || this.running.has(sid)) throw new LocalError('正在研判中，请先停止或等本轮结束。')
    this.provider.assertMode(sid, mode)
    const p = this.projects.get(sid)
    const current = () =>
      !this.closed && !this.running.has(sid) && this.projects.store.get(sid).rev === rev && p.date === day()
    if (p.rev !== rev) throw new LocalError('资料已变化，请重新预览。', 409)
    const plan = await preparePlan(sid, mode, p, this.projects, this.ledger, current, reviewRead)
    this.provider.assertMode(sid, mode)
    if (!current()) throw new LocalError('资料已变化，请重新预览。', 409)
    return plan.preview(limit, at)
  }
  start(
    sid: string,
    rev: number,
    mode: string,
    limit = 1,
    ticket = '',
    intake = false,
    reviewRead = false,
  ) {
    if (this.closed || this.running.has(sid)) throw new LocalError('已有一轮研判正在进行。')
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || ((limit > 1 || reviewRead) && !ticket))
      throw new LocalError('请先预览批次和用量。')
    this.provider.assertMode(sid, mode)
    const p = this.projects.get(sid)
    if (p.rev !== rev) throw new LocalError('资料已经变化，请刷新后重试。', 409)
    if (p.chains < 2) throw new LocalError('至少需要两条有效且不同源的文字资料。')
    const signal = new AbortController()
    const phase: Research = {
      ...initial(),
      rev,
      mode,
      at: Date.now(),
      stamp: p.date,
      calls: 0,
      status: '选取证据',
      message: '正在核对全库关联、已读进度和可用来源。',
    }
    const previous = this.read(sid)
    if (previous.rev === rev && previous.stamp === p.date && previous.mode === mode) {
      phase.result = previous.result
      phase.coverage = previous.coverage
      phase.usage = previous.usage
    }
    this.put(sid, phase)
    const current = () =>
      !this.closed && !signal.signal.aborted && this.projects.store.get(sid).rev === rev && p.date === day()
    const execute = async () => {
      let reason = ''
      try {
        const plan = await preparePlan(sid, mode, p, this.projects, this.ledger, current, reviewRead)
        if (!current()) return
        Object.assign(phase, plan.state())
        if (ticket && ticket !== plan.preview(limit).ticket) {
          reason = '批次或连接已变化，需要重新预览。'
          throw Error(reason)
        }
        if ((phase.coverage?.chains ?? 0) < 2) {
          reason = '可送读的独立来源不足两条。请核对仅本地、时效和转载情况。'
          throw Error(reason)
        }
        // Intake authorization covers one primary page only. Crossing the
        // boundary always needs a distinct manual action.
        const wanted = intake
          ? plan.pending[0]?.phase === '通读'
            ? 1
            : 0
          : Math.min(limit, plan.pending.length)
        let model = ''
        for (let i = 0; i < wanted; i++) {
          if (!current()) return
          this.provider.assertMode(sid, mode)
          const page = plan.pending[0]
          const request = plan.request(page)
          phase.amount += request.slots.size
          this.put(sid, {
            ...phase,
            status: '研判中',
            message:
              page.phase +
              ' ' +
              (i + 1) +
              ' / ' +
              wanted +
              ' 批 · 本批 ' +
              request.slots.size +
              ' 段，停止后可续读。',
          })
          const answer = await this.provider.forSpace(sid).infer({
            purpose: 'synthesis',
            input: request.input,
            schema: request.schema,
            expectedMode: mode,
            signal: signal.signal,
          })
          if (!current()) return
          this.provider.assertMode(sid, mode)
          plan.commit(page, request, answer.body, answer.usage.input + answer.usage.output)
          this.evidence.delete(p)
          model = answer.model
          phase.calls = i + 1
          Object.assign(phase, plan.state())
          await pause()
        }
        if (!current()) return
        if (!plan.pending.length && wanted) {
          this.put(sid, { ...phase, status: '选取证据', message: '正在将不同批次的概念与原文重新配对。' })
          await plan.planCross()
          if (!current()) return
          Object.assign(phase, plan.state())
        }
        const c = phase.coverage!
        const message =
          (wanted ? model + ' 本次完成 ' + wanted + ' 批。' : '本轮没有新增调用。') +
          '累计送读 ' +
          c.delivered +
          ' / ' +
          c.segments +
          ' 段，' +
          (phase.result?.links.length ?? 0) +
          ' 条待核线索通过检查，模型解释不直接计分。' +
          (c.pending ? c.phase + '还剩 ' + c.pending + ' 批，需手动授权。' : '当前计划已完成。') +
          (phase.result?.rejected ? '另有 ' + phase.result.rejected + ' 条可在「退回核对」查看原因。' : '')
        this.put(sid, { ...phase, status: '已完成', message })
      } catch {
        if (!signal.signal.aborted && !this.closed)
          this.put(sid, {
            ...phase,
            status: '未完成',
            message: reason || '本批未完成。请检查连接与模型输出格式，已经完成的批次会保留。',
          })
      }
    }
    const task = execute().finally(() => this.running.delete(sid))
    this.running.set(sid, { task, signal })
    return task
  }
  async close() {
    for (const h of this.timers.values()) clearTimeout(h)
    for (const sid of this.running.keys()) this.stop(sid)
    this.closed = true
    await Promise.allSettled([...this.running.values()].map(r => r.task))
  }
}
