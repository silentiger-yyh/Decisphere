import { hypothesisView } from '../views/hypotheses.ts'
import { pendingIdeas } from '../views/investigations.ts'
import { blindSpots } from '../../engines/decision/blind-spots.ts'
import { checkCard } from '../views/verification.ts'
import { compareJudgments, reconsider } from '../../engines/decision/memory.ts'
import { z } from 'zod'
import { makeMetric, commute, levels, unique } from '../../core/model.ts'
import { discoveryExample } from '../../core/discovery-example.ts'
import { LocalError, Store } from '../persistence/storage.ts'
import { Connections } from '../ai/connections.ts'
import { IntelligenceQueue } from '../ai/ai-queue.ts'
import { editions, savedSearches } from '../persistence/editions.ts'
import { MemoryEngine } from '../../engines/memory/index.ts'
import type { Encoder } from '../../engines/memory/contract.ts'
import { SqliteMemory } from '../adapters/sqlite-memory.ts'
import { CpuMatrix } from '../adapters/matrix.ts'
import { SqliteNeighbors } from '../adapters/sqlite-neighbors.ts'
import { DiscoveryIndex } from './discovery.ts'
import { Projects } from './project.ts'
import { ResearchService } from './research.ts'
import { Models } from './providers.ts'
import { Collector, corpus, key, small, toBase64Data } from './intake.ts'
import { Monitor } from './monitor.ts'
import { edit, number, suggestedRoutes } from './edit.ts'
import { resultFor, overview, detail, household, experimentView, references } from '../views/decision.ts'
import { library, libraryMetadata, sourceView, entityView } from '../views/library.ts'
import { pendingReview, review } from './review.ts'
import { trace } from '../views/trace.ts'
import { graph } from '../views/graph.ts'
import { overviewMap } from '../views/overview-map.ts'
import { discoveryView } from '../views/discovery.ts'
import { combined, insights } from '../views/insights.ts'
import { allChecks, checkTrial } from '../views/verification.ts'

const command = z.object({
  op: z.string().min(1).max(64),
  space: small.default(''),
  rev: z.number().int().nonnegative().default(0),
  args: z.record(z.string(), z.unknown()).default({}),
})
const offset = z.number().int().nonnegative().max(1000000).default(0)
const edits = new Set([
  'rebuild',
  'observation',
  'measure',
  'editDoc',
  'metric',
  'validity',
  'household',
  'entity',
  'remember',
  'keepPaused',
  'saveScenario',
  'dropScenario',
  'ignore',
  'watch',
])
const models = new Set([
  'readingPreview',
  'readBatch',
  'queue',
  'research',
  'addModel',
  'removeModel',
  'selectModel',
  'testModel',
])
const create = z.object({
  city: small.min(1),
  title: small.min(1),
  budget: number.pipe(z.number().positive()).or(z.literal('')).default(''),
  beds: number.pipe(z.number().int().positive().max(20)).or(z.literal('')).default(''),
})
const readOnly = new Set([
  'open',
  'pulse',
  'overview',
  'verificationList',
  'verificationTrial',
  'blindSpots',
  'detail',
  'references',
  'trace',
  'insights',
  'hypotheses',
  'discovery',
  'pendingReview',
  'library',
  'source',
  'entityView',
  'preferences',
  'experiment',
  'models',
  'graph',
  'history',
  'editions',
  'metadata',
  'metricDefaults',
  'searches',
  'attachment',
  'backup',
  'viewVersion',
])
type Config = {
  store: Store
  encoder: Encoder
  corpus: string
  hosted: boolean
  watch?: boolean
  reviewDate?: string
}
const safeMode = (v: unknown) => (typeof v === 'string' ? v : '')

