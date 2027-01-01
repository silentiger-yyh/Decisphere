import { incompatibleRole, truncatedUnit } from './measurement.ts'
import { ancestors, day, days, fmt, isLevel, referenced, scoreText, unique } from './model.ts'
import type { Claim, Entity, Evidence, Metric, Scenario, State, Level } from './model.ts'
import { groupSources } from './lineage.ts'
import { supportsRooms } from './housing.ts'
import { verificationScope } from './information.ts'

export type Flag = '初判' | '确定' | '假设' | '冲突' | '待核' | '过期' | '缺失' | '不适用'
export type Gate = '通过' | '待核' | '拦截'
export type RecordRef = { doc: Evidence; claim: Claim; origin: string; skip: string; autoScope?: boolean }
export type Cell = {
  metric: Metric
  flag: Flag
  val: number | null
  ceiling?: number
  gate: Gate
  weight: number
  score: number | null
  lo: number
  hi: number
  reason: string
  refs: RecordRef[]
  used: RecordRef[]
  count: number
  unit: string
}
export type Verdict = '可比较' | '待核门槛' | '已拦截' | '待补资料' | '未设指标'
export type Row = {
  entity: Entity
  cells: Cell[]
  lo: number
  hi: number
  match: string
  coverage: number
  firm: number
  signal: string
  gate: Gate
  verdict: Verdict
  blocked: Cell[]
  pending: Cell[]
  pros: Cell[]
  gaps: Cell[]
  origins: number
  nDocs: number
  paused: boolean
  rank: number
}
export type Analysis = ReturnType<typeof analyze>
export { groupSources } from './lineage.ts'
export type { Grouping } from './lineage.ts'
export function segment(m: Metric, v: number) {
  if (m.half === undefined) return { start: m.worst, end: m.ideal, base: 0, rise: 100 }
  const high = m.ideal > m.worst ? v >= m.half : v <= m.half
  return high
    ? { start: m.half, end: m.ideal, base: 50, rise: 50 }
    : { start: m.worst, end: m.half, base: 0, rise: 50 }
}
export function utility(m: Metric, v: number) {
  const t = segment(m, v)
  return Math.max(0, Math.min(100, t.base + (t.rise * (v - t.start)) / (t.end - t.start)))
}
export function utilityFormula(m: Metric, v: number) {
  const { start, end, base, rise } = segment(m, v)
  const raw =
    end < start
      ? '(' + start + ' − ' + v + ') ÷ (' + start + ' − ' + end + ')'
      : '(' + v + ' − ' + start + ') ÷ (' + end + ' − ' + start + ')'
  return (base ? base + ' + ' : '') + rise + ' × ' + raw
}
export const passes = (m: Metric, v: number) =>
  m.limit === null || (m.ideal > m.worst ? v >= m.limit : v <= m.limit)
export const bound = (m: Metric) =>
  m.limit === null ? '无硬限制' : (m.ideal > m.worst ? '≥' : '≤') + fmt(m.limit, 3) + m.unit
export const valueLabel = (c: Cell) =>
  c.ceiling !== undefined ? '至多 ' + c.ceiling + c.unit : c.val === null ? c.flag : fmt(c.val, 3) + c.unit
