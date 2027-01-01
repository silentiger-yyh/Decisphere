import { analyze, bound, valueLabel, utility } from '../../core/engine.ts'
import type { Analysis, Row, Cell } from '../../core/engine.ts'
import type { VerificationTask } from '../../core/information.ts'
import { epsilon } from '../../core/information.ts'
import { newDoc, makeClaim, fmt, unique } from '../../core/model.ts'
import type { Claim, Metric } from '../../core/model.ts'
import { readingProblem } from '../../core/housing.ts'

// Convert a threshold in normalized points back to the user's units. Use the
// same two linear segments as the scoring function, including decreasing axes.
export function breakEven(metric: Metric, weight: number, points: number) {
  if (weight <= 0 || points < 0 || points > weight * 100 + epsilon) return
  const t = Math.min(1, points / (weight * 100))
  const { worst, ideal, half } = metric
  return half === undefined
    ? worst + t * (ideal - worst)
    : t <= 0.5
      ? worst + 2 * t * (half - worst)
      : half + (2 * t - 1) * (ideal - half)
}
export type CheckPlan = {
  r: Row
  c: Cell
  tag: string
  rank: number
  explain: string
  good: string
  bad: string
  why: string
  readings: Cell[]
  task?: VerificationTask
}

// A passing gate and a change of rank are different conditions. Use a strict
// inequality against the leader's current floor, never a promised final rank.
function gateEffect(t: VerificationTask, leader?: Row) {
  const { c, r } = t
  const m = c.metric
  if (
    c.gate !== '待核' ||
    m.limit === null ||
    !leader ||
    leader === r ||
    !c.weight ||
    r.pending.length !== 1 ||
    c.used.some(v => v.claim.tree)
  )
    return ''
  const goal = leader.lo - r.lo
  const aside = '若其他未知项保持下界，'
  const first = leader.entity.name + '当前下界'
  if (utility(m, m.limit) * c.weight > goal + epsilon)
    return aside + '只要通过这项门槛，分数就能超过' + first + '。'
  if (goal > c.hi + epsilon) return aside + '只通过本项仍追不上' + first + '。'
  if (goal >= c.hi - epsilon) return aside + '本项按最高可得分也只能追平' + first + '。'
  const threshold = breakEven(m, c.weight, goal)
  if (threshold === undefined) return ''
  return (
    aside +
    '通过门槛后，' +
    m.label +
    '还要' +
    (m.ideal > m.worst ? '高于' : '低于') +
    '约 ' +
    fmt(threshold, 3) +
    c.unit +
    '，才能超过' +
    first +
    '。'
  )
}

function actionFor(t: VerificationTask, leader?: Row): CheckPlan {
  const { r, c } = t
  const raw =
    t.target === undefined || t.target > c.hi + epsilon
      ? undefined
      : breakEven(c.metric, c.weight, t.target)
  const necessary =
    t.kind === '联合核实' &&
    c.gate === '通过' &&
    raw === undefined &&
    t.cutoff !== undefined &&
    t.cutoff > epsilon &&
    t.cutoff < c.hi - epsilon
      ? breakEven(c.metric, c.weight, t.cutoff)
      : undefined
  const floor =
    necessary === undefined
      ? ''
      : (r === leader ? '要保证领先，' : '要超过当前首位下界，') +
        c.metric.label +
        '须' +
        (c.metric.ideal > c.metric.worst ? '高于' : '低于') +
        '约 ' +
        fmt(necessary, 3) +
        c.unit +
        '。这是必要条件，仍要核对其他读数。'
  const tie =
    raw === undefined || c.gate !== '通过' || t.kind === '只能追平'
      ? ''
      : '本项约 ' +
        fmt(raw, 3) +
        c.unit +
        ' 是分界。' +
        (t.kind === '巩固领先' ? '按对手可达上界，要' : '若其他未知贡献保持下界，要') +
        (c.metric.ideal > c.metric.worst ? '高' : '低') +
        '于此值。'
  const cost =
    c.metric.verificationMinutes === undefined
      ? ''
      : '预计核实需 ' + c.metric.verificationMinutes + ' 分钟。'
  const gates = r.pending.length && t.kind !== '硬门槛' ? '必须先满足待核硬门槛。' : ''
  const condition = t.against ? '对照 ' + t.against + '。' : ''
  const shared = c.used.some(v => v.claim.tree) ? '核实上级读数会同时影响使用同一证据的候选。' : ''
  const sources =
    c.flag === '冲突'
      ? '已有读数 ' +
        unique(c.used.map(r => fmt(r.claim.value, 3) + r.claim.unit))
          .slice(0, 6)
          .join('、') +
        '，应先确认适用口径。'
      : ''
  return {
    r,
    c,
    task: t,
    rank: t.strength,
    tag: t.kind,
    explain: t.reason,
    good: t.good,
    bad: t.bad,
    why:
      condition +
      gates +
      sources +
      gateEffect(t, leader) +
      tie +
      floor +
      cost +
      shared +
      ((t.partners?.length ?? 0) > 11 ? '本次最多试算 12 项，未代入的缺口保留原区间。' : ''),
    readings: [
      c,
      ...(t.partners ?? []).flatMap(label => r.gaps.filter(g => g.metric.label === label)).slice(0, 11),
    ],
  }
}
export function verificationPlan(a: Analysis, verify: { r: Row; c: Cell }[]) {
  const checks: CheckPlan[] = a.tasks.map(t => actionFor(t, a.leader))
  for (const { r, c } of verify) {
    if (c.val === null) continue
    const gate = c.metric.limit !== null
    if (r.blocked.some(b => b !== c && b.flag !== '初判')) continue
    const priority = gate ? 8500 : r === a.leader ? 6500 : 3500
    checks.push({
      r,
      c,
      rank: priority + c.hi,
      tag: '核实初判',
      explain:
        '当前按 ' +
        valueLabel(c) +
        ' 初判。' +
        (gate ? '硬门槛 ' + bound(c.metric) + '。' : '尚未进入核实结果。'),
      why: '原文已定位。请先检查对象、时间、单位和实际适用范围。',
      good: '原值属实可确认该项。',
      bad: '若原值有误，可输入其他读数试算。撤销该值时需要重新评估。',
      readings: [c],
    })
  }
  return checks.sort((x, y) => y.rank - x.rank)
}

