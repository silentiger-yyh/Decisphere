import { policy } from '../../engines/cognition/hypotheses/calibration.ts'
import { source } from '../../engines/cognition/hypotheses/observations.ts'
import type { Overlap, OverlapRow } from '../../engines/cognition/hypotheses/overlap.ts'
import type { Decision } from '../../engines/decision/index.ts'
import type { Card, Example } from './hypothesis-cards.ts'
import { pct } from './hypothesis-cards.ts'

const show = (value: number) => String(Number(value.toPrecision(12)))
function operation(t: Overlap) {
  const { mode, value, left } = t.plan
  return mode === '倍数'
    ? ' × ' + show(value)
    : (value < 0 ? ' − ' : ' + ') + show(Math.abs(value)) + left.metric.unit
}
export function overlapCard(t: Overlap): Card {
  const { left, right } = t.plan
  const n = t.test.rows.length
  const a = t.initial,
    b = t.test
  const expression = left.metric.label + operation(t)
  return {
    key: t.plan.key,
    title: right.metric.label + ' 能由 ' + expression + ' 复算吗？',
    kind: '读数重叠',
    state: t.withhold ? '待查线索' : t.status === '留出偏离' ? '未通过' : '证据不足',
    summary:
      '发现组 ' +
      a.yes +
      ' / ' +
      a.rows.length +
      ' 符合，留出组 ' +
      b.yes +
      ' / ' +
      n +
      ' 符合。' +
      (t.withhold ? '可能重复计入同一个量。' : '仅提示核查，不改变计权。'),
    reason:
      t.status +
      '。' +
      (t.withhold ? '暂停自动重复计权，用户明确选定的权重保留。' : '发现组的模式尚无充分对照。'),
    lead: '仅从发现组学习差值或正比例的中位数，选择精确命中更多的一种。锁定后逐项对照留出读数。',
    metric: '数值重叠检查',
    change: t.status,
    positive: b.yes,
    negative: n - b.yes,
    warning:
      (left.document ? '仅能定位到同一篇资料。' : '') +
      '相似的定义、填表规则或实际观测都可能产生这种现象。优先核查偏离的原文，再另找来源。不能由此判断真伪。',
    rank: t.withhold ? 0 : 4,
    scoreable: false,
    adjusted: null,
    unadjusted: null,
    method:
      '两组各需至少 ' +
      policy.minTest +
      ' 对同日读数。每组符合占比和较少一列的同时观测占比均需至少 ' +
      pct(policy.minAgreement) +
      '，且符合的读数中两列各有至少 ' +
      policy.perBand +
      ' 种读数。只容许浮点运算舍入。',
    proof:
      '留出组两栏同时可比 ' +
      n +
      ' 个，只有「' +
      left.metric.label +
      '」' +
      b.gaps.left +
      ' 个，只有「' +
      right.metric.label +
      '」' +
      b.gaps.right +
      ' 个，时点或来源不符 ' +
      b.gaps.unaligned +
      ' 个，两栏均缺 ' +
      b.gaps.neither +
      ' 个。重叠检查仅作防重提醒，不计入显著性检验或通过项。',
  }
}
export function overlapExamples(t: Overlap, evidence: string) {
  const rows = (evidence === '发现组' || (evidence === '重点' && !t.test.rows.length) ? t.initial : t.test)
    .rows
  if (evidence === '反例') return rows.filter(row => !row.matches)
  if (evidence === '支持') return rows.filter(row => row.matches)
  if (evidence === '重点')
    return [...rows.filter(r => !r.matches).slice(0, 2), ...rows.filter(r => r.matches).slice(0, 2)]
  return rows
}
export function overlapCase(d: Decision, t: Overlap, row: OverlapRow): Example {
  const name = d.official.entities.get(row.unit.subject)?.name ?? row.x.ref.doc.title
  const role = row.matches ? '符合算式' : '反例'
  const unit = t.plan.left.metric.unit
  return {
    name,
    role,
    detail:
      (row.unit.test ? '留出组' : '发现组') +
      ' · ' +
      show(row.x.value) +
      unit +
      operation(t) +
      '，复算为 ' +
      (row.predicted === null ? '超出数值范围' : show(row.predicted) + unit) +
      '，原值 ' +
      show(row.y.value) +
      unit +
      '。',
    refs: [row.x, row.y].map(p => source(p, name, role)),
  }
}
