import { strength } from './evidence.ts'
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
import type { State, Metric, Scenario, Level } from '../../core/model.ts'
import { discoverIndicators } from '../cognition/indicators.ts'
import type { Candidate } from '../cognition/indicators.ts'

export const ruleVersion = '2.0.0'
export type DecisionMode = '自动' | '核实' | '探索'
export type Choice = { mode?: DecisionMode; level?: Level; scenario?: Partial<Scenario>; date?: string }
type Scope = { metrics: Metric[]; held: { key: string; reason: string }[] }

// Select a comparable cohort. A second metric needs >=2 common subjects with
// an already selected metric. A disconnected mini-market cannot alter this trial.
function cohort(s: State, base: Analysis, candidates: Candidate[], level: Level): Scope {
  const options = candidates.filter(c => c.trial && c.metric.levels.includes(level)).slice(0, 45)
  const subjects = base.visible.filter(r => !r.paused).map(r => r.entity)
  const trial = analyze(s, { estimate: true, level, asOf: base.asOf, metrics: [] })
  const pool = options
    .map(c => ({
      metric: c.metric,
      ids: new Set(subjects.filter(e => trial.examine(e, c.metric).val !== null).map(e => e.id)),
    }))
    .filter(p => p.ids.size >= 2)
  if (!pool.length) return { metrics: [], held: [] }
  const overlap = (a: Set<string>, b: Set<string>) => {
    let count = 0
    for (const id of a) if (b.has(id)) count++
    return count
  }
  const score = pool.map(p =>
    pool.reduce((sum, q) => {
      const n = overlap(p.ids, q.ids)
      return sum + (n >= 2 ? 1 + Math.log2(n) : 0)
    }, 0),
  )
  const main = pool[score.indexOf(Math.max(...score))]
  const metrics = pool
    .filter(p => overlap(p.ids, main.ids) >= 2)
    .slice(0, 12)
    .map(p => ({ ...p.metric, weight: 1 }))
  const held = options
    .filter(x => !metrics.some(m => m.key === x.metric.key))
    .map(c => ({ key: c.metric.key, reason: '与本组对象重叠不足，或超出本次 12 项试算范围' }))
  return { metrics, held }
}

function hasIncoming(a: Analysis) {
  return a.visible.some(r => r.cells.some(c => c.flag === '初判'))
}

export function decide(s: State, revision: number, choice: Choice = {}) {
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
  const scope =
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
  const reason = trial
    ? '用可比较的 ' +
      scope.metrics.length +
      ' 个指标等权试算。每项只在当前样本内比较，最好值为 100 分、最差值为 0 分。还未设为家庭偏好。'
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
          : estimate
            ? '在上述试算条件下领先'
            : '现有可比范围内领先'
  const title = lead
    ? result.headline || lead.entity.name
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
  const action = pending
    ? '先核实' + pending.r.entity.name + '的' + pending.c.metric.label + ' ' + valueLabel(pending.c)
    : next
      ? next.action + ' · ' + next.r.entity.name + '的' + next.c.metric.label
      : result.visible[0]?.blocked.length
        ? '查看拦截原因，模拟放宽条件后的变化。'
        : lead
          ? '检查领先项的单一来源和反例。'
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
