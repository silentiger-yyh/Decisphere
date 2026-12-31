import { z } from 'zod'
import { readFileSync } from 'node:fs'
import { ingest } from '../../engines/cognition/intake.ts'
import { importRows, parseRows } from '../../core/extract.ts'
import type { DataRow } from '../../core/extract.ts'
import { newDoc, unique, sources, types, makeProfile, levels } from '../../core/model.ts'
import type { Attachment, Evidence, Item, Entity, State } from '../../core/model.ts'
import { LocalError, Store } from '../persistence/storage.ts'
import { webPage } from '../adapters/web.ts'
import { documentText } from '../adapters/documents.ts'
import type { IntelligenceQueue } from '../ai/ai-queue.ts'
import type { Projects } from './project.ts'
import type { ResearchService } from './research.ts'

export const dateInput = z.iso.date().or(z.literal(''))
export const small = z.string().trim().max(240)
export const key = z.string().min(1).max(150)
const file = z.object({
  name: small.min(1),
  body: z.string().max(57000000),
  from: z.number().int().positive().default(1),
  to: z.number().int().positive().default(40),
})
const input = z.object({
  text: z.string().max(5000000).default(''),
  title: small.default(''),
  source: small.default(''),
  channel: z.enum(sources).default('个人笔记'),
  origin: small.default(''),
  tags: z.string().max(2400).default(''),
  nature: z.enum(types).default('事实'),
  date: dateInput,
  until: dateInput.default(''),
  url: z.string().max(4096).default(''),
  fetch: z.boolean().default(false),
  target: key.or(z.literal('')).default(''),
  localOnly: z.boolean().default(false),
  split: z.boolean().default(false),
  files: z.array(file).max(24).default([]),
  read: z.enum(['off', 'auto', 'once']).default('off'),
  mode: z.string().max(150).default(''),
})
export const tagList = (s: string) =>
  unique(
    s
      .split(/[,，、;；|#\n]/)
      .map(x => x.trim())
      .filter(Boolean),
  )
export function toBase64Data(raw: string) {
  if (!raw.length || raw.length % 4 || /[^a-zA-Z0-9+/=]/.test(raw)) throw new LocalError('附件传输不完整。')
  return Buffer.from(raw, 'base64')
}
function assembled(s: State, docs: Evidence[], created: Entity[]) {
  const combined = { ...s, entities: [...s.entities, ...created] }
  const result = ingest(combined, docs)
  const entities = [...created, ...result.entities]
  const put: Item[] = [...entities, ...result.docs]
  if (!s.docs.length && !s.entities.length && !entities.some(e => e.kind === s.profile.level)) {
    const first = [...levels].reverse().find(k => entities.some(t => t.kind === k))
    if (first) put.push({ ...s.profile, level: first })
  }
  return { put, docs: result.docs, entities, excluded: result.excluded }
}
export function corpus(store: Store, path: string) {
  const s = {
    profile: makeProfile('武汉市', '从零发现 · 1,200 条来稿'),
    entities: [],
    docs: [],
    scenarios: [],
    feeds: [],
  }
  s.profile.metrics.forEach(m => (m.weight = 0))
  const records = JSON.parse(readFileSync(path, 'utf8')) as {
    text: string
    origin: string
    source: string
    ref: string
  }[]
  const docs = records.map(t =>
    newDoc({
      text: t.text,
      source: t.source,
      title: t.ref + ' · ' + t.text.slice(0, 36),
      origin: t.origin,
      tags: ['虚构来稿', '演示同日采集'],
      channel: '导入资料',
      memo: '虚构试算统一使用采集日，原文没有可靠日期。先后变化按同日冲突处理。',
    }),
  )
  const result = assembled(s, docs, [])
  return store.transaction(() => {
    const sid = store.empty(true)
    store.commit(sid, 0, {
      title: '从零归纳 · 未设权重',
      put: [s.profile, ...result.put.filter(x => x.type !== 'profile')],
    })
    return sid
  })
}
export class Collector {
  private projects: Projects
  private queue: IntelligenceQueue
  private research: ResearchService
  constructor(p: Projects, q: IntelligenceQueue, r: ResearchService) {
    this.projects = p
    this.queue = q
    this.research = r
  }
  async collect(sid: string, rev: number, raw: unknown) {
    const form = input.parse(raw)
    const store = this.projects.store,
      p = this.projects.get(sid)
    if (p.rev !== rev) throw new LocalError('工作区刚有更新，请刷新再提交。', 409)
    const docs: Evidence[] = [],
      created: Entity[] = [],
      notes: string[] = []
    const tags = tagList(form.tags)
    const base = {
      channel: form.channel,
      source: form.source || form.channel,
      nature: form.nature,
      url: form.url,
      origin: form.origin,
      date: form.date,
      until: form.until,
      tags,
      targets: form.target ? [form.target] : [],
    }
    if (base.until && base.date && base.until < base.date) throw new LocalError('有效期早于资料日期。')
    if (base.url && !/^https?:\/\/[^\s]+$/i.test(base.url)) throw new LocalError('请填写完整网页地址。')
    const addRows = (rows: DataRow[], attachment?: Attachment) => {
      const source = { ...p.s, entities: [...p.s.entities, ...created] }
      const imported = importRows(rows, source, form.date, '', form.target, true)
      for (const d of imported.docs) {
        d.tags = unique([...d.tags, ...tags])
        if (attachment) d.files = [{ ...attachment, container: true }]
        d.until = base.until
        if (!d.origin) d.origin = base.origin
        if (d.source === '批量导入') d.source = form.source || attachment?.name || form.channel
        if (form.nature !== '事实') d.nature = form.nature
        if (form.channel !== '个人笔记') d.channel = form.channel
        d.claims = d.claims.map(c => ({ ...c, check: '待核实' }))
        docs.push(d)
      }
      created.push(...imported.created)
      if (imported.foreign || imported.skipped)
        notes.push('已略过 ' + (imported.foreign + imported.skipped) + ' 行异地或空白记录。')
    }
    if (form.fetch) {
      if (!form.url) throw new LocalError('请填写公开 HTTPS 网址。')
      const page = await webPage(form.url)
      docs.push(
        newDoc({
          ...base,
          title: form.title || page.title,
          url: page.url,
          channel: '网页摘录',
          source: form.source || new URL(page.url).hostname,
          text: page.text,
          memo: form.text.slice(0, 12000),
        }),
      )
    } else if (form.text.trim() || form.url) {
      if (form.split && form.text.trim()) addRows(parseRows(form.text, 'lines'))
      else
        docs.push(
          newDoc({
            ...base,
            title:
              form.title || form.text.trim().slice(0, 40).replace(/\s+/g, ' ') || form.url.slice(0, 100),
            text: form.text,
          }),
        )
    }
    for (const f of form.files) {
      const data = toBase64Data(f.body)
      const parsed = await documentText(
        f.name,
        data,
        form.split || /\.(csv|xlsx|tsv|json)$/i.test(f.name),
        f.from,
        f.to,
      )
      const attachment = {
        name: f.name,
        size: data.length,
        mime: parsed.mime,
        hash: store.upload(sid, data),
      }
      if (parsed.rows?.length) addRows(parsed.rows, attachment)
      else {
        if (parsed.text.length > 1500000) throw new LocalError('单份原文超过 150 万字，请拆开文件。')
        docs.push(
          newDoc({
            ...base,
            title: form.title || f.name,
            source: form.source || f.name,
            text: parsed.text,
            files: [attachment],
            memo: parsed.note,
            channel: '导入资料',
          }),
        )
      }
      if (parsed.note) notes.push(parsed.note)
    }
    if (docs.length < 1 || docs.length > 5000) throw new LocalError('每批请加入 1 至 5,000 条可读资料。')
    if (form.localOnly || (form.read === 'off' && form.mode)) for (const d of docs) d.localOnly = true
    const result = assembled(p.s, docs, created)
    const mode = form.mode as import('../../core/connections.ts').ConsentMode
    const title = '收集 ' + docs.length + ' 份资料 · ' + docs[0].title.slice(0, 80)
    this.queue.save(sid, rev, {
      title,
      put: result.put,
      understand: form.read === 'off' ? 'local' : form.read === 'once' ? 'once' : undefined,
      expectedAuto: mode,
      aiMode: mode,
    })
    if (form.read !== 'off') this.research.schedule(sid)
    const count = result.docs.reduce((n, t) => n + t.claims.length, 0)
    return {
      count: docs.length,
      observations: count,
      entities: result.entities.length,
      notice:
        '已收集 ' +
        docs.length +
        ' 份资料，识别 ' +
        count +
        ' 条观测。' +
        notes.slice(0, 2).join('') +
        (result.excluded.length ? '另有 ' + result.excluded.length + ' 条需核对归属。' : ''),
    }
  }
}
