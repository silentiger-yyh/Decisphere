import { createHash } from 'node:crypto'
import { z } from 'zod'
import { splitText, MAX_DOCS, MAX_TEXT } from '../ai/reading.ts'
import type { Snapshot } from './project.ts'
import type { JobInfo } from '../../core/intelligence.ts'

const plan = z.object({
  group: z.enum(['unread', 'held', 'resume']).default('unread'),
  limit: z.union([z.literal(20), z.literal(100), z.literal(1000), z.literal(5000)]).default(20),
  mode: z.string().max(150).default(''),
})
type ActiveJob = Pick<JobInfo, 'doc' | 'state' | 'completed'>
// One representative per verbatim text in a catch-up run. Unlike origin grouping,
// this never hides a distinct correction, even when it comes from the same source.
export function readingPlan(p: Snapshot, jobs: ActiveJob[], value: unknown) {
  const { group, limit, mode } = plan.parse(value)
  const status = new Map(jobs.map(j => [j.doc, j]))
  const seen = new Set<string>()
  if (group === 'unread')
    for (const doc of p.active) {
      if (!doc.localOnly && (doc.ai || status.has(doc.id))) seen.add(doc.text.trim())
    }
  const eligible = p.active
    .filter(d => !d.localOnly && !!d.text.trim())
    .sort((a, b) => b.addedAt - a.addedAt || a.id.localeCompare(b.id))
  const ids: string[] = [],
    titles: string[] = []
  let total = 0,
    parts = 0,
    chars = 0,
    copies = 0
  for (const d of eligible) {
    const job = status.get(d.id)
    if (group === 'held' && job?.state !== '待授权') continue
    if (group === 'resume' && job?.state !== '已暂停' && job?.state !== '失败') continue
    if (group === 'unread') {
      if (d.ai || job) continue
      const text = d.text.trim()
      if (seen.has(text)) {
        copies++
        continue
      }
      seen.add(text)
    }
    total++
    if (ids.length >= limit) continue
    ids.push(d.id)
    chars += d.text.length
    parts += splitText(d.text).length
    if (titles.length < 6) titles.push(d.title.slice(0, 58))
  }
  const count = ids.length
  // The ticket binds the displayed scope, revision, server date and chosen provider.
  // Rebuild the plan before queuing so even a background change requires a new preview.
  const ticket = createHash('sha256')
    .update(JSON.stringify([p.rev, p.date, mode, group, limit, ids, parts, chars]))
    .digest('hex')
  const note = count
    ? '本轮 ' +
      count +
      ' 份 · 约 ' +
      chars.toLocaleString('zh-CN') +
      ' 字 · ' +
      parts +
      ' 段' +
      (group === 'resume'
        ? '。已完成的分段在同一连接下会复用。遇到截断或篇数不符的失败批次，确认后会逐篇重试，可能增加请求次数。'
        : '。') +
      '单次最多合并 ' +
      MAX_DOCS +
      ' 份、' +
      MAX_TEXT.toLocaleString('zh-CN') +
      ' 字。未计提示、上下文和输出，实际用量以服务商为准。'
    : '当前没有可提交的资料。无效、过期、未生效、已否定、禁读和空白资料都不会提交。'
  return {
    ids,
    action: group === 'held' ? 'release' : group === 'resume' ? 'retry' : 'once',
    preview: {
      ticket,
      group,
      count,
      total,
      parts,
      chars,
      copies,
      titles,
      note,
      summary:
        '共 ' +
        total +
        ' 份可选，按加入时间从近到远。' +
        (copies ? '跳过 ' + copies + ' 份相同正文。' : '') +
        (total > count ? '剩余 ' + (total - count) + ' 份留到下次确认。' : ''),
    },
  }
}
