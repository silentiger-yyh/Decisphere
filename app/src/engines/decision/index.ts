import { strength } from './evidence.ts'
import { verificationPlan } from './verification.ts'
import {
  analyze,
  claimCheck,
  claimDate,
  bound,
  valueLabel,
  utilityFormula,
  measurementMethod,
  explain,
} from '../../core/engine.ts'
import type { Analysis, Cell } from '../../core/engine.ts'
import { tradeOff } from '../../core/ai-reason.ts'
import { day, fmt, unique } from '../../core/model.ts'
import type { State, Scenario, Level } from '../../core/model.ts'
import { discoverIndicators } from '../cognition/indicators.ts'
import { trialSensitivity } from './stability.ts'
import { cohort } from './cohort.ts'
import type { Scope } from './cohort.ts'
import { canonicalState } from '../../core/fields.ts'

export const ruleVersion = '2.6.0'
export type DecisionMode = '自动' | '核实' | '探索'
export type Choice = { mode?: DecisionMode; level?: Level; scenario?: Partial<Scenario>; date?: string }
function hasIncoming(a: Analysis) {
  return a.visible.some(r => r.cells.some(c => c.flag === '初判'))
}

export function decide(state: State, revision: number, choice: Choice = {}) {
  const s = canonicalState(state)
  const date = choice.scenario?.asOf || choice.date || day()
  const selected = choice.level || choice.scenario?.level || s.profile.level
  const base = { ...choice.scenario, level: selected, asOf: date }
  const official = analyze(s, base)
  const candidates = discoverIndicators(s, official)
  const cold = !official.weight
  const mode = choice.mode || '自动'
  // Exploratory evidence can widen the admissible observations. Household weights
  // and any explicit scenario (including weight zero) always remain authoritative.
  const custom = choice.scenario?.metrics !== undefined
  const scope: Scope =
    cold && !custom && mode !== '核实'
      ? cohort(s, official, candidates, selected)
      : { metrics: [], held: [] }
  const rules = scope.metrics.length
    ? [
        ...official.metrics.filter(m => m.limit !== null).map(m => ({ ...m, weight: 0 })),
        ...scope.metrics.filter(m => !official.metrics.some(g => g.key === m.key && g.limit !== null)),
      ]
    : official.metrics
  const alternate = mode === '核实' ? official : analyze(s, { ...base, metrics: rules, estimate: true })
  const estimate =
    mode === '探索' ||
    scope.metrics.length > 0 ||
    (mode === '自动' && !official.leader && hasIncoming(alternate))
  const result = estimate ? alternate : official
  const trial = scope.metrics.length > 0
  const basis = trial
    ? '探索试算'
    : custom
      ? estimate
        ? '情景初判'
        : '情景试算'
      : estimate
        ? '待核初判'
        : '核实结果'
  const sensitivity = trialSensitivity(result, scope)
  const segment = scope.comparison
  const local = segment?.kind === '局部'
  const frame = segment
    ? (local ? '仅局部对照，' : '全组探索，') +
      '有读数 ' +
      segment.covered +
      ' / ' +
      segment.total +
      ' 个对象。'
    : ''
  const waiting = cold && !custom && !trial && mode !== '核实'
  const question = waiting
    ? candidates
        .filter(c => !c.adopted && c.metric.levels.includes(selected) && c.hold)
        .sort((a, b) => b.subjects - a.subjects || b.origins - a.origins)[0]
    : undefined
  const reason = trial
    ? frame +
      (scope.metrics.length === 1
        ? '仅按「' + scope.metrics[0].label + '」作单项对照，不能代表综合适配度。'
        : '') +
      '用可比较的 ' +
      scope.metrics.length +
      ' 个指标等权试算。最好 100 分、最差 0 分，端点随比较集变化。未设为家庭偏好。' +
      (scope.metrics.some(m => m.key === 'quote') ? '挂牌价只反映报价，不能核验购置总成本。' : '') +
      (sensitivity?.text ?? '') +
      (sensitivity?.warning ?? '')
    : waiting
      ? '未设置评价权重，暂时没有可用于共同试算的指标。' +
        (question
          ? '「' + question.metric.label + '」' + question.hold + '。' + question.rule
          : '请补充可比较的观测或说明偏好。')
      : custom
        ? '使用情景中指定的权重、门槛和条件。' +
          (estimate ? '含原文可核对的待核读数。' : '未知项保留贡献区间。')
        : estimate
          ? '沿用家庭权重，加入能定位原文的待核实观测。实际门槛仍需本人确认。'
          : '仅采用已核实的读数。未知项保留 0 至满分的贡献范围。'
  const scopeWarning = !!result.leader && (result.contenders.length > 0 || result.tie)
  const lead = result.leader
  const certainty = !lead
    ? result.visible.length
      ? '暂时没有足够依据排序'
      : '没有这个层级的候选对象'
    : result.tie
      ? '下界并列，暂时分不出先后'
      : scopeWarning
        ? '区间重叠，补充资料可能改变顺序'
        : result.ready.length === 1
          ? '当前只有一个可排序对象'
          : local
            ? '只在有读数的局部对象中领先'
            : trial && scope.metrics.length === 1
              ? '仅作单项样本对照'
              : estimate
                ? '在上述试算条件下领先'
                : '现有可比范围内领先'
  const title = lead
    ? (local ? '局部对照 · ' : '') + (result.headline || lead.entity.name)
    : result.visible.some(r => r.blocked.length)
      ? '先核对家庭硬限制'
      : result.visible.length
        ? '先补齐关键依据'
        : '从一份资料开始'
  const next = result.tasks.find(t => t.mayChange) || result.tasks[0]
  const verify = result.visible
    .flatMap(r => r.cells.filter(c => c.flag === '初判').map(c => ({ r, c })))
    .sort(
      (a, b) =>
        Number(b.c.metric.limit !== null) - Number(a.c.metric.limit !== null) || b.c.weight - a.c.weight,
    )
  const pending = verify.find(t => t.r === lead) ?? verify[0]
  const checks = verificationPlan(result, verify)
  const first = checks[0]
  const action = first
    ? first.tag + ' · ' + first.r.entity.name + '的' + first.c.metric.label + '。' + first.explain
    : pending
      ? '先核实' + pending.r.entity.name + '的' + pending.c.metric.label + ' ' + valueLabel(pending.c)
      : next
        ? next.action + ' · ' + next.r.entity.name + '的' + next.c.metric.label
        : result.visible[0]?.blocked.length
          ? '查看拦截原因，模拟放宽条件后的变化。'
          : lead
            ? '检查领先项的单一来源和反例。'
            : question
              ? question.question
              : '补充明确对象、日期和数值的资料，或在认知探索中查看线索。'
  return {
    revision,
    ruleVersion,
    date,
    level: selected,
    mode,
    official,
    alternate,
    result,
    candidates,
    scope,
    sensitivity,
    estimate,
    trial,
    basis,
    reason,
    certainty,
    title,
    action,
    next,
    pending,
    verify,
    checks,
    rationale: lead ? explain(lead) : reason,
    comparison: tradeOff(result),
  }
}
export type Decision = ReturnType<typeof decide>
export function provenance(c: Cell, offset = 0, limit = Infinity) {
  return c.refs.slice(offset, offset + limit).map(r => ({
    doc: r.doc.id,
    subject: r.doc.title,
    source: r.doc.source,
    date: claimDate(r.doc, r.claim),
    role: r.skip || (r.claim.frequency ? '样本占比' : r.claim.samples ? '中位数' : '读数'),
    check: claimCheck(r.doc, r.claim),
    quote: r.claim.aiQuote || r.claim.quote || r.doc.text.slice(0, 250),
    chain: r.origin,
    value: fmt(r.claim.value, 3) + r.claim.unit,
    method: measurementMethod(r.claim),
  }))
}
export function auditCell(c: Cell) {
  return {
    key: c.metric.key,
    label: c.metric.label,
    weight: fmt(c.weight * 100) + '%',
    flag: c.flag,
    gate: c.gate,
    limit: bound(c.metric),
    value: valueLabel(c),
    reason: c.reason,
    points: c.score === null ? '0–' + fmt(c.hi) : fmt(c.lo),
    formula:
      c.score === null
        ? '未知项不打单点分。本项最多可贡献 ' + fmt(c.hi) + ' 分。'
        : '单项按 ' +
          utilityFormula(c.metric, c.val!) +
          ' 计算，限在 0–100 分。' +
          fmt(c.score, 2) +
          ' × ' +
          fmt(c.weight * 100, 2) +
          '% = ' +
          fmt(c.lo, 2) +
          ' 分。',
    evidence: strength(c).text,
    total: c.refs.length,
    references: provenance(c, 0, 4),
  }
}
export function dependence(d: Decision, id: string, cap = 10) {
  const a = d.result,
    row = a.rows.find(r => r.entity.id === id)
  if (!row) return []
  const risks = new Map<string, { weight: number; docs: string[]; labels: Set<string>; title: string }>()
  for (const c of row.cells) {
    if (c.score === null) continue
    for (const ref of c.used) {
      if (c.flag === '确定' && claimCheck(ref.doc, ref.claim) !== '已核实') continue
      const r = risks.get(ref.origin) ?? {
        weight: 0,
        docs: [],
        labels: new Set<string>(),
        title: ref.doc.title,
      }
      if (!r.labels.has(c.metric.label)) r.weight += c.weight + (c.metric.limit !== null ? 1 : 0)
      r.docs.push(ref.doc.id)
      r.labels.add(c.metric.label)
      risks.set(ref.origin, r)
    }
  }
  return [...risks.entries()]
    .sort(([, x], [, y]) => y.weight - x.weight)
    .slice(0, cap)
    .map(([origin, v]) => {
      const next = analyze(a.source, { ...a.params, muted: unique([...(a.params?.muted || []), origin]) })
      const after = next.rows.find(r => r.entity.id === id)!
      return {
        origin,
        doc: v.docs[0],
        count: a.members.get(origin)?.length || 1,
        title: v.title,
        metrics: [...v.labels].join('、'),
        before: row.match,
        after: after.match,
        gate: after.gate,
        changed: next.firstKey !== a.firstKey,
        headline: next.headline || '暂无可排序对象',
      }
    })
}
