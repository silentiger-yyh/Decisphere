import { ancestors, fmt, referenced, unique } from '../../core/model.ts'
import { claimCheck, claimDate, valueLabel } from '../../core/engine.ts'
import type { Snapshot } from '../application/project.ts'
import type { Node } from './graph.ts'
import type { RecordRef, Cell } from '../../core/engine.ts'

export function canPlot(r: RecordRef, c: Cell) {
  return (
    !r.doc.inactiveAt &&
    !r.claim.inactiveAt &&
    !r.claim.outdated &&
    r.claim.unit === c.metric.unit &&
    r.claim.key === c.metric.key &&
    claimCheck(r.doc, r.claim) !== '已否定' &&
    !!claimDate(r.doc, r.claim)
  )
}

export function graphLinks(p: Snapshot, focus: string, view: string, axis: string) {
  const a = p.decision.result
  const rows = new Map(a.rows.map(r => [r.entity.id, r]))
  const scope = new Map<string, string[]>()
  for (const row of a.rows) {
    for (const e of ancestors(row.entity, a.entities)) {
      const ids = scope.get(e.id) ?? []
      ids.push(row.entity.id)
      scope.set(e.id, ids)
    }
  }
  return (n: Node) => {
    const finding = n.finding
    const docs = unique([...(finding?.anchors.map(t => t.doc) ?? []), n.doc].filter(Boolean))
    const key = n.id.startsWith('metric:')
      ? n.id.slice(7)
      : finding?.key || (view === '时间演变' ? axis : '')
    const explicit =
      n.action === 'detail' || n.action === 'focus' || n.action === 'entity'
        ? [n.target]
        : (finding?.subjects ?? [])
    const contextual = docs.flatMap(id => {
      const doc = p.lookup.get(id)
      return doc ? referenced(doc) : []
    })
    const targets = unique(
      [...explicit, ...contextual, ...(finding?.possibleSubjects ?? [])].flatMap(id => scope.get(id) ?? []),
    )
    if (view === '时间演变' && !targets.includes(focus) && rows.has(focus)) targets.unshift(focus)
    const selected = targets.includes(focus) ? [focus, ...targets.filter(t => t !== focus)] : targets
    const linked = selected.slice(0, 3).map(id => {
      const r = rows.get(id)!
      const geo = ancestors(r.entity, a.entities).find(e => e.point)
      const exact = r.cells.find(c => c.metric.key === key)
      const relevant = r.cells.find(c => c.refs.some(v => docs.includes(v.doc.id)))
      const c =
        exact ??
        relevant ??
        r.cells.find(c => c.metric.key === axis && c.refs.some(v => canPlot(v, c))) ??
        r.cells.find(c => c.refs.some(v => canPlot(v, c)))
      const times = c?.refs.filter(t => canPlot(t, c)).map(v => claimDate(v.doc, v.claim)) ?? []
      const labels = unique(times)
      const where = geo ? (geo.id === id ? '对象坐标' : '沿用' + geo.name + '坐标') : '缺少坐标'
      const when =
        c && labels.length
          ? c.metric.label + ' · ' + labels.length + ' 个观测日，最近 ' + labels[0]
          : '缺少同口径带日期的观测'
      const counted = c && c.val !== null && c.used.some(v => docs.includes(v.doc.id))
      const evidence = counted
        ? c.metric.label + ' ' + valueLabel(c) + '，' + c.flag + '，贡献 ' + fmt(c.lo, 2) + ' 分'
        : finding || n.doc
          ? '仅有关联，未据此直接调分'
          : '查看各项分数与依据'
      return {
        id,
        name: r.entity.name,
        score: r.match,
        where,
        when,
        evidence,
        metric: c?.metric.key ?? '',
        geo: !!geo,
        history: labels.length > 0,
        relation: explicit.includes(id)
          ? '直接关联'
          : contextual.includes(id)
            ? '原文涉及'
            : finding?.possibleSubjects?.includes(id)
              ? '待核实的影响范围'
              : '上级范围可能相关',
      }
    })
    return { linked, others: targets.length - linked.length }
  }
}