export const metricKey = (id: string, key: string) => id + '\n' + key
export function claimCheck(d: Evidence, c: Claim) {
  return d.check === '已否定' ? '已否定' : (c.check ?? d.check)
}
export function claimNature(d: Evidence, c: Claim) {
  return c.ai && claimCheck(d, c) !== '已核实' && d.nature !== '事实' && (!c.nature || c.nature === '事实')
    ? d.nature
    : (c.nature ?? d.nature)
}
export function claimDate(d: Evidence, c: Claim) {
  return c.observedOn ?? d.date
}
export function reasonInactive(d: Evidence, asOf: string, c?: Claim) {
  if (d.inactiveAt) return '手动设为无效'
  if (c) {
    if (c.inactiveAt) return '单项设为无效'
    if (c.scopeFrom && c.scopeFrom !== d.source) return '提供测量条件的来源已更改'
    if (claimCheck(d, c) === '已否定') return '已否定'
    if (c.outdated && claimCheck(d, c) !== '已核实') return '原文已更改，需重新核实'
    const date = claimDate(d, c),
      end = c.until ?? d.until
    if (date && date > asOf) return '尚未生效'
    if (c.key === 'buildingAge' && date && days(asOf, date) >= 365) return '已过房龄复核期'
    if (['builtYear', 'handoverYear'].includes(c.key) && c.value > Number(asOf.slice(0, 4)))
      return '年份尚未到达'
    if (c.key === 'bed' && (c.ai || c.extraction) && !supportsRooms(c.aiQuote || c.quote, 'bed', c.value))
      return '原句未明确独立卧室数量，请单独核实'
    if (end && end < asOf) return '已过有效期'
    return ''
  }
  if (d.check === '已否定') return '已否定'
  if (d.date && d.date > asOf) return '尚未生效'
  if (d.until && d.until < asOf) return '已过有效期'
  return ''
}
// Date and review filters operate on individual observations as well as the original.
export function evidenceSlice(docs: Evidence[], strict = false, stamp = '', live = ''): Evidence[] {
  return docs.flatMap(d => {
    if (d.inactiveAt || d.check === '已否定') return []
    const whole =
      (!strict || d.check === '已核实') &&
      (!stamp || (!!d.date && d.date <= stamp)) &&
      (!live || !reasonInactive(d, live))
    const claims = d.claims.filter(c => {
      const date = claimDate(d, c)
      return (
        !c.inactiveAt &&
        claimCheck(d, c) !== '已否定' &&
        (!strict || claimCheck(d, c) === '已核实') &&
        (!stamp || (!!date && date <= stamp)) &&
        (!live || !reasonInactive(d, live, c))
      )
    })
    const edges = d.edges.filter(
      e =>
        (e.check ?? d.check) !== '已否定' &&
        (!strict || (e.check ?? d.check) === '已核实') &&
        (!stamp || (!!d.date && d.date <= stamp)) &&
        (!live || !reasonInactive(d, live)),
    )
    if (!whole && !claims.length && !edges.length) return []
    if (whole && claims.length === d.claims.length && edges.length === d.edges.length && (!strict || !d.ai))
      return [d]
    return [
      {
        ...d,
        claims,
        edges,
        targets: whole ? d.targets.filter(k => !strict || !d.ai?.targets.includes(k)) : [],
      },
    ]
  })
}
export function measurementMethod(c: Claim) {
  if (c.frequency)
    return (
      c.frequency.events +
      ' 次 ÷ ' +
      c.frequency.total +
      ' 次 × 100% = ' +
      fmt(c.value, 3) +
      '%。只反映已记录的样本。'
    )
  if (c.samples)
    return (
      '实测 ' +
      c.samples.join('、') +
      '，排序取中位数' +
      (c.scopeFrom ? '。时段来自来源名称「' + c.scopeFrom + '」' : '')
    )
  if (c.ai === '新增' && c.extraction === '原句') return '模型定位对象，同句原文补录'
  return c.ai ? '模型从原文抽取' : c.extraction ? '按原句提取' : '记录值'
}
export function isGrounded(r: RecordRef) {
  const { claim: c, doc: d } = r
  if (c.ai && incompatibleRole(c.quote || c.aiQuote || '', c.label, c.unit, c.value)) return false
  if (c.key.startsWith('field_') && truncatedUnit(c.aiQuote || c.quote, c.value, c.unit)) return false
  if (c.extraction) return !!c.quote && d.text.includes(c.quote)
  return !!d.ai && !!c.ai && !!c.aiQuote && d.text.includes(c.aiQuote)
}
function evaluate(
  m: Metric,
  weight: number,
  pool: RecordRef[],
  asOf: string,
  plans: Set<string>,
  excluded: Set<string>,
  estimate = false,
): Cell {
  const refs = pool
    .map(r => ({
      ...r,
      skip: excluded.has(r.origin) ? '推演中撤回此来源' : reasonInactive(r.doc, asOf, r.claim),
    }))
    .sort(
      (a, b) =>
        claimDate(b.doc, b.claim).localeCompare(claimDate(a.doc, a.claim)) || b.doc.addedAt - a.doc.addedAt,
    )
  for (const r of refs) {
    const { doc: d, claim: c } = r
    const nature = claimNature(d, c),
      date = claimDate(d, c)
    if (r.skip && r.skip !== '已过有效期') continue
    if (c.condition && !plans.has(c.condition)) r.skip = '依赖未启用的条件'
    else if (r.autoScope && !estimate) r.skip = '上级归属由 AI 提出，请先核实对象档案'
    else if (c.unit !== m.unit) r.skip = '单位不同'
    else if (nature !== '事实' && !(m.personal && nature === '体验') && !(c.condition && nature === '推断'))
      r.skip = '仅作' + nature + '线索'
    else if (c.personal && !m.personal) r.skip = '主观量表未授权'
    else if (!date) r.skip = '日期待补'
    else if (m.maxAge && days(asOf, date) > m.maxAge) r.skip = '已过复核期'
  }
  let valid = refs.filter(r => !r.skip)
  const conditional = valid.some(r => r.claim.condition)
  // Explicitly scoped plan assumptions only replace this cell, never the base facts.
  if (conditional)
    for (const r of valid) {
      if (!r.claim.condition) r.skip = '情景值覆盖现状'
    }
  valid = valid.filter(r => !r.skip)
  const isFirm = (r: RecordRef) => claimCheck(r.doc, r.claim) === '已核实' && !r.autoScope
  if (m.latest && valid.length) {
    const newest = refs.find(
      r => isFirm(r) && (!r.skip || r.skip.startsWith('已过')) && !!r.claim.condition === conditional,
    )
    if (newest)
      for (const r of valid)
        if (claimDate(r.doc, r.claim) < claimDate(newest.doc, newest.claim)) r.skip = '早于最近核实快照'
  }
  if (m.latest && estimate && !valid.some(isFirm)) {
    const newest = valid.find(isGrounded)
    if (newest)
      for (const r of valid)
        if (isGrounded(r) && claimDate(r.doc, r.claim) < claimDate(newest.doc, newest.claim))
          r.skip = '早于最近 AI 快照，仅在初判中让位'
  }
  const used = valid.filter(r => !r.skip)
  const firm = used.filter(isFirm)
  const vals = unique(used.map(r => r.claim.value))
  const count = unique(firm.map(r => r.origin)).length
  const max = 100 * weight
  const blank: Cell = {
    metric: m,
    flag: '缺失',
    gate: m.limit === null ? '通过' : '待核',
    score: null,
    val: null,
    lo: 0,
    hi: max,
    weight,
    refs,
    used,
    reason: '没有同一范围的可用观测',
    count,
    unit: m.unit,
  }
  if (!used.length) {
    if (refs.some(r => r.skip.startsWith('已过')))
      return { ...blank, flag: '过期', reason: '有效期或复核期已过，需要新资料' }
    if (refs.some(r => r.skip === '日期待补'))
      return { ...blank, flag: '待核', reason: '缺少资料日期，不能确认适用时间' }
    if (refs.length) return { ...blank, flag: '不适用', reason: unique(refs.map(r => r.skip)).join('、') }
    return blank
  }
  if (vals.length > 1)
    return {
      ...blank,
      flag: '冲突',
      reason:
        vals
          .slice(0, 5)
          .map(v => fmt(v, 3) + m.unit)
          .join(' / ') + ' 口径未统一，不取平均',
    }
  const grounded = used.filter(
    r =>
      (r.autoScope && claimCheck(r.doc, r.claim) === '已核实') ||
      (isGrounded(r) && claimCheck(r.doc, r.claim) === '待核实'),
  )
  if (!firm.length && estimate && grounded.length) {
    const v = vals[0],
      score = utility(m, v),
      origins = unique(grounded.map(r => r.origin)).length
    return {
      ...blank,
      flag: '初判',
      val: v,
      score,
      gate: passes(m, v) ? '通过' : '拦截',
      lo: score * weight,
      hi: score * weight,
      reason: grounded.some(r => r.autoScope)
        ? 'AI 提出的上级归属仍待核实。这里只试算明确可供下级沿用的读数'
        : (grounded.some(r => r.claim.extraction) ? '从原文抽取，依据 ' : 'AI 依据 ') +
          origins +
          ' 条来源链暂估，原文可查，尚未由本人核实',
    }
  }
  if (!firm.length)
    return { ...blank, flag: '待核', reason: '有 ' + fmt(vals[0], 3) + m.unit + ' 的线索，尚未核实' }
  const v = vals[0],
    score = utility(m, v)
  return {
    ...blank,
    flag: conditional ? '假设' : '确定',
    val: v,
    gate: passes(m, v) ? '通过' : '拦截',
    score,
    lo: score * weight,
    hi: score * weight,
    reason: conditional
      ? '仅在本次推演成立，不能当作现状'
      : (m.latest ? '最近核实快照 · ' : '') +
        count +
        ' 条来源链' +
        (firm[0].claim.tree ? ' · 明确允许下级沿用' : ''),
  }
}
// Keep inferred nodes for future identity resolution. Once their only source is withdrawn,
// hide them from both the ranking and the active graph unless the user has adopted them.
export function visibleNodes(s: State, docs = s.docs) {
  const ids = new Set<string>([
    s.profile.decided,
    ...s.feeds.map(f => f.target),
    ...s.scenarios.flatMap(sc => sc.plans),
  ])
  const entities = new Map(s.entities.map(e => [e.id, e]))
  for (const d of docs) {
    if (d.inactiveAt || d.check === '已否定') continue
    for (const id of d.targets) ids.add(id)
    for (const c of d.claims)
      if (
        !c.inactiveAt &&
        claimCheck(d, c) !== '已否定' &&
        (!c.outdated || claimCheck(d, c) === '已核实')
      ) {
        ids.add(c.target)
        ids.add(c.condition)
      }
    for (const e of d.edges)
      if (e.check !== '已否定') {
        ids.add(e.from)
        ids.add(e.to)
        ids.add(e.condition)
      }
  }
  for (const e of s.entities)
    if (!e.generated || e.status === '重点关注' || e.status === '暂放') ids.add(e.id)
  for (const id of ids) {
    const parent = entities.get(id)?.parent
    if (parent) ids.add(parent)
  }
  return s.entities.filter(e => ids.has(e.id))
}
export function analyze(
  s: State,
  sc?: Partial<Scenario> & { estimate?: boolean; discovery?: boolean },
  clock = day(),
) {
  const level = sc?.level ?? s.profile.level,
    asOf = sc?.asOf || clock
  const entities = new Map(s.entities.map(e => [e.id, e]))
  const metrics = (sc?.metrics ?? s.profile.metrics).filter(
    m => m.enabled && m.levels.includes(level) && (m.weight > 0 || m.limit !== null),
  )
  const weight = metrics.reduce((a, m) => a + m.weight, 0)
  const lineage = groupSources(s.docs)
  const { group, members } = lineage
  const excluded = new Set((sc?.muted ?? []).map(k => group.get(k) || k)),
    plans = new Set(sc?.plans ?? [])
  const index = new Map<string, RecordRef[]>(),
    byEntity = new Map<string, Evidence[]>()
  for (const d of s.docs) {
    if (!d.inactiveAt)
      for (const k of referenced(d)) {
        if (!byEntity.has(k)) byEntity.set(k, [])
        byEntity.get(k)!.push(d)
      }
    for (const c of d.claims) {
      const key = metricKey(c.target, c.key)
      if (!index.has(key)) index.set(key, [])
      index.get(key)!.push({ doc: d, claim: c, origin: group.get(d.id)!, skip: '' })
    }
  }
  function examine(e: Entity, m: Metric, w = 0) {
    const lineage = ancestors(e, entities)
    const records = lineage.flatMap((n, i) => {
      const refs = (index.get(metricKey(n.id, m.key)) ?? []).filter(a => !i || a.claim.tree)
      return i && lineage.slice(0, i).some(t => t.generated)
        ? refs.map(r => ({ ...r, autoScope: true }))
        : refs
    })
    const cell = evaluate(m, w, records, asOf, plans, excluded, sc?.estimate)
    if (m.key !== 'bed' || e.kind !== '房源' || cell.flag === '假设') return cell
    const totals = index.get(metricKey(e.id, 'bedrooms')) ?? []
    if (!totals.length) {
      if (!cell.used.length) {
        const hints = ['layoutRooms', 'possibleRooms']
          .flatMap(k => index.get(metricKey(e.id, k)) ?? [])
          .filter(r => !excluded.has(r.origin) && !reasonInactive(r.doc, asOf, r.claim))
        if (hints.length)
          return {
            ...cell,
            reason: '仅有标称或改造户型，不能确认现有独立卧室数。请核对平面图与现场。',
            refs: [...cell.refs, ...hints.map(r => ({ ...r, skip: '户型口径不同，仅作线索' }))],
          }
      }
      return cell
    }
    const total = evaluate({ ...m, key: 'bedrooms' }, 0, totals, asOf, plans, excluded, sc?.estimate)
    if (total.val === null || cell.flag === '冲突') return cell
    const refs = [...cell.refs, ...total.refs]
    const used = [...cell.used, ...total.used]
    if (cell.val !== null) {
      if (cell.val <= total.val) return cell
      return {
        ...cell,
        refs,
        used,
        val: null,
        score: null,
        flag: '冲突' as const,
        lo: 0,
        hi: w * 100,
        gate: m.limit === null ? ('通过' as const) : ('待核' as const),
        reason: '独立卧室数超过了所述卧室总数，请核实房号、日期或改造情况。',
      }
    }
    const blocked = m.ideal > m.worst && m.limit !== null && total.val < m.limit
    return {
      ...cell,
      refs,
      used,
      ceiling: total.val,
      flag: total.flag === '初判' ? ('初判' as const) : ('待核' as const),
      hi: m.ideal > m.worst ? Math.min(cell.hi, w * utility(m, total.val)) : cell.hi,
      gate: blocked ? ('拦截' as const) : cell.gate,
      reason:
        '原文所述卧室共 ' +
        total.val +
        ' 间。独立卧室不会更多。' +
        (blocked ? '达不到最低要求。' : '仍需核实几间可独立使用。'),
    }
  }
  function assess(e: Entity): Row {
    const cells = metrics.map(m => examine(e, m, weight ? m.weight / weight : 0))
    const sum = (f: (c: Cell) => number) => cells.reduce((n, c) => n + f(c), 0)
    const lo = sum(c => c.lo),
      hi = sum(c => c.hi)
    const blocked = cells.filter(c => c.gate === '拦截'),
      pending = cells.filter(c => c.gate === '待核')
    const gate: Gate = blocked.length ? '拦截' : pending.length ? '待核' : '通过'
    const rated = cells.filter(c => c.val !== null)
    const coverage = cells.length ? (100 * cells.filter(c => c.used.length).length) / cells.length : 0
    const firm = cells.length ? (100 * rated.filter(c => c.flag !== '初判').length) / cells.length : 0
    const origins = unique(
      rated.flatMap(c => c.used.filter(r => claimCheck(r.doc, r.claim) === '已核实').map(r => r.origin)),
    ).length
    const signal = cells.some(c => c.flag === '初判')
      ? '含 AI 初判'
      : cells.some(c => c.flag === '假设')
        ? '含假设'
        : cells.some(c => c.flag === '冲突')
          ? '有冲突'
          : !rated.length
            ? '未证实'
            : firm < 100
              ? '部分核实'
              : cells.every(c => c.count > 1)
                ? '多源相符'
                : '含单源'
    const verdict: Verdict = !cells.length
      ? '未设指标'
      : blocked.length
        ? '已拦截'
        : pending.length
          ? '待核门槛'
          : !rated.length || (weight && !rated.some(c => c.weight))
            ? '待补资料'
            : '可比较'
    return {
      entity: e,
      cells,
      lo,
      hi,
      match: weight ? scoreText(lo, hi) : '—',
      coverage,
      firm,
      signal,
      gate,
      verdict,
      blocked,
      pending,
      pros: rated.filter(c => c.weight > 0).sort((a, b) => b.lo - a.lo),
      gaps: cells
        .filter(c => c.val === null)
        .sort((a, b) => Number(b.gate === '待核') - Number(a.gate === '待核') || b.weight - a.weight),
      origins,
      nDocs: byEntity.get(e.id)?.length ?? 0,
      paused: e.status === '暂放',
      rank: 0,
    }
  }
  const order: Verdict[] = ['可比较', '待核门槛', '待补资料', '已拦截', '未设指标']
  const nodes = visibleNodes(s)
  const rows = nodes
    .filter(e => e.kind === level && e.status !== '背景')
    .map(assess)
    .sort(
      (a, b) =>
        order.indexOf(a.verdict) - order.indexOf(b.verdict) ||
        b.lo - a.lo ||
        b.hi - a.hi ||
        a.entity.name.localeCompare(b.entity.name, 'zh-CN'),
    )
  const visible = rows.filter(r => sc?.includePaused || !r.paused)
  const ready = visible.filter(r => r.verdict === '可比较')
  ready.forEach((r, i) => {
    r.rank = weight ? (i && Math.abs(r.lo - ready[i - 1].lo) < 1e-7 ? ready[i - 1].rank : i + 1) : 0
  })
  const leaders = ready.filter(r => r.rank === 1)
  const leader = leaders[0]
  const tie = leaders.length > 1,
    exactTie = tie && leaders.every(r => Math.abs(r.lo - r.hi) < 1e-7)
  const headline = tie
    ? leaders
        .slice(0, 2)
        .map(r => r.entity.name)
        .join('、') +
      (leaders.length > 2 ? ' 等 ' + leaders.length + ' 项' : '') +
      (exactTie ? ' 并列' : ' 下界并列')
    : leader?.entity.name
  const firstKey = leaders
    .map(r => r.entity.id)
    .sort()
    .join('|')
  const { tasks, contenders } = verificationScope(visible, leader, weight)
  const robust = !!leader && ready.length > 1 && !tie && contenders.length === 0
  return {
    level,
    asOf,
    metrics,
    weight,
    entities,
    nodes,
    byEntity,
    group,
    members,
    lineage,
    excluded,
    plans,
    rows,
    visible,
    ready,
    leader,
    leaders,
    tie,
    exactTie,
    headline,
    firstKey,
    contenders,
    robust,
    tasks,
    examine,
    assess,
    params: sc,
    source: s,
  }
}
export function explain(r: Row) {
  if (r.blocked.length)
    return r.blocked.map(c => c.metric.label + ' ' + valueLabel(c) + '，要求 ' + bound(c.metric)).join('；')
  if (r.pending.length)
    return '先核实' + r.pending.map(c => '「' + c.metric.label + '」').join('、') + '，再判断能否通过'
  if (r.verdict === '未设指标') return '这个层级还没有启用指标'
  if (r.verdict === '待补资料') return '还没有可计算的加权观测'
  const main = r.pros[0]
  return (
    (main
      ? main.metric.label + ' ' + valueLabel(main) + '，贡献 ' + fmt(main.lo) + ' 分'
      : '已通过硬限制') + (r.gaps.length ? '，仍有 ' + r.gaps.length + ' 项未定' : '')
  )
}
export function differences(a: Row, b: Row) {
  return a.cells
    .flatMap(c => {
      const d = b.cells.find(t => t.metric.key === c.metric.key)
      if (!d) return []
      return [{ a: c, b: d, lo: c.lo - d.hi, hi: c.hi - d.lo }]
    })
    .sort((x, y) => Math.max(Math.abs(y.lo), Math.abs(y.hi)) - Math.max(Math.abs(x.lo), Math.abs(x.hi)))
}
// Intersection of two utility lines, with all other weights scaled
// proportionally. Endpoints are ties only, not reversals.
export function tieShare(totalDifference: number, c: Cell, d: Cell) {
  if (c.score === null || d.score === null || !c.weight || c.weight >= 1) return
  const diff = c.score - d.score
  const rest = (totalDifference - c.lo + d.lo) / (1 - c.weight)
  if (Math.abs(diff - rest) < 1e-8) return
  const share = -rest / (diff - rest)
  if (share <= 0 || share >= 1) return
  return { share, firstWinsAbove: diff > rest }
}
export function crossover(a: Row, b: Row) {
  // Vary only one normalized share; all remaining weights retain their ratios.
  if (a.gate !== '通过' || b.gate !== '通过' || a.lo !== a.hi || b.lo !== b.hi) return []
  return differences(a, b)
    .flatMap(({ a: c, b: d }) => {
      const point = tieShare(a.lo - b.lo, c, d)
      if (!point || point.share <= 1e-6 || point.share >= 1 - 1e-6) return []
      const { share } = point
      return [
        {
          metric: c.metric,
          share,
          current: c.weight,
          winner: point.firstWinsAbove ? a.entity.name : b.entity.name,
        },
      ]
    })
    .sort((x, y) => Math.abs(x.share - x.current) - Math.abs(y.share - y.current))
}
export function relationImpact(s: State, a: Analysis, entity: string) {
  const deps = new Map<string, { doc: Evidence; reason: string }[]>()
  function add(target: string, doc: Evidence, reason: string) {
    if (!deps.has(target)) deps.set(target, [])
    deps.get(target)!.push({ doc, reason })
  }
  for (const d of s.docs) {
    if (a.excluded.has(a.group.get(d.id)!)) continue
    if (!reasonInactive(d, a.asOf))
      for (const e of d.edges) {
        if (e.check === '已否定') continue
        if (e.from === entity || e.condition === entity) add(e.to, d, e.verb)
        if (e.to === entity) add(e.from, d, e.verb)
      }
    for (const c of d.claims)
      if (c.condition === entity && !reasonInactive(d, a.asOf, c)) add(c.target, d, c.label + ' 的情景假设')
  }
  return deps
}
export const eligibleLevels = (s: State): Level[] =>
  unique(s.entities.flatMap(e => (isLevel(e.kind) && e.status !== '背景' ? [e.kind] : [])))
