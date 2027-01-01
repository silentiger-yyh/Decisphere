import type { Decision } from './index.ts'
import type { Partition } from '../cognition/hypotheses/partition.ts'
import { within, pairs, bandOf } from '../cognition/hypotheses/fit.ts'
import type { ModelTest, Sample } from '../cognition/hypotheses/fit.ts'
import { asc, cmp, policy } from '../cognition/hypotheses/calibration.ts'

export type TrialDirection = '越高越好' | '越低越好' | '先调查'
type Replace = {
  before: number
  after: number
  beforeHi: number
  afterHi: number
  weight: number
  removed: number
  added: number
  oldRank: number
  newRank: number
}
type Score = {
  total?: Replace
  id: string
  row: Sample
  name: string
  rank: number
  before: number
  points: number
  raw: number
  median: number
  delta: number
  worse: number
  ties: number
  peers: number
  band: number
}

function position(ys: number[], v: number, upper: boolean) {
  let lo = 0,
    hi = ys.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (ys[mid] < v || (upper && ys[mid] === v)) lo = mid + 1
    else hi = mid
  }
  return lo
}
// The discovery rows are the reference distribution. Remove the target from
// its own reference (including ties), never normalize against the test set.
export function standing(ys: number[], v: number, direction: TrialDirection, self: boolean) {
  const lo = position(ys, v, false),
    hi = position(ys, v, true)
  const peers = ys.length - Number(self),
    ties = hi - lo - Number(self)
  const worse = direction === '越高越好' ? lo : ys.length - hi
  if (!peers || ties < 0 || direction === '先调查') throw Error('缺少有效对照或方向')
  const at = (i: number) => ys[i + Number(self && i >= lo)]
  const median = (at((peers - 1) >> 1) + at(peers >> 1)) / 2
  return { points: (100 * (worse + ties / 2)) / peers, worse, ties, peers, median }
}
// Compare the same eligible population with the current utility of Y and
// with its conditional standing. X selects peers, never a second bonus. Keep
// every other contribution, lower/upper bound and normalized weight intact.
function substitute(d: Decision, rows: Score[], key: string, unit: string, direction: TrialDirection) {
  const byId = new Map(d.result.visible.map(row => [row.entity.id, row]))
  let incomplete = false,
    eligible = 0
  for (const item of rows) {
    const row = byId.get(item.id)
    const selected = row?.cells.filter(c => c.metric.key === key && c.metric.unit === unit && c.weight > 0)
    if (!row || row.gate !== '通过' || selected?.length !== 1) continue
    const c = selected[0]
    if (
      c.score === null ||
      c.val !== item.row.y ||
      c.lo !== c.hi ||
      c.metric.ideal > c.metric.worst !== (direction === '越高越好')
    )
      continue
    const added = c.weight * item.points
    item.total = {
      before: row.lo,
      beforeHi: row.hi,
      after: row.lo - c.lo + added,
      afterHi: row.hi - c.hi + added,
      weight: c.weight,
      removed: c.lo,
      added,
      oldRank: 0,
      newRank: 0,
    }
    if (row.hi - row.lo > 1e-8) incomplete = true
    eligible++
  }
  const set = rows.filter(r => r.total)
  if (eligible >= 2 && !incomplete) {
    for (const field of ['before', 'after'] as const) {
      const rank = field === 'before' ? 'oldRank' : 'newRank'
      set.sort((a, b) => b.total![field] - a.total![field] || cmp(a.id, b.id))
      for (const [i, r] of set.entries())
        r.total![rank] =
          i && Math.abs(r.total![field] - set[i - 1].total![field]) < 1e-8 ? set[i - 1].total![rank] : i + 1
    }
  }
  const changed = set.filter(t => t.total!.oldRank !== t.total!.newRank).length
  return { eligible, incomplete, changed, atTop: set.filter(r => r.total!.newRank === 1).map(r => r.id) }
}
export function conditionalTrial(
  d: Decision,
  part: Partition,
  t: ModelTest,
  assume: TrialDirection = '先调查',
) {
  const { cause, outcome, model } = t.proposal
  const target = d.candidates.find(
    c => c.metric.key === outcome.metric.key && c.metric.unit === outcome.metric.unit,
  )
  const rule = target?.direction ?? '先调查'
  const specified = assume !== '先调查'
  const direction = specified ? assume : rule
  const origin = specified ? '临时方向，仅此试算。' : (target?.rule ?? '未设定方向。')
  const rows: Score[] = []
  const totals = { subjects: 0, blocked: 0, missing: 0, outside: 0, thin: 0, reference: 0 }
  const locked = (hold: string) => ({
    hold,
    rows: [] as Score[],
    direction,
    origin,
    totals,
    replacement: { eligible: 0, incomplete: false, changed: 0, atTop: [] as string[] },
  })
  if (t.strict) return locked('此项假设多种表述指向同一读数，尚未确认口径，不能用于打分。')
  if (t.dependency?.exact)
    return locked(t.dependency.warning ?? '三项读数近似由同一算式决定，不能作为独立信息再评分。')
  if (t.time?.blocked) return locked('前期拟合、后期复核出现恶化或反向，暂不使用该关系比较分数。')
  if (outcome.document) return locked('只观察到文档中的两个量，尚未定位到明确对象。')
  if (t.vote.state !== '支持复现') return locked('这条关系尚未通过留出检验。')
  if (cause.type !== '数值') return locked('用词差异只能指导调查，未提到某事不表示它不存在。')
  if (cause.window && !specified)
    return locked('先后读数仅用于回顾。手动选定临时方向后可看历史对照，不纳入综合分。')
  if (direction === '先调查') return locked('没有方向依据。可单独指定临时方向比较，系统不会替你写入偏好。')
  if (target?.adopted && specified && rule !== direction)
    return locked('临时方向与已采用规则相反。请保留家庭规则。')
  if (cause.axis.metric.key === outcome.metric.key) return locked('不能用指标自身建立对照。')
  const formal = new Map(d.official.visible.filter(r => !r.paused).map(r => [r.entity.id, r]))
  const exploratory = new Map(d.alternate.visible.map(r => [r.entity.id, r]))
  const allowed = new Set<string>()
  for (const [id, r] of formal) {
    totals.subjects++
    if (r.gate !== '通过' || exploratory.get(id)?.gate !== '通过') totals.blocked++
    else allowed.add(id)
  }
  const population = pairs(part.units, cause, outcome).filter(r => allowed.has(r.unit.subject))
  totals.missing = allowed.size - population.length
  const ref: number[][] = model.joint ? [[], [], [], []] : [[], []]
  const global: number[] = []
  for (const r of population)
    if (!r.unit.test) {
      ref[bandOf(model, r)].push(r.y)
      global.push(r.y)
    }
  for (const group of [...ref, global]) group.sort(asc)
  totals.reference = global.length
  if (ref.some(t => t.length < policy.perBand))
    return locked('通过硬门槛的发现组读数不足，不能建立两组参考。')
  for (const r of population) {
    if (!within(model, r)) {
      totals.outside++
      continue
    }
    const band = bandOf(model, r)
    const sample = ref[band]
    const self = !r.unit.test
    if (sample.length - Number(self) < policy.perBand - 1) {
      totals.thin++
      continue
    }
    const score = standing(sample, r.y, direction, self)
    const raw = standing(global, r.y, direction, self).points
    const id = r.unit.subject
    rows.push({
      id,
      name: formal.get(id)!.entity.name,
      row: r,
      band,
      ...score,
      delta: r.y - score.median,
      raw,
      rank: 0,
      before: 0,
    })
  }
  if (rows.length < 2) return locked('门槛与读数范围内没有两个可比较对象。')
  for (const field of ['raw', 'points'] as const) {
    const key = field === 'raw' ? 'before' : 'rank'
    rows.sort((l, r) => r[field] - l[field] || cmp(l.id, r.id))
    for (let i = 0; i < rows.length; i++)
      rows[i][key] = i && Math.abs(rows[i][field] - rows[i - 1][field]) < 1e-8 ? rows[i - 1][key] : i + 1
  }
  const duplicated =
    t.dependency &&
    d.result.metrics.filter(m => m.enabled && m.weight > 0 && t.dependency!.keys.includes(m.key)).length > 1
  const replacement =
    cause.window || duplicated
      ? { eligible: 0, incomplete: false, changed: 0, atTop: [] as string[] }
      : substitute(d, rows, outcome.metric.key, outcome.metric.unit, direction)
  return {
    rows,
    hold: '',
    direction,
    origin: cause.window ? '先后观测的历史对照，限本次临时方向。' : origin,
    totals,
    replacement,
  }
}
