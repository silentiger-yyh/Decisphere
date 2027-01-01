import { ancestors, unique, fmt } from '../../core/model.ts'
import { claimDate, valueLabel, claimCheck } from '../../core/engine.ts'
import type { Snapshot } from '../application/project.ts'
import type { Finding } from '../../engines/cognition/relations.ts'
import type { Node, Link } from './graph.ts'

// One small, navigable cross-section. Left: comparable criteria. Center:
// shortlist and selected candidate. Right: shared concerns and counterevidence.
// Depth separates roles so changing the viewing angle reveals the links.
export function globalGraph(p: Snapshot, findings: Finding[], focus: string) {
  const a = p.decision.result
  const rows = a.visible.slice(0, 6)
  const chosen = a.rows.find(r => r.entity.id === focus)
  if (chosen && !rows.includes(chosen)) {
    if (rows.length === 6) rows.pop()
    rows.push(chosen)
  }
  const nodes: Node[] = [],
    edges: Link[] = []
  const layout = (column: number, i: number, total: number) => {
    const y = ((total - 1) / 2 - i) * Math.min(128, 445 / Math.max(total - 1, 1))
    return {
      x: column * 308,
      y: y - 39 * column,
      z: 97 * column - y * 0.15 + (column === 0 ? 38 * Math.cos((i * Math.PI) / 3) : 0),
    }
  }
  const description =
    '左侧为共同指标，中间为候选，右侧为待核线索。虚线代表推断、争议或待核读数。按当前顺序展示最多 6 个候选，可切换关注对象。'
  for (const [i, r] of rows.entries()) {
    nodes.push({
      ...layout(0, i, rows.length),
      id: r.entity.id,
      name: r.entity.name,
      central: r.entity.id === focus,
      kind: r.gate === '拦截' ? '风险' : '候选',
      info: r.verdict + (r.match === '—' ? '' : ' · ' + r.match + ' 分'),
      action: 'detail',
      target: r.entity.id,
      doc: '',
    })
  }
  const factors = a.metrics
    .map(metric => {
      const cells = rows.flatMap(r => {
        const cell = r.cells.find(c => c.metric.key === metric.key)
        return cell?.used.length ? [{ cell, row: r }] : []
      })
      return { metric, cells }
    })
    .filter(f => f.cells.length >= 2)
    .sort(
      (x, y) =>
        Number(y.metric.limit !== null) - Number(x.metric.limit !== null) ||
        y.metric.weight - x.metric.weight ||
        y.cells.length - x.cells.length,
    )
  const left = factors.slice(0, 6)
  for (const [i, { metric, cells }] of left.entries()) {
    const id = 'cross:' + metric.key
    const refs = cells.flatMap(({ cell, row }) =>
      cell.used.slice(0, 2).map(r => ({
        doc: r.doc.id,
        subject: row.entity.name,
        quote: r.claim.aiQuote || r.claim.quote || r.doc.text.slice(0, 220),
        date: claimDate(r.doc, r.claim),
        role: fmt(r.claim.value, 3) + r.claim.unit + ' · ' + claimCheck(r.doc, r.claim),
      })),
    )
    const subjects = cells.map(t => t.row.entity.id)
    const finding: Finding = {
      type: '跨资料关联',
      priority: 80,
      title: metric.label + ' · ' + cells.length + ' 个对象的观测对照',
      body:
        cells
          .map(({ row, cell }) => row.entity.name + ' ' + valueLabel(cell) + '（' + cell.flag + '）')
          .join('，') + '。',
      action: '每个对象展示至多两条引用。请核对条件和来源，冲突项不取平均。',
      anchors: refs,
      subjects,
      key: metric.key,
    }
    nodes.push({
      ...layout(-1, i, left.length),
      id,
      name: metric.label,
      kind: '指标',
      info: cells.length + ' 个对象有记录',
      action: 'link',
      target: finding.title,
      doc: '',
      finding,
    })
    for (const { cell, row } of cells)
      edges.push({ a: id, b: row.entity.id, label: valueLabel(cell), open: cell.flag !== '确定' })
  }
  const ancestorsByRow = rows.map(r => ({
    id: r.entity.id,
    ids: new Set(ancestors(r.entity, a.entities).map(e => e.id)),
  }))
  const related = findings
    .flatMap(f => {
      if (!f.anchors.length) return []
      const ids = ancestorsByRow
        .filter(t => f.subjects.some(id => t.ids.has(id)) || f.possibleSubjects?.includes(t.id))
        .map(t => t.id)
      if (!ids.length || (ids.length === 1 && f.priority < 80)) return []
      return [{ f, ids, score: f.priority + Math.min(3, ids.length) * 9 + (ids.includes(focus) ? 6 : 0) }]
    })
    .sort((x, y) => y.score - x.score)
  const right = related.slice(0, 6)
  for (const [i, { f, ids }] of right.entries()) {
    const id = 'clue:' + i
    nodes.push({
      ...layout(1, i, right.length),
      id,
      name: f.title,
      kind: ['冲突', '到期提醒', '门槛分析'].includes(f.type) ? '风险' : '关系',
      info: f.type + ' · ' + unique(f.anchors.map(t => t.doc)).length + ' 份资料',
      action: 'link',
      target: f.title,
      doc: '',
      finding: f,
    })
    for (const candidate of ids) edges.push({ a: candidate, b: id, label: f.type, open: true })
  }
  return {
    nodes,
    edges,
    description,
    missing:
      Math.max(0, a.rows.length - rows.length) +
      related.length -
      right.length +
      factors.length -
      left.length,
  }
}
