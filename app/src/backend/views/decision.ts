import { checkCard, firstChecks, smallLead } from './verification.ts'
import { profileChart } from './profile-chart.ts'
import { z } from 'zod'
import { branches } from '../../core/robustness.ts'
import { movement } from '../../engines/decision/movement.ts'
import { evidenceReport } from '../../engines/decision/evidence.ts'
import { fmt, levels, ancestors } from '../../core/model.ts'
import type { Metric } from '../../core/model.ts'
import { explain, valueLabel, crossover, differences, bound } from '../../core/engine.ts'
import { reasonInactive } from '../../core/engine.ts'
import type { Row } from '../../core/engine.ts'
import { changesBetween, thresholdTest } from '../../core/ai-reason.ts'
import { decide, dependence, auditCell, provenance } from '../../engines/decision/index.ts'
import type { Decision } from '../../engines/decision/index.ts'
import { scenario } from '../application/edit.ts'
import { LocalError } from '../persistence/storage.ts'
import type { Snapshot } from '../application/project.ts'

const select = z.object({
  mode: z.enum(['自动', '探索', '核实']).default('自动'),
  level: z.enum(levels).optional(),
  scenario: z.unknown().optional(),
})
export function resultFor(p: Snapshot, raw: unknown) {
  const { mode, level, scenario: trial } = select.parse(raw)
  return !trial && !level && mode === '自动'
    ? p.decision
    : decide(p.s, p.rev, { mode, level, scenario: trial ? scenario(p, trial) : undefined, date: p.date })
}
export function displayRow(r: Row, d: Decision) {
  const a = d.result
  const place = ancestors(r.entity, a.entities)
    .slice(1, 3)
    .reverse()
    .map(t => t.name)
  const critical = r.blocked[0] || r.pending[0] || r.gaps[0] || r.pros[0]
  const amount = r.cells.find(c => c.metric.key === 'cost')
  const scope = place.length ? place.at(-1) : r.entity.kind
  const hint = r.blocked[0]
    ? critical.metric.label + ' ' + valueLabel(critical) + '，要求 ' + bound(critical.metric)
    : r.gaps.length
      ? critical.metric.label + ' · ' + critical.flag
      : critical
        ? critical.metric.label + '贡献 ' + fmt(critical.lo) + ' 分'
        : '还缺评价依据'
  return {
    id: r.entity.id,
    name: r.entity.name,
    scope,
    status: r.entity.status,
    score: r.match,
    lo: r.lo,
    hi: r.hi,
    rank: r.rank ? String(r.rank).padStart(2, '0') : '—',
    gate: r.gate,
    verdict: r.verdict,
    amount: amount ? valueLabel(amount) : '—',
    signal: r.signal,
    summary: explain(r),
    hint,
    coverage: fmt(r.firm, 0) + '% 已核实',
    origins: r.origins,
    color: r.gate === '拦截' ? 'rust' : r.gate === '待核' || r.gaps.length ? 'gold' : 'jade',
  }
}
// Keep the scope and the scale attached to the score. A sample endpoint
// is easy to misread as a personal recommendation on a small display.
export function scorePresentation(d: Decision) {
  const result = d.result,
    single = d.trial && d.scope.metrics.length === 1
  const cost = result.metrics.find(m => m.key === 'cost')
  const basis =
    cost ?? result.metrics.find(m => m.key === 'quote') ?? (single ? d.scope.metrics[0] : undefined)
  const gates = result.metrics.some(m => m.limit !== null)
  const blocked = result.visible.filter(r => r.gate === '拦截').length
  const pending = result.visible.filter(r => r.gate === '待核').length
  return {
    scoreLabel: single ? '单项分' : d.trial ? '试算分' : '匹配分',
    caption: single
      ? '单项读数  ·  样本内位置'
      : d.trial
        ? '试算分项  ·  样本内位置'
        : '主要分项  ·  偏好符合度',
    note: single
      ? '仅比较「' +
        d.scope.metrics[0].label +
        '」。100 分表示这组样本在该项的有利端点，不能据此判断整体适合度。'
      : '',
    key: basis?.key,
    valueLabel: cost
      ? '总成本'
      : basis?.key === 'quote'
        ? '挂牌价'
        : basis
          ? basis.label.length > 6
            ? '单项读数'
            : basis.label
          : '总成本',
    gateText: gates ? pending + ' 个门槛待核   ·   ' + blocked + ' 个未过门槛' : '未设硬门槛',
    blocked,
    pending,
  }
}