export function testReadings(a: Analysis, id: string, inputs: { key: string; value: number }[]) {
  const r = a.visible.find(row => row.entity.id === id)
  if (!r || !inputs.length || inputs.length > 12 || unique(inputs.map(x => x.key)).length !== inputs.length)
    throw Error('请选择同一候选的不同待核项。')
  const remove = new Set<Claim>()
  const add = inputs.map(({ key, value }) => {
    const c = r.cells.find(g => g.metric.key === key)
    if (!c || (c.val !== null && c.flag !== '初判') || !Number.isFinite(value) || Math.abs(value) > 1e10)
      throw Error('读数或指标已改变，请刷新。')
    const problem = readingProblem(c.metric, value)
    if (problem) throw Error('读数不合要求，' + problem + '。')
    if (c.ceiling !== undefined && value > c.ceiling) throw Error('请填写符合单位和已有上界的读数。')
    const readings = c.used.filter(x => x.claim.key === key)
    const shared = readings.filter(t => t.claim.tree && t.claim.target !== id)
    if (
      shared.length &&
      (shared.length !== readings.length || unique(shared.map(v => v.claim.target)).length !== 1)
    )
      throw Error('含不同范围的共用证据，请先核对归属，再分别试算。')
    for (const { claim } of readings) remove.add(claim)
    const target = shared[0]?.claim.target ?? id
    return makeClaim(target, c.metric, value, { tree: !!shared.length })
  })
  // Replace just the disputed readings in an ephemeral copy. Existing groups,
  // the household's metric set and scenario stay intact. Never call a provider.
  const docs = a.source.docs.map(doc =>
    doc.claims.some(c => remove.has(c))
      ? { ...doc, claims: doc.claims.map(c => (remove.has(c) ? { ...c, check: '已否定' as const } : c)) }
      : doc,
  )
  const probe = newDoc({
    title: '只读试算',
    text: '仅本次验证假设',
    date: a.asOf,
    check: '已核实',
    localOnly: true,
    claims: add,
  })
  const next = analyze(
    { ...a.source, docs: [...docs, probe] },
    { ...a.params, metrics: a.metrics, level: a.level, asOf: a.asOf },
    a.asOf,
  )
  const row = next.visible.find(t => t.entity.id === id)!
  if (
    inputs.some(
      x =>
        !row.cells.some(
          c => c.metric.key === x.key && c.val === x.value && c.used.some(v => v.doc.id === probe.id),
        ),
    )
  )
    throw Error('假设读数与现有范围或对象归属冲突，请先在评分依据核对楼栋、房号和观测口径。')
  const remaining = next.tasks.filter(t => t.r === row)
  const shared = next.visible.filter(
    e => e.entity.id !== id && e.cells.some(c => c.used.some(v => v.doc.id === probe.id)),
  )
  return { r, row, next, remaining, shared }
}