export class DecisionService {
  readonly projects: Projects
  readonly research: ResearchService
  private queue: IntelligenceQueue
  private models: Models
  private hub: Connections
  private monitor: Monitor
  private intake: Collector
  private cfg: Config
  constructor(cfg: Config) {
    if (cfg.reviewDate !== undefined && (cfg.hosted || !z.iso.date().safeParse(cfg.reviewDate).success))
      throw new LocalError('复核副本只允许使用有效日期和本地独立服务。')
    this.cfg = cfg
    const store = cfg.store
    this.projects = new Projects(
      store,
      new MemoryEngine(new SqliteMemory(store.db), cfg.encoder),
      new DiscoveryIndex(new CpuMatrix(), new SqliteNeighbors(store.db)),
      cfg.reviewDate,
    )
    this.hub = new Connections(store)
    this.queue = new IntelligenceQueue(store, this.hub, undefined, !cfg.reviewDate)
    this.research = new ResearchService(this.projects, this.hub)
    this.models = new Models(this.projects, this.hub, this.queue, this.research, cfg.hosted)
    this.intake = new Collector(this.projects, this.queue, this.research)
    this.monitor = new Monitor(store)
    if (!cfg.reviewDate && cfg.watch !== false) this.monitor.start()
  }
  async close() {
    this.queue.close()
    this.hub.close()
    await this.monitor.close()
    await this.research.close()
    await this.projects.discovery?.close()
    await this.projects.memory.close()
    const model = this.cfg.encoder
    if ('close' in model && typeof model.close === 'function') await model.close()
    this.cfg.store.db.close()
  }
  private pulse(sid: string) {
    const db = this.cfg.store.db
    const ai = db
      .prepare("SELECT COUNT(*) n FROM ai_jobs WHERE space=? AND state IN ('排队','理解中')")
      .get(sid)
    const current = db.prepare('SELECT mode FROM ai_settings WHERE space=?').get(sid)
    const { status, message, auto } = this.research.read(sid)
    const selected = this.hub.selected(sid)
    const name =
      selected === 'codex'
        ? 'Codex · ChatGPT'
        : String(
            db
              .prepare("SELECT json_extract(spec,'$.name') label FROM model_profiles WHERE id=?")
              .get(selected)?.label || '自定义模型',
          )
    const discovery = this.projects.discovery?.status(sid)
    const memory = this.projects.memory.status(sid),
      waiting = Number(ai?.n || 0)
    const text = waiting
      ? '模型阅读中 · ' + waiting + ' 份'
      : memory.running
        ? '语义索引 · 余 ' + memory.pending + ' 段'
        : memory.error
          ? '关键词检索可用'
          : status === '研判中' || status === '选取证据'
            ? status
            : discovery && !discovery.ready
              ? discovery.stage
              : '已同步'
    return {
      text,
      date: this.projects.today(),
      auto: safeMode(current?.mode),
      provider: name,
      research: status,
      researchAuto: !!auto,
      researchMessage: message,
      discovery: discovery && {
        ...discovery,
        percent: discovery.total ? Math.round((discovery.done * 100) / discovery.total) + '%' : '',
      },
      waiting,
      memory,
    }
  }
  async command(raw: unknown) {
    const { op, space, rev, args } = command.parse(raw)
    if (
      this.cfg.reviewDate &&
      op !== 'hello' &&
      (!readOnly.has(op) || ['attachment', 'backup'].includes(op))
    )
      throw new LocalError('复核副本只允许查阅和临时试算。', 403)
    const db = this.cfg.store
    const reply = (sid: string, data: unknown = {}) => ({
      ok: true,
      space: sid,
      rev: sid ? db.get(sid).rev : 0,
      data,
    })
    if (op === 'hello')
      return reply('', {
        product: 'Decisphere',
        protocol: 2,
        version: '2.2.0',
        supportsHypotheses: true,
        hosted: this.cfg.hosted,
        date: this.projects.today(),
      })
    if (op === 'create') {
      const { city, title, budget, beds } = create.parse(args)
      return reply(db.newSpace(city, title, true, budget || null, beds || null), {
        notice: '已建立独立决策空间。',
      })
    }
    if (op === 'discoveryExample') {
      if (args.reuse === true) {
        const existing = db.list().find(s => s.demo && s.name === '万条资料 · 江城安家')
        if (existing) return reply(existing.id, { notice: '已打开原有万条虚构案例。' })
      }
      const items = discoveryExample()
      const example = db.transaction(() => {
        const id = db.empty(true)
        db.commit(id, 0, { title: '一万份虚构资料', put: items })
        return id
      })
      return reply(example, { notice: '已创建独立的万条虚构资料案例，服务端将自动关联。' })
    }
    if (op === 'sample') return reply(db.sample(), { notice: '已打开虚构购房案例。' })
    if (op === 'corpus')
      return reply(corpus(db, this.cfg.corpus), { notice: '已载入 1,200 条虚构来稿。未设置家庭权重。' })
    if (op === 'import')
      return reply(db.importBackup(toBase64Data(z.string().max(600000000).parse(args.body))), {
        notice: '已恢复为一个新空间，原空间未被覆盖。',
      })
    const sid = space || (op === 'open' ? db.list()[0]?.id : '')
    if (!sid) throw new LocalError('请选择一个决策空间。')
    const current = db.get(sid)
    if (op === 'pulse') {
      this.projects.get(sid)
      return reply(sid, this.pulse(sid))
    }
    if (!readOnly.has(op) && rev !== current.rev)
      throw new LocalError('工作区已有变化。请保留输入，刷新后再提交。', 409)
    if (op === 'open') {
      this.projects.get(sid)
      return reply(sid, {
        current,
        spaces: db.list(),
        pulse: this.pulse(sid),
        hosted: this.cfg.hosted,
        cities: unique(['武汉市', ...db.list().map(v => v.city)]),
      })
    }
    if (op === 'collect') return reply(sid, await this.intake.collect(sid, rev, args))
    if (op === 'remove') {
      db.remove(sid, small.min(1).parse(args.name), rev)
      this.research.stop(sid)
      this.projects.forget(sid)
      this.queue.removed()
      return reply(db.list()[0].id, { notice: '该空间已移除。' })
    }
    if (op === 'restore') {
      const version = z.number().int().positive().parse(args.version)
      db.restore(sid, rev, version)
      this.queue.restored(sid)
      this.research.stop(sid, true)
      return reply(sid, { notice: '已从历史恢复为新版本，保留全部轨迹。' })
    }
    if (op === 'backup') return reply(sid, { body: Buffer.from(db.backup(sid)).toString('base64') })
    if (op === 'attachment')
      return reply(sid, {
        body: Buffer.from(
          db.file(
            sid,
            z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .parse(args.hash),
          ),
        ).toString('base64'),
      })
    if (op === 'models') return reply(sid, await this.models.view(sid))
    if (models.has(op)) return reply(sid, await this.models.edit(sid, rev, op, args))
    if (op === 'checkPage') return reply(sid, { notice: await this.monitor.check(sid, key.parse(args.id)) })
    if (op === 'searches' || op === 'searchChange')
      return reply(sid, { rows: savedSearches(db, sid, op === 'searchChange' ? args : undefined) })
    if (op === 'editions') return reply(sid, editions(db, sid, args))
    if (op === 'history') {
      const first = offset.parse(args.offset),
        all = db.timeline(sid).filter(t => !args.onlyJudgments || t.title.startsWith('记录家庭判断 · '))
      return reply(sid, {
        rows: all
          .slice(first, first + 45)
          .map(v => ({ ...v, stamp: new Date(v.at).toLocaleString('zh-CN', { hour12: false }) })),
        offset: first,
        prev: first ? Math.max(0, first - 45) : -1,
        next: first + 45 < all.length ? first + 45 : -1,
        total: all.length,
      })
    }
    const historical = op === 'viewVersion' || ((op === 'detail' || op === 'references') && !!args.version)
    const p = historical
      ? this.projects.historical(sid, z.number().int().positive().parse(args.version))
      : this.projects.get(sid)
    if (op === 'pendingReview') return reply(sid, pendingReview(p, offset.parse(args.offset)))
    if (op === 'previewReview' || op === 'review') {
      const { message, change } = review(p, args)
      if (op === 'review') this.queue.save(sid, rev, { ...change, understand: 'local' })
      return reply(sid, { notice: change.title, message })
    }
    if (edits.has(op)) {
      const all =
        op === 'metric'
          ? combined(sid, p, this.projects.cognition(sid), this.research).candidates
          : undefined
      const change = edit(p, op, args, all)
      this.queue.save(sid, rev, { ...change, understand: 'local' })
      return reply(sid, { notice: change.title })
    }
    const view = (data: unknown) => ({ ok: true, space: sid, rev: current.rev, data })
    switch (op) {
      case 'blindSpots': {
        const d = resultFor(p, args)
        const report = blindSpots(d)
        const size = 12,
          first = offset.parse(args.offset),
          total = report.rows.length
        return view({
          ...report,
          total,
          offset: first,
          prev: first ? Math.max(0, first - size) : -1,
          next: first + size < total ? first + size : -1,
          rows: report.rows.slice(first, first + size).map(r => ({
            ...r,
            check: r.critical === undefined ? undefined : checkCard(d.checks[r.critical], p),
          })),
        })
      }
      case 'verificationList':
        return view(allChecks(resultFor(p, args), p, offset.parse(args.offset)))
      case 'verificationTrial':
        return view(checkTrial(resultFor(p, args), args))
      case 'metricDefaults':
        return view(
          args.commute === true
            ? { ...commute('', ''), routes: suggestedRoutes(p.s, p.decision.candidates) }
            : makeMetric('new', '新指标', '', 0, 100, 10),
        )
      case 'metadata':
        return view({ ...libraryMetadata(p), ...this.pulse(sid), levels })
      case 'overview':
      case 'viewVersion': {
        const d = resultFor(p, args)
        const previous =
          p.rev > 1 && op === 'viewVersion' ? this.projects.historical(sid, p.rev - 1).decision : undefined
        const scene = overview(p, d, offset.parse(args.offset), previous)
        return view(
          op === 'overview'
            ? {
                ...scene,
                candidates: pendingIdeas(
                  p,
                  this.projects.discovery?.peek(sid),
                  this.research.read(sid).result,
                ),
                reconsider: reconsider(p.decision),
                map: overviewMap(p, this.projects.discovery?.peek(sid)),
              }
            : { ...scene, recall: compareJudgments(d, this.projects.get(sid).decision) },
        )
      }
      case 'trace':
        return view(trace(db, sid, p, args))
      case 'references':
        return view(references(resultFor(p, args), args))
      case 'detail':
        return view(detail(p, resultFor(p, args), key.parse(args.id)))
      case 'discovery':
        return view(discoveryView(this.projects, sid, this.research, args))
      case 'hypotheses':
        return view(hypothesisView(p, this.research, sid, args))
      case 'insights':
        return view(insights(this.projects, sid, this.research, args))
      case 'graph':
        return view(graph(p, combined(sid, p, this.projects.cognition(sid), this.research).findings, args))
      case 'preferences':
        return view(household(p))
      case 'experiment':
        return view(experimentView(p, args))
      case 'library':
        return view(await library(this.projects, sid, args))
      case 'source':
        return view(sourceView(this.projects, sid, args))
      case 'entityView':
        return view(entityView(p, args))
      case 'retryMemory':
        this.projects.discovery?.refresh(sid, p, this.projects.memory)
        return reply(sid, { notice: '正在重建未完成的语义索引。' })
      default:
        throw new LocalError('此命令不可用，请检查客户端与服务版本。', 404)
    }
  }
}
