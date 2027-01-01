import { analyze, bound, valueLabel } from './engine.ts'
import type { Analysis, Row, Cell } from './engine.ts'
import { fmt } from './model.ts'

// Pairwise differences and threshold changes are recalculated with the same evidence and utility curves.
export function tradeOff(a: Analysis) {
  const left = a.leader
  if (!left) return
  const right =
    a.ready.find(r => r !== left) ??
    a.visible.find(r => r !== left && r.gate === '待核') ??
    a.visible.find(r => r !== left)
  if (!right) return
  const diffs = left.cells
    .flatMap(c => {
      const other = right.cells.find(k => k.metric.key === c.metric.key)
      if (c.val === null || !other || other.val === null || c.val === other.val) return []
      return [{ c, other, change: c.val - other.val, delta: c.lo - other.lo }]
    })
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))
  const plus = diffs.find(x => x.delta > 0)
  const minus = diffs.find(x => x.delta < 0)
  const explain = (x: (typeof diffs)[number]) => {
    const metric = x.c.metric
    const desc = metric.label + (x.change > 0 ? '多' : '少') + fmt(Math.abs(x.change), 3) + metric.unit
    if (!x.c.weight && metric.limit !== null) return desc + '（只核门槛，不计分）'
    return desc + '（' + (x.delta > 0 ? '+' : '−') + fmt(Math.abs(x.delta)) + ' 分）'
  }
  const primary = plus || minus
  const second = plus && minus ? minus : diffs.find(t => t !== primary && Math.abs(t.delta) > 0.000001)
  const gate = diffs.find(t => t.c.metric.limit !== null && !t.c.weight && t.c.gate !== t.other.gate)
  const detail = [primary, second, gate].flatMap(d => (d ? [explain(d)] : []))
  const text = detail.length
    ? '相比' + right.entity.name + '，' + left.entity.name + '的' + detail.join('，') + '。'
    : ''
  return { left, right, plus, minus, text }
}
export function thresholdTest(a: Analysis) {
  const blocked = a.visible.find(r => r.blocked.length === 1 && r.blocked[0].val !== null)
  if (!blocked) return
  const c = blocked.blocked[0],
    value = c.val!,
    m = c.metric
  if (m.limit === null) return
  const metrics = a.metrics.map(v => (v.key === m.key ? { ...v, limit: value } : v))
  const after = analyze(a.source, { ...a.params, level: a.level, asOf: a.asOf, metrics })
  const next = after.rows.find(r => r.entity.id === blocked.entity.id)!
  const candidate = blocked.entity.name
  const delta = fmt(Math.abs(m.limit - value), 3) + m.unit
  const condition = (m.ideal < m.worst ? '上限增加' : '下限降低') + delta
  const lead = after.tie ? '多项并列' : after.leader?.entity.name
  const conclusion =
    next.gate === '待核'
      ? candidate + ' 仍有其他门槛需要核实。'
      : next.verdict !== '可比较'
        ? candidate + ' 可通过门槛，但数据不足以排序。'
        : candidate +
          ' 将通过门槛。' +
          (after.tie
            ? '按下界有多项并列。'
            : lead
              ? '按下界暂时领先的' + (a.firstKey === after.firstKey ? '仍是' : '变为') + ' ' + lead + '。'
              : '')
  return {
    candidate,
    c,
    after,
    next,
    question: '如果' + m.label + condition + '会怎样？',
    explanation:
      '只把「' +
      m.label +
      '」从 ' +
      bound(m) +
      ' 调整到 ' +
      valueLabel(c) +
      '，其他条件不变。' +
      conclusion,
  }
}
export function changesBetween(before: Analysis, after: Analysis) {
  const prior = new Map(before.visible.map(r => [r.entity.id, r]))
  const revised =
    JSON.stringify(before.metrics.map(m => [m.key, m.weight, m.limit, m.ideal, m.worst, m.half]).sort()) !==
    JSON.stringify(after.metrics.map(m => [m.key, m.weight, m.limit, m.ideal, m.worst, m.half]).sort())
  const changes: { row: Row; old: Row; changed: Cell[] }[] = []
  let count = 0
  for (const row of after.visible) {
    const old = prior.get(row.entity.id)
    if (!old) {
      count++
      continue
    }
    const changed = row.cells.filter(c => {
      const last = old.cells.find(x => x.metric.key === c.metric.key)
      return !last || c.val !== last.val || c.flag !== last.flag || c.gate !== last.gate
    })
    if (changed.length || row.match !== old.match || row.gate !== old.gate || row.rank !== old.rank)
      changes.push({ row, old, changed })
  }
  return { revised, count, changes, leaderChanged: after.firstKey !== before.firstKey }
}