export function overview(p: Snapshot, d: Decision, offset = 0, prior?: Decision) {
  const a = d.result,
    lead = a.leader,
    next = d.next,
    verify = d.pending
  const presentation = scorePresentation(d)
  const chart = profileChart(d)
  const rows = a.visible.slice(offset, offset + 12).map(r => {
    const primary = r.cells.find(c => c.metric.key === presentation.key)
    return { ...displayRow(r, d), comparisonValue: primary ? valueLabel(primary) : '—' }
  })
  const todo = firstChecks(d).map(t => checkCard(t, p))
  const previous = prior?.result
  const change = previous ? changesBetween(previous, a) : undefined
  const delta = change
    ? change.leaderChanged
      ? '领先项从 ' + (previous?.headline || '暂无') + ' 变为 ' + (a.headline || '暂无')
      : change.changes.length
        ? change.changes[0].row.entity.name +
          ' · ' +
          change.changes[0].old.match +
          ' → ' +
          change.changes[0].row.match +
          (change.changes[0].changed.length
            ? '，' + change.changes[0].changed[0].metric.label + '有变化'
            : '')
        : '本次更新未改变排序'
    : ''
  const confidence = lead
    ? lead.cells.filter(c => c.val !== null).length + ' / ' + lead.cells.length + ' 项有值'
    : ''
  const quote = lead?.pros[0] || lead?.cells.find(c => c.used.length)
  const label = lead
    ? a.tie
      ? '下界并列'
      : d.estimate
        ? d.scope.comparison?.kind === '局部'
          ? '仅在局部样本中领先'
          : d.trial && d.scope.metrics.length === 1
            ? '单项样本对照'
            : '探索中暂列第一'
        : '当前优先比较'
    : !p.s.docs.length
      ? '开始你的判断'
      : '还需补充依据'
  const target =
    lead?.entity.id || verify?.r.entity.id || next?.r.entity.id || a.visible[0]?.entity.id || ''
  const trade = d.comparison
  const gains = trade
    ? [trade.plus, trade.minus].flatMap(t => {
        if (!t) return []
        const m = t.c.metric
        const label = m.commute ? m.member + '去' + m.place : m.label
        return [
          label +
            (t.change > 0 ? '多' : '少') +
            ' ' +
            fmt(Math.abs(t.change), 2) +
            ' ' +
            m.unit +
            '（' +
            (t.delta >= 0 ? '+' : '−') +
            fmt(Math.abs(t.delta)) +
            ' 分）',
        ]
      })
    : []
  const expl = lead
    ? trade && gains.length
      ? '与' + trade.right.entity.name + '相比，' + gains.join('，') + '。'
      : d.rationale
    : d.action
  return {
    basis: d.basis,
    reason: d.reason,
    certainty: d.certainty,
    mode: d.mode,
    level: d.level,
    levels,
    revision: p.rev,
    version: d.ruleVersion,
    comparisonScope: d.scope.comparison,
    sensitivity: d.sensitivity,
    headline: d.title,
    heroLabel: label,
    scoreLabel: presentation.scoreLabel,
    valueLabel: presentation.valueLabel,
    scoreNote: lead ? presentation.note : '',
    chart: chart && { ...chart, caption: presentation.caption },
    advantages: gains,
    against: trade?.right.entity.name ?? '',
    brief: trade && gains.length ? '与 ' + trade.right.entity.name + ' 相比' : expl,
    heroId: target,
    heroScore: lead?.match || '—',
    confidence,
    explanation: smallLead(a) + expl,
    action: d.action,
    support: quote?.used[0]?.doc.id || '',
    empty: !p.s.docs.length,
    offset,
    total: a.visible.length,
    next: offset + rows.length < a.visible.length ? offset + rows.length : -1,
    prev: offset ? Math.max(offset - 12, 0) : -1,
    rows,
    todo,
    metrics: a.metrics.length,
    blocked: presentation.blocked,
    comparable: a.ready.length,
    pending: presentation.pending,
    docs: p.s.docs.length,
    active: p.active.length,
    candidates: d.candidates.filter(c => !c.adopted).length,
    chains: p.chains,
    summary:
      a.visible.length +
      ' 个' +
      d.level +
      '   ·   ' +
      a.ready.length +
      ' 个可比   ·   ' +
      presentation.gateText,
    info:
      p.active.length + ' 份有效资料   /   ' + p.chains + ' 条来源链   /   ' + a.metrics.length + ' 项规则',
    attribution: prior ? movement(prior, d) : undefined,
    delta,
    final: p.s.profile.finalNote,
    decided: a.entities.get(p.s.profile.decided)?.name || '',
  }
}
export function detail(p: Snapshot, d: Decision, id: string) {
  const a = d.result,
    r = a.rows.find(t => t.entity.id === id)
  if (!r) throw new LocalError('找不到这个候选对象，请重新选择。')
  const other = a.ready.find(x => x.entity.id !== id)
  const shifts = other
    ? crossover(r, other)
        .slice(0, 3)
        .map(
          x =>
            x.metric.label +
            '权重由 ' +
            fmt(x.current * 100) +
            '% 调至 ' +
            fmt(x.share * 100, 2) +
            '% 时两者同分，继续增加更有利于' +
            x.winner +
            '。',
        )
    : []
  const diffs = other
    ? differences(r, other)
        .filter(x => x.a.val !== null && x.b.val !== null && x.a.weight > 0)
        .slice(0, 4)
        .map(x => ({
          metric: x.a.metric.label,
          left: valueLabel(x.a),
          right: valueLabel(x.b),
          points: (x.lo > 0 ? '+' : '') + fmt(x.lo, 2),
        }))
    : []
  return {
    ...displayRow(r, d),
    audit: evidenceReport(r),
    basis: d.basis,
    rule: d.reason,
    certainty: d.certainty,
    version: d.ruleVersion,
    comparisonScope: d.scope.comparison,
    sensitivity: d.sensitivity,
    rev: p.rev,
    terms: '综合分 = 各项单项分 × 归一化权重后相加。门槛单独拦截，按区间下界排序。',
    cells: r.cells.map(c => ({
      ...auditCell(c),
      canMeasure: p.s.profile.level === a.level && p.s.profile.metrics.some(m => m.key === c.metric.key),
      inspiration: c.metric.inspiration?.anchors.map(ref => {
        const doc = p.lookup.get(ref.doc)
        const status = !doc
          ? '已移除'
          : reasonInactive(doc, d.date) ||
            (!doc.text.includes(ref.quote) || doc.date !== ref.date ? '原件已变化' : '提出指标的依据')
        return { doc: doc?.id ?? '', caption: status + ' · ' + (doc?.title ?? ref.role) }
      }),
      branches:
        c.flag === '冲突'
          ? branches(p.s, a, r, c).map(
              b =>
                '若 ' +
                fmt(b.value, 3) +
                c.metric.unit +
                ' 属实，' +
                b.next.verdict +
                '，匹配分 ' +
                b.next.match +
                '，领先项 ' +
                (b.headline || '暂无') +
                (b.shared ? '。涉及上级共享观测' : ''),
            )
          : [],
    })),
    other: other?.entity.name || '',
    diffs,
    shifts,
    risks: dependence(d, id),
  }
}
export function references(d: Decision, raw: unknown) {
  const { id, key, offset } = z
    .object({ id: z.string(), key: z.string(), offset: z.number().int().nonnegative().default(0) })
    .parse(raw)
  const c = d.result.rows.find(x => x.entity.id === id)?.cells.find(x => x.metric.key === key)
  if (!c) throw new LocalError('找不到关联的读数。请刷新页面。')
  return {
    label: c.metric.label,
    rows: provenance(c, offset, 20),
    total: c.refs.length,
    prev: offset ? Math.max(0, offset - 20) : -1,
    next: offset + 20 < c.refs.length ? offset + 20 : -1,
  }
}
export function field(m: Metric) {
  return {
    ...m,
    half: m.half ?? '',
    lat: m.point?.lat ?? '',
    lon: m.point?.lon ?? '',
    limit: m.limit ?? '',
    bound: bound(m),
    usage: m.enabled ? (m.weight ? m.weight + ' 权重' : m.limit !== null ? '仅门槛' : '未参与') : '已停用',
    anchors:
      (m.routeLabel ? m.routeLabel + '   ·   ' : '') +
      '满分 ' +
      m.ideal +
      m.unit +
      '   /   零分 ' +
      m.worst +
      m.unit,
    direction: m.ideal < m.worst ? '越低越好' : '越高越好',
  }
}
export function household(p: Snapshot) {
  const f = p.s.profile
  const rows = p.decision.result.rows.map(r => ({ id: r.entity.id, name: r.entity.name }))
  const members = f.metrics.filter(m => m.commute && m.enabled)
  const sum = members.reduce((n, m) => n + m.weight, 0)
  return {
    title: f.title,
    city: f.city,
    level: f.level,
    goals: f.goals,
    levels,
    rows,
    decided: f.decided,
    finalNote: f.finalNote,
    ignored: f.ignored.map(id => ({
      id,
      name: p.s.docs.flatMap(d => d.claims).find(c => c.key === id)?.label || id,
    })),
    criteria: f.metrics.map(m => ({
      ...field(m),
      share: m.commute && sum && m.enabled ? '通勤内占 ' + fmt((m.weight * 100) / sum, 0) + '%' : '',
    })),
  }
}
export function experimentView(p: Snapshot, args: unknown) {
  const input = z
    .object({ scenario: z.unknown().optional(), mode: z.enum(['自动', '核实', '探索']).default('自动') })
    .parse(args)
  const before = resultFor(p, { mode: input.mode })
  const sc = input.scenario ? scenario(p, input.scenario) : undefined
  const after = sc ? decide(p.s, p.rev, { mode: input.mode, scenario: sc, date: p.date }) : before
  const a = after.result
  const threshold = thresholdTest(a)
  const prior = new Map(before.result.rows.map(r => [r.entity.id, r]))
  const changes = changesBetween(before.result, a)
  const list = a.visible.slice(0, 80).map(r => {
    const old = prior.get(r.entity.id)
    return {
      ...displayRow(r, after),
      before: old?.match || '—',
      beforeGate: old?.gate || '—',
      change: !old
        ? '新纳入'
        : r.gate !== old.gate
          ? old.gate + ' → ' + r.gate
          : r.rank !== old.rank
            ? '排名 ' + (old.rank || '—') + ' → ' + (r.rank || '—')
            : r.lo === old.lo
              ? '无变化'
              : (r.lo > old.lo ? '+' : '') + fmt(r.lo - old.lo, 2) + ' 分',
      cells: r.cells.map(c => ({
        label: c.metric.label,
        value: valueLabel(c),
        gate: c.gate,
        score: fmt(c.lo, 2),
      })),
    }
  })
  return {
    name: sc?.name || '',
    id: sc?.id || '',
    level: after.level,
    basis: after.basis,
    summary: after.reason,
    rows: list,
    hasTrial: !!sc,
    date: sc?.asOf || '',
    paused: sc?.includePaused || false,
    before: before.result.headline || '证据待补',
    after: a.headline || '证据待补',
    changed: changes.leaderChanged,
    explanation: overview(p, after).explanation,
    threshold: threshold?.question || '',
    effect: threshold?.explanation || '',
    metrics: (sc
      ? sc.metrics.filter(
          m =>
            m.enabled &&
            m.levels.includes(after.level) &&
            (m.weight || m.limit !== null || before.result.metrics.some(x => x.key === m.key)),
        )
      : a.metrics
    ).map(field),
    saved: p.s.scenarios.map(v => ({ name: v.name, id: v.id })),
    plans: p.s.entities
      .filter(t => t.kind === '规划')
      .map(t => ({ id: t.id, name: t.name, active: !!sc?.plans.includes(t.id) })),
  }
}
