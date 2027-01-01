import { timeBand, markedQuote } from './time-band.ts'
import { studies, displayStudy } from './investigations.ts'
import { z } from 'zod'
import type { Projects } from '../application/project.ts'
import type { ResearchService } from '../application/research.ts'
import { explainTrail } from '../../engines/cognition/discovery/trails.ts'
import { describeThread } from '../../engines/cognition/discovery/threads.ts'
import type { Thread } from '../../engines/cognition/discovery/threads.ts'
import type { Trail } from '../../engines/cognition/discovery/trails.ts'
import { cite } from '../../engines/cognition/relations.ts'
import type { Finding } from '../../engines/cognition/relations.ts'

const query = z.object({
  topic: z.string().trim().max(60).default(''),
  traceOffset: z.number().int().nonnegative().max(10000000).default(0),
  kind: z
    .enum([
      '全部',
      '多步路径',
      '直接联系',
      '时间相交',
      '语义呼应',
      '条件错开',
      '高频主题',
      '暂未连接',
      '未归组且无路径',
      '模型研判',
      '退回核对',
      '概念联系',
      '尚未送读',
      '已送读',
    ])
    .default('全部'),
  q: z.string().trim().max(120).default(''),
  doc: z.string().max(180).default(''),
  offset: z.number().int().nonnegative().max(10000000).default(0),
})
const number = (n: number) => n.toLocaleString('en-US')
export function discoveryView(projects: Projects, space: string, research: ResearchService, args: unknown) {
  const { kind, q, doc, offset: request, traceOffset, topic } = query.parse(args)
  const p = projects.get(space)
  const atlas = projects.discovery?.peek(space)
  const status = projects.discovery?.status(space)
  const { result, ...review } = research.read(space)
  const source = p.lookup.get(doc)
  const base = {
    status,
    review,
    active: p.active.length,
    totalDocs: p.s.docs.length,
    chains: p.chains,
    source: source?.title ?? '',
    kind,
    doc,
    q,
    stage: status?.stage ?? '等待分析',
    at: status?.total ? Math.round((100 * status.done) / status.total) + '%' : '',
  }
  if (!atlas) return { ...base, ready: false }
  const { stats, corpus, graph } = atlas
  const tests = studies(p, atlas, result)
  const coverage = research.coverage(space)
  const sourceStatus = doc ? coverage?.source(doc, traceOffset) : undefined
  const models = result?.links ?? []
  const totals = coverage?.totals
  const labels = [
    '全部',
    '多步路径',
    '直接联系',
    '时间相交',
    '语义呼应',
    '条件错开',
    '高频主题',
    '暂未连接',
    '未归组且无路径',
    '模型研判',
    '退回核对',
    '概念联系',
    '尚未送读',
    '已送读',
  ]
  const test = (x: string) => x.toLowerCase().includes(q.toLowerCase())
  const group = topic ? atlas.topics.groups.find(t => t.label === topic) : undefined
  const threads = (doc ? (atlas.topics.reverse.get(doc) ?? []) : atlas.topics.groups).filter(
    t =>
      !q || test(t.label) || t.ids.some(id => test(corpus.all[id].text) || test(corpus.all[id].doc.title)),
  )
  const local = doc ? (atlas.pathsByDoc.get(doc) ?? []) : [...graph.routes, ...graph.direct]
  const links = local.filter(t => {
    if (!q) return true
    return (
      t.via.some(test) ||
      test(t.kind) ||
      t.ids.some(id => test(corpus.all[id].doc.title) || test(corpus.all[id].text))
    )
  })
  const extra = models.filter(
    t =>
      (!doc || t.anchors.some(r => r.doc === doc)) &&
      (!q || test(t.title) || test(t.body) || t.anchors.some(r => test(r.quote))),
  )
  const loose = (doc ? [doc].filter(id => atlas.loose.includes(id)) : atlas.loose).filter(id => {
    const d = p.lookup.get(id)!
    return !q || test(d.title) || test(d.text)
  })
  const routes = links.filter(t => t.ids.length > 2)
  const direct = links.filter(t => t.ids.length === 2)
  const within = (id: string) => {
    const d = p.lookup.get(id)!
    return (!doc || id === doc) && (!q || test(d.title) || test(d.text))
  }
  const unsubmitted = coverage?.remaining.filter(within) ?? []
  const sent = coverage?.processed.filter(within) ?? []
  const clusters =
    coverage?.clusters.filter(
      t =>
        (!doc || t.anchors.some(r => r.doc === doc)) &&
        (!q || test(t.title) || t.anchors.some(r => test(r.quote))),
    ) ?? []
  // Interleave by connecting term, so a common term does not monopolize page 1.
  const diverse = (items: Trail[]) => {
    const used = new Map<string, number>()
    const rounds: Trail[][] = []
    for (const t of items) {
      const key = t.kind + '|' + t.via.slice().sort().join('|')
      const slot = used.get(key) ?? 0
      ;(rounds[slot] ??= []).push(t)
      used.set(key, slot + 1)
    }
    return rounds.flat()
  }
  // Keep refused hypotheses inspectable, separate from the accepted graph,
  // retrieval evidence and indicator proposals.
  const reviews = (result?.reviews ?? [])
    .filter(
      r =>
        (!doc || r.anchors.some(a => a.doc === doc)) &&
        (!q || test(r.title) || test(r.reason) || r.anchors.some(a => test(a.quote))),
    )
    .map(
      (r): Finding => ({
        title: '未采纳 · ' + r.title,
        type: '模型研判',
        method: r.stage + '校验未通过',
        body: r.reason,
        subjects: [],
        anchors: r.anchors,
        priority: 0,
        action: '请核对原文。该提议不会参与关系推断或评分。',
      }),
    )
  const candidates: Record<string, (Trail | Finding | Thread | string)[]> = {
    全部: [...diverse(routes), ...extra, ...clusters, ...diverse(direct)],
    多步路径: diverse(routes),
    直接联系: diverse(direct),
    概念联系: clusters,
    尚未送读: unsubmitted,
    已送读: sent,
    语义呼应: links.filter(t => t.via.includes('语义近邻')),
    时间相交: links.filter(t => t.kind === '时间相交'),
    条件错开: links.filter(t => t.kind === '条件错开'),
    高频主题: threads,
    暂未连接: loose,
    未归组且无路径: atlas.uncovered.filter(within),
    模型研判: extra,
    退回核对: reviews,
  }
  const selected = topic
    ? (group?.ids ?? []).filter(i => !q || test(corpus.all[i].text) || test(corpus.all[i].doc.title))
    : candidates[kind]
  const size = 8,
    total = selected.length
  const offset = Math.min(request, Math.max(0, Math.floor((total - 1) / size) * size))
  const rows = selected.slice(offset, offset + size).map(t => {
    if (typeof t === 'number') {
      const s = corpus.all[t]
      return {
        doc: s.doc.id,
        title: s.doc.title,
        date: s.doc.date,
        text: s.text,
        start: s.start,
        source: s.doc.source,
        check: s.doc.check,
        localOnly: !!s.doc.localOnly,
      }
    }
    if (typeof t === 'string') {
      const d = p.lookup.get(t)!
      const info = coverage?.source(d.id)
      const progress =
        info && info.eligible
          ? '累计送读 ' +
            info.delivered +
            ' / ' +
            info.eligible +
            ' 段，跨批复核 ' +
            info.reviewed +
            ' 段。' +
            (info.cited ? '有引文进入研判。' : '尚未被研判引用。')
          : (info?.why ?? '没有可送读段落。')
      return {
        loose: true,
        id: d.id,
        type: kind,
        progress,
        title: d.title,
        body: d.text.slice(0, 145),
        anchors: [cite(d, '原文')],
        date: d.date,
      }
    }
    const thread = 'label' in t ? t : undefined
    const trail = 'via' in t ? t : undefined
    const fromModel = 'anchors' in t
    const finding = fromModel ? t : thread ? describeThread(corpus, thread) : explainTrail(corpus, trail!)
    const via = trail?.via ?? []
    const caption = thread
      ? thread.chains + ' 条来源链  ·  ' + thread.ids.length + ' 段原文'
      : finding.support
        ? finding.support.status +
          ' · ' +
          finding.support.origins +
          ' 条来源链 · ' +
          finding.anchors.length +
          ' 处引文'
        : [...new Set(finding.anchors.map(a => a.doc))]
            .slice(0, 2)
            .map(id => p.lookup.get(id)?.title ?? '原文')
            .join('  ·  ')
    return {
      ...finding,
      study: displayStudy(p, tests.byLink.get(trail ?? finding)),
      caption,
      topic: thread?.label,
      members: thread?.ids.length,
      loose: false,
      fromModel,
      time: trail ? timeBand(finding, trail.ids.length) : undefined,
      via,
      uncertain: fromModel || !trail || trail.uncertain,
      anchors: finding.anchors.map((a, i) => {
        const d = p.lookup.get(a.doc)!
        return {
          ...a,
          runs: markedQuote(a.quote, via),
          subject: d.title,
          check: d.check,
          nature: d.nature,
          localOnly: !!d.localOnly,
          next: via[i] ?? '',
          start: thread
            ? corpus.all[thread.examples[i]].start
            : !trail || i >= trail.ids.length
              ? (a.start ?? d.text.indexOf(a.quote))
              : corpus.all[trail.ids[i]].start + corpus.all[trail.ids[i]].text.indexOf(a.quote),
        }
      }),
    }
  })
  const nearest = doc
    ? corpus.all
        .filter(s => s.doc.id === doc)
        .flatMap(s => {
          const k = corpus.unique.get(s.hash)!.id
          return (atlas.nearest.get(k) ?? []).slice(0, 3).flatMap(item => {
            const partner = corpus.all[item.b]
            if (partner.chain === s.chain) return []
            return [
              {
                ...cite(partner.doc, '相似段落', partner.text),
                origin: s.text,
                relation: item.mutual ? '互为近邻' : '近邻',
                similarity: item.score.toFixed(3),
              },
            ]
          })
        })
        .slice(0, 12)
    : []
  const meter = (label: string, value: number, total: number, unit = '段') => ({
    label,
    value,
    total,
    detail: number(value) + ' / ' + number(total) + ' ' + unit,
    percent: total ? Math.min(100, (100 * value) / total) : 0,
  })
  const bars = totals
    ? [
        meter('已送读', totals.delivered, totals.segments),
        meter('有概念引文', totals.annotated, totals.segments),
        meter('已跨批复核', totals.reviewed, totals.segments),
        meter('主动配对复核', totals.paired, totals.segments),
        meter('整组共同引用', totals.together, totals.segments),
        meter('全部段落已读', totals.docs, totals.eligible, '份'),
        meter('被结论引用', totals.cited, totals.eligible, '份'),
      ]
    : []
  return {
    ...base,
    stats,
    ready: true,
    rows,
    total,
    offset,
    nearest,
    sourceStatus,
    totals,
    bars,
    groups: atlas.topics.groups.slice(0, 5).map(t => ({ label: t.label, count: t.ids.length })),
    processing: {
      unsubmitted: unsubmitted.length,
      processed: sent.length,
      clusters: clusters.length,
      broad: coverage?.broad ?? 0,
    },
    labels: labels.map(label => ({ label, count: candidates[label].length })),
    from: total ? offset + 1 : 0,
    to: Math.min(total, offset + size),
    next: total > offset + size ? offset + size : -1,
    prev: offset ? Math.max(0, offset - size) : -1,
    counts: {
      docs: number(stats.docs),
      topics: number(stats.topics),
      grouped: number(stats.grouped),
      ungrouped: number(stats.ungrouped),
      segments: number(stats.unique),
      pairs: number(stats.pairs),
      links: number(stats.direct + stats.routes),
      routes: number(stats.routes),
      loose: number(stats.loose),
      delivery: number(coverage?.sent ?? 0),
      reviewed: number(coverage?.cross ?? 0),
    },
    summary:
      number(stats.docs) +
      ' 份原文切成 ' +
      number(stats.segments) +
      ' 段，去重后 ' +
      number(stats.unique) +
      ' 段。' +
      (stats.withheld ? stats.withheld + ' 份含停用或过期观测，暂缓关联。' : '') +
      (stats.empty ? stats.empty + ' 份没有可用正文。' : '') +
      '有效期、核实状态和同源关系沿用当前版本。',
    comparison:
      number(stats.vectors) +
      ' 段向量覆盖 ' +
      number(stats.pairs) +
      ' 对相似度，本轮新算 ' +
      number(stats.computed) +
      ' 对。每段先留最接近的 ' +
      stats.neighbors +
      ' 段，再排除同源与不相容标识，语义相近不证明事实相同。',
    caveat:
      '共有 ' +
      number(stats.hubs) +
      ' 个词组或标识超过 ' +
      stats.maxDf +
      ' 段。归纳出 ' +
      stats.topics +
      ' 个重复主题，涉及 ' +
      number(stats.grouped) +
      ' 份，选出 ' +
      stats.relayed +
      ' 对互补原文继续检查。每段最多展开 12 条边，最多追溯 3 步。' +
      (stats.limited || stats.dropped
        ? '有 ' +
          number(stats.limited) +
          ' 条相邻边未展开，' +
          number(stats.dropped) +
          ' 条相似或较弱路径未保留。'
        : '') +
      '未连上的资料仍可查阅和分批送读。',
  }
}
