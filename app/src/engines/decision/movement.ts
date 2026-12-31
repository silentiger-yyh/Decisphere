import { analyze, valueLabel } from '../../core/engine.ts'
import type { Analysis, Row } from '../../core/engine.ts'
import type { Decision } from './index.ts'
import { changesBetween } from '../../core/ai-reason.ts'
import { fmt } from '../../core/model.ts'

function cause(from: Row, to: Row) {
  const previous = new Map(from.cells.map(c => [c.metric.key, c]))
  const changes = to.cells.flatMap(c => {
    const a = previous.get(c.metric.key)
    previous.delete(c.metric.key)
    if (!a) return [c.metric.label + ' 新纳入']
    const name = c.metric.label
    if (a.val !== c.val || a.flag !== c.flag)
      return [
        name +
          ' ' +
          valueLabel(a) +
          ' → ' +
          valueLabel(c) +
          (a.val === c.val ? '（' + a.flag + ' → ' + c.flag + '）' : ''),
      ]
    if (a.gate !== c.gate || a.metric.limit !== c.metric.limit) return [name + ' 门槛调整']
    if (Math.abs(a.weight - c.weight) > 0.0001)
      return [name + ' 占比 ' + fmt(a.weight * 100) + '% → ' + fmt(c.weight * 100) + '%']
    if (Math.abs(a.lo - c.lo) > 0.0001) return [name + ' 分值边界调整']
    return []
  })
  for (const old of previous.values()) changes.push(old.metric.label + ' 退出')
  return changes
}
function step(label: string, from: Analysis, to: Analysis) {
  const change = changesBetween(from, to)
  const byId = new Map(to.visible.map(r => [r.entity.id, r]))
  const removed = from.visible.filter(r => !byId.has(r.entity.id))
  const transitions = change.changes
    .map(({ old, row }) => {
      const notes = cause(old, row)
      const desc =
        old.gate !== row.gate
          ? old.gate + ' → ' + row.gate
          : old.match !== row.match
            ? old.match + ' → ' + row.match
            : old.rank !== row.rank
              ? '名次 ' + (old.rank || '—') + ' → ' + (row.rank || '—')
              : '分数未变'
      return {
        id: row.entity.id,
        name: row.entity.name,
        desc,
        why: notes.slice(0, 3).join('，') || '同组其他对象有变化',
        priority:
          Number(old.gate !== row.gate) * 4 +
          Number(old.rank === 1 || row.rank === 1) * 2 +
          Number(notes.length > 0),
      }
    })
    .sort((a, b) => b.priority - a.priority)
  if (!transitions.length && !change.leaderChanged && !removed.length && !change.count && !change.revised)
    return []
  const summary = [
    change.leaderChanged ? '领先项 ' + (from.headline || '暂无') + ' → ' + (to.headline || '暂无') : '',
    change.count ? '新增 ' + change.count + ' 个候选' : '',
    removed.length ? '移出 ' + removed.length + ' 个候选' : '',
    change.changes.length ? change.changes.length + ' 个候选的读数、分数或名次有变' : '',
    change.revised ? '规则有变化' : '',
  ]
    .filter(Boolean)
    .join('，')
  return [{ label, summary, examples: transitions.slice(0, 3) }]
}

// Sequential counterfactuals. Hold later inputs fixed at their former values until
// their turn. The order is stated because interaction effects are path dependent.
export function movement(previous: Decision, current: Decision) {
  const a = previous.result,
    b = current.result
  if (a.level !== b.level)
    return { note: '比较层级从' + a.level + '切换到' + b.level + '，不直接比较不同层级的分值。', steps: [] }
  const frozen = { ...a.params, level: a.level, metrics: a.metrics, asOf: b.asOf }
  const elapsed = a.asOf === b.asOf ? a : analyze(a.source, frozen)
  const changed = analyze(b.source, frozen)
  const criteria =
    !!a.params?.estimate === !!b.params?.estimate
      ? b
      : analyze(b.source, {
          ...b.params,
          level: b.level,
          asOf: b.asOf,
          metrics: b.metrics,
          estimate: a.params?.estimate,
        })
  const rules =
    previous.trial && current.trial
      ? '样本范围与试算锚点'
      : previous.trial !== current.trial
        ? '家庭规则与试算口径'
        : '家庭规则'
  const steps = [
    ...(elapsed === a ? [] : step('日期与有效期', a, elapsed)),
    ...step('资料与对象', elapsed, changed),
    ...step(rules, changed, criteria),
    ...(criteria === b ? [] : step('核实与初判口径', criteria, b)),
  ]
  const note = steps.length
    ? '依次替换日期、资料与对象、评分规则、核实口径。每一步只改一组条件，同时变化时归因受顺序影响。'
    : '相较上一版，未发现分值、硬门槛或次序变化。'
  return { note, steps }
}
