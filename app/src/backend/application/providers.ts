import { readingPlan } from './reading-plan.ts'
import type { JobInfo } from '../../core/intelligence.ts'
import { z } from 'zod'
import { preset, apiKinds, cliKinds, isCLI, destination } from '../../core/connections.ts'
import type { Connections } from '../ai/connections.ts'
import type { IntelligenceQueue } from '../ai/ai-queue.ts'
import type { Projects } from './project.ts'
import type { ResearchService } from './research.ts'
import { LocalError } from '../persistence/storage.ts'

export class Models {
  private hub: Connections
  private queue: IntelligenceQueue
  private research: ResearchService
  private projects: Projects
  private hosted: boolean
  constructor(
    projects: Projects,
    hub: Connections,
    q: IntelligenceQueue,
    r: ResearchService,
    hosted: boolean,
  ) {
    this.projects = projects
    this.hub = hub
    this.queue = q
    this.research = r
    this.hosted = hosted
  }
  private plan(sid: string, args: Record<string, unknown>) {
    const jobs = this.projects.store.db
      .prepare('SELECT doc,state,completed FROM ai_jobs WHERE space=?')
      .all(sid) as Pick<JobInfo, 'doc' | 'state' | 'completed'>[]
    return readingPlan(this.projects.get(sid), jobs, args)
  }
  async view(sid: string) {
    const current = await this.queue.status(sid)
    const p = this.projects.get(sid)
    const held = current.jobs.filter(j => j.state === '待授权')
    const { result, ...research } = this.research.read(sid)
    const list = this.hub.list(sid)
    const custom = list.profiles.map(v => ({
      id: v.id,
      name: v.spec.name,
      model: v.spec.model || 'CLI 默认模型',
      description: this.hosted ? '服务器预设' : destination(v.spec),
      tested: !!v.testedAt,
      used: v.usedBy.length,
    }))
    const presets = this.hosted
      ? []
      : [...apiKinds, ...cliKinds].map(kind => {
          const spec = preset(kind)
          return {
            ...spec,
            cli: isCLI(kind),
            path:
              kind === 'workbuddy' || kind === 'qwen-code' || kind === 'dsh'
                ? list.detected[kind] || ''
                : '',
          }
        })
    const selected = [
      {
        id: 'codex',
        name: 'Codex · ChatGPT',
        model: '服务端当前登录',
        description: 'Codex CLI',
        tested: current.provider.ready && list.selected === 'codex',
        used: 1,
      },
      ...custom,
    ]
    return {
      hosted: this.hosted,
      selected: list.selected,
      profiles: selected,
      presets,
      enabled: current.enabled,
      authorized: current.mode,
      mode: current.provider.mode,
      ready: current.provider.ready,
      provider: selected.find(v => v.id === list.selected)?.name || 'Codex',
      detail: current.provider.message,
      requests: current.requests,
      tokens: current.tokens,
      active: current.active,
      pendingConsent: held.length > 0,
      resumable: current.jobs.filter(j => ['已暂停', '失败'].includes(j.state)).length,
      held: held.length,
      heldParts: held.reduce((n, j) => n + j.total, 0),
      queue: current.jobs
        .slice(0, 30)
        .map(j => ({ ...j, title: p.lookup.get(j.doc)?.title || '已移除的资料' })),
      remaining: current.remaining,
      research,
      connection: current.provider.version,
      usage: current.requests + ' 次逐份理解   ·   ' + current.tokens + ' tokens',
    }
  }
  async edit(sid: string, rev: number, op: string, args: Record<string, unknown>) {
    switch (op) {
      case 'readingPreview':
        return this.plan(sid, args).preview
      case 'readBatch': {
        const plan = this.plan(sid, args)
        if (args.ticket !== plan.preview.ticket || !plan.ids.length)
          throw new LocalError('资料范围、连接或任务状态已改变，请重新预览后再提交。', 409)
        this.queue.act(sid, { action: plan.action, ids: plan.ids, base: rev, mode: args.mode })
        if (plan.action !== 'once') this.research.schedule(sid)
        return { notice: '已将 ' + plan.ids.length + ' 份资料加入队列。' }
      }
      case 'addModel': {
        if (this.hosted)
          throw new LocalError('托管模式不允许从客户端修改模型入口。请在服务器本机配置。', 403)
        const added = await this.hub.add(args.spec, args.secret)
        return { id: added, notice: '已添加连接。可用虚构资料测试。' }
      }
      case 'removeModel': {
        if (this.hosted) throw new LocalError('请在后端主机管理连接。', 403)
        this.hub.drop(args.id)
        return { notice: '连接已移除。' }
      }
      case 'testModel': {
        const result = await this.hub.test(args.id)
        return { notice: '连接已通过虚构材料测试。', result }
      }
      case 'selectModel': {
        this.queue.choose(sid, args.id, args.previous)
        if (args.id !== args.previous) this.research.stop(sid, true)
        return { notice: '已选择模型。切换连接后，需要重新授权使用范围。' }
      }
      case 'queue': {
        this.queue.act(sid, { ...args, base: rev })
        if (args.action === 'disable') this.research.automation(sid, '')
        if (args.action === 'release' || args.action === 'retry') this.research.schedule(sid)
        return { notice: '模型任务设置已更新。' }
      }
      case 'research': {
        const v = z
          .object({
            action: z.enum(['once', 'on', 'off', 'stop', 'preview', 'continue']),
            mode: z.string().max(150).default(''),
            limit: z.number().int().positive().max(1000).default(1),
            reviewRead: z.boolean().default(false),
            at: z.number().int().min(0).max(999).default(0),
            ticket: z.string().max(100).default(''),
          })
          .parse(args)
        if (v.action === 'preview')
          return await this.research.preview(sid, rev, v.mode, v.limit, v.reviewRead, v.at)
        if (v.action === 'continue') {
          if (!v.ticket) throw new LocalError('请先预览用量。')
          void this.research.start(sid, rev, v.mode, v.limit, v.ticket, false, v.reviewRead)
          return { notice: '已按预览启动研判，可在认知探索中查看。' }
        }
        if (v.action === 'stop') this.research.stop(sid)
        if (v.action === 'on') this.research.automation(sid, v.mode)
        if (v.action === 'off') this.research.automation(sid, '')
        if (v.action === 'once') void this.research.start(sid, rev, v.mode)
        return {
          notice: v.action === 'once' ? '研判已启动，可在认知探索中查看。' : '已更新跨资料研判设置。',
        }
      }
    }
    throw new LocalError('无法识别该命令。', 404)
  }
}
