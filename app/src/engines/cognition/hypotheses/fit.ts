import { broadened } from './variants.ts'
import { neighborhoods } from './neighborhood.ts'
import { horizon } from './chronology.ts'
import type { Window } from './chronology.ts'
import { controls } from './strata.ts'
import { interactions, contrast } from './interaction.ts'
import type { Joint } from './interaction.ts'
import type { Point, Axis } from './observations.ts'
import type { Expression } from './language.ts'
import type { Partition, Unit } from './partition.ts'
import { fingerprint } from './partition.ts'
import { asc, median, policy, cmp, signTail, check } from './calibration.ts'

export type Condition =
  | { type: '数值'; axis: Axis; second?: Axis; window?: Window }
  | { type: '表述'; term: Expression }
export type Sample = {
  unit: Unit
  x: number
  y: number
  observation: Point
  input?: Point
  companion?: Point
}
export type Reference = {
  joint?: Joint
  min: number
  max: number
  split: number
  center: number
  left: number
  right: number
  size: number
  low: number
  gain: number
}
export type Proposal = { key: string; cause: Condition; outcome: Axis; model: Reference; priority: number }
export const xValue = (p: Proposal) =>
  p.cause.type === '数值' ? p.cause.axis.metric.label : '提到「' + p.cause.term.word + '」'
export const bandOf = (m: Reference, r: Sample) =>
  m.joint ? Number(r.x > m.split) * 2 + Number(r.companion!.value > m.joint.split) : Number(r.x > m.split)
export const forecast = (m: Reference, r: Sample) =>
  m.joint ? m.joint.centers[bandOf(m, r)] : r.x <= m.split ? m.left : m.right
export const benchmark = (m: Reference, r: Sample) =>
  !m.joint || m.joint.baseline === '全组'
    ? m.center
    : m.joint.baseline === '第一项'
      ? m.joint.onlyX[bandOf(m, r) >> 1]
      : m.joint.onlyZ[bandOf(m, r) % 2]
export const within = (m: Reference, r: Sample) =>
  r.x >= m.min &&
  r.x <= m.max &&
  (!m.joint || (r.companion!.value >= m.joint.min && r.companion!.value <= m.joint.max))

function sample(c: Condition, y: Axis, u: Unit, windows?: Map<Window, Sample[]>): Sample | undefined {
  const value = y.points.get(u.id)
  if (!value) return
  let input: Point | undefined, x: number, companion: Point | undefined
  if (c.type === '数值') {
    input = c.axis.points.get(u.id)
    if (!input) return
    if (c.second) {
      companion = c.second.points.get(u.id)
      if (!companion) return
    }
    const span = horizon(value, input, companion)
    if (span === undefined || (!windows && span !== (c.window ?? 0))) return
    if (
      y.document &&
      (input.ref.doc.id !== value.ref.doc.id || (companion && companion.ref.doc.id !== value.ref.doc.id))
    )
      return
    x = input.value
    if (windows) {
      const bucket = windows.get(span) ?? []
      bucket.push({ x, y: value.value, observation: value, input, companion, unit: u })
      windows.set(span, bucket)
      return
    }
  } else {
    // This predicts a number from wording, never a real-world attribute.
    // Unmentioned records are a reporting control only.
    const hit = c.term.hits.get(u.id)
    if (hit && hit.stance !== '提及') return
    x = hit ? 1 : 0
  }
  return { x, y: value.value, observation: value, input, companion, unit: u }
}
export function pairs(units: Unit[], cause: Condition, y: Axis) {
  const out: Sample[] = []
  for (const u of units) {
    const pair = sample(cause, y, u)
    if (pair) out.push(pair)
  }
  return out
}

// Only a single split at the nearest *distinct* median boundary. No repeated
// cut searches and no tie split; end points belong to the discovery population.
export function fit(rows: { x: number; y: number }[]): Reference | undefined {
  if (rows.length < policy.perBand * 2) return
  const r = [...rows].sort((a, b) => a.x - b.x || a.y - b.y)
  let at = -1
  for (let i = policy.perBand; i <= r.length - policy.perBand; i++) {
    if (r[i].x === r[i - 1].x) continue
    if (at < 0 || Math.abs(i - r.length / 2) < Math.abs(at - r.length / 2)) at = i
  }
  if (at < 0) return
  const ys = r.map(t => t.y)
  const left = median(ys.slice(0, at).sort(asc)),
    right = median(ys.slice(at).sort(asc))
  if (left === right) return
  const center = median(ys.sort(asc))
  let total = 0,
    adjusted = 0
  for (let i = 0; i < r.length; i++) {
    total += Math.abs(r[i].y - center)
    adjusted += Math.abs(r[i].y - (i < at ? left : right))
  }
  if (!total) return
  const gain = 1 - adjusted / total
  if (gain + 1e-12 < policy.minShift) return
  return {
    min: r[0].x,
    max: r.at(-1)!.x,
    split: r[at - 1].x,
    center,
    left,
    right,
    size: r.length,
    low: at,
    gain,
  }
}
export function nominate(part: Partition, axes: Axis[], terms: Expression[], document = false) {
  const training = part.units.filter(u => !u.test && (document ? !u.subject : !!u.subject))
  const numeric: Proposal[] = [],
    language: Proposal[] = []
  // The intersection is by entity, observed date and axis identifiers alone,
  // independent of the retrieval graph and any short model context.
  const index = neighborhoods(axes, training)
  let probes = 0
  for (const { outcome, available: observed, neighbors } of index.list) {
    const candidates: Condition[] = [
      ...neighbors.map(axis => ({ type: '数值' as const, axis })),
      ...terms.map(term => ({ type: '表述' as const, term })),
    ]
    for (const cause of candidates) {
      if (
        cause.type === '数值' &&
        (cause.axis.metric.key === outcome.metric.key || !!cause.axis.unlabeled !== !!outcome.unlabeled)
      )
        continue
      if (
        cause.type === '表述' &&
        (cause.term.cues ?? [cause.term.word]).some(w => outcome.metric.label.includes(w))
      )
        continue
      const spans = new Map<Window, Sample[]>()
      if (cause.type === '数值') {
        for (const u of observed) sample(cause, outcome, u, spans)
      } else {
        let matches = 0
        for (const u of observed) if (cause.term.hits.has(u.id)) matches++
        if (Math.min(matches, observed.length - matches) < policy.perBand) continue
        spans.set(0, pairs(observed, cause, outcome))
      }
      probes += Math.max(1, spans.size)
      for (const [window, rows] of spans) {
        const model = fit(rows)
        if (!model) continue
        const key = fingerprint(
          'conditional',
          cause.type,
          cause.type === '数值'
            ? cause.axis.key
            : cause.term.cues
              ? [cause.term.word, cause.term.cues]
              : cause.term.word,
          outcome.key,
          ...(window ? [window] : []),
        )
        const priority = model.gain * Math.sqrt(model.size)
        const selected = cause.type === '数值' && window ? { ...cause, window } : cause
        const p = { key, cause: selected, outcome, model, priority }
        if (cause.type === '数值') numeric.push(p)
        else language.push(p)
      }
    }
  }
  const byTrain = (x: Proposal, y: Proposal) => y.priority - x.priority || cmp(x.key, y.key)
  const joint = interactions(index.list)
  const plans = [
    ...joint.plans,
    ...numeric.sort(byTrain).slice(0, policy.pairs),
    ...language.sort(byTrain).slice(0, policy.mixed),
  ]
  return {
    plans,
    probes: probes + joint.probes,
    jointExcluded: joint.excluded,
    clippedUnits: index.wide,
    clippedPairs: index.excluded,
    neighbors: index.edges,
    dropped: numeric.length + language.length + joint.plans.length + joint.dropped - plans.length,
  }
}
export function testModel(p: Proposal, part: Partition, family: number) {
  const m = p.model
  const control = controls(m)
  const strict = broadened(p) ? { total: 0, before: 0, after: 0, wins: 0, losses: 0 } : null
  let wins = 0,
    losses = 0,
    ties = 0,
    before = 0,
    after = 0,
    outside = 0,
    seen = 0,
    unaligned = 0
  const low: number[] = [],
    high: number[] = []
  const best: Sample[] = [],
    worst: Sample[] = []
  const groups: number[][] = [[], [], [], []]
  let lossX = 0,
    lossZ = 0,
    pooled = 0
  const benefit = (r: Sample) => Math.abs(r.y - benchmark(m, r)) - Math.abs(r.y - forecast(m, r))
  function offer(s: Sample, positive: boolean) {
    const bag = positive ? best : worst
    if (bag.length === policy.maxCitations && Math.abs(benefit(s)) <= Math.abs(benefit(bag.at(-1)!))) return
    bag.push(s)
    bag.sort((a, b) => Math.abs(benefit(b)) - Math.abs(benefit(a)) || cmp(a.unit.id, b.unit.id))
    if (bag.length > policy.maxCitations) bag.pop()
  }
  for (const u of part.units) {
    if (!u.test || (p.outcome.document ? !!u.subject : !u.subject)) continue
    seen++
    const row = sample(p.cause, p.outcome, u)
    if (!row) {
      unaligned++
      continue
    }
    const { x, y } = row
    if (!within(m, row)) {
      outside++
      continue
    }
    control.observe(row, bandOf(m, row))
    ;(x <= m.split ? low : high).push(y)
    if (m.joint) {
      const index = bandOf(m, row)
      groups[index].push(y)
      pooled += Math.abs(y - m.center)
      lossX += Math.abs(y - m.joint.onlyX[index >> 1])
      lossZ += Math.abs(y - m.joint.onlyZ[index % 2])
    }
    before += Math.abs(y - benchmark(m, row))
    after += Math.abs(y - forecast(m, row))
    const gain = benefit(row)
    if (strict && !row.input?.variant && !row.companion?.variant && !row.observation.variant) {
      strict.total++
      strict.before += Math.abs(y - benchmark(m, row))
      strict.after += Math.abs(y - forecast(m, row))
      if (gain > 1e-9) strict.wins++
      if (gain < -1e-9) strict.losses++
    }
    if (Math.abs(gain) < 1e-9) ties++
    else if (gain > 0) {
      wins++
      offer(row, true)
    } else {
      losses++
      offer(row, false)
    }
  }
  const valid = wins + losses + ties
  const first = low.length ? median(low.sort(asc)) : null,
    second = high.length ? median(high.sort(asc)) : null
  const gain = before > 0 ? 1 - after / before : 0
  const shifts = groups.map(g => (g.length ? median(g.sort(asc)) : 0))
  const sign = m.joint
    ? contrast(shifts) * contrast(m.joint.centers)
    : ((first ?? 0) - (second ?? 0)) * (m.left - m.right)
  const audit = control.audit(valid)
  const vote = check(
    signTail(wins, losses),
    family,
    strict && strict.total < policy.minTest
      ? '去掉所有修饰语变体后，直接留出证据不足。'
      : valid < policy.minTest ||
          Math.min(low.length, high.length) < 3 ||
          wins + losses < 6 ||
          (m.joint && groups.some(g => g.length < 3))
        ? '留出对象、分组覆盖或非平局数不足。'
        : '',
    strict && strict.after > strict.before + 1e-8
      ? '去掉所有修饰语变体后，直接留出误差增大。'
      : sign < 0
        ? '留出组的高低关系反过来了。'
        : after > before + 1e-8
          ? '分组后的留出误差更大。'
          : '',
    strict && (strict.after >= strict.before || strict.wins <= strict.losses)
      ? '同口径留出不足以支持扩大范围。'
      : Math.abs(sign) < 1e-12
        ? '留出分组没有重现可区分的差异。'
        : m.joint && after >= Math.min(lossX, lossZ, pooled)
          ? '留出误差未同时优于不分组和两个单条件对照。'
          : gain + 1e-12 < policy.minBenefit
            ? '留出误差下降未达到最低要求。'
            : audit.hold,
  )
  return {
    proposal: p,
    strict,
    audit,
    groupMedians: m.joint ? shifts : null,
    groupCounts: groups.map(g => g.length),
    vote,
    wins,
    losses,
    ties,
    valid,
    seen,
    unaligned,
    outside,
    low: low.length,
    high: high.length,
    first,
    second,
    baseline: valid ? before / valid : null,
    modelError: valid ? after / valid : null,
    comparisons: valid && m.joint ? [pooled / valid, lossX / valid, lossZ / valid] : null,
    gain,
    best,
    worst,
  }
}
type Compared = ReturnType<typeof testModel>
export type TimeReview = {
  cut: string
  earlier: number
  later: number
  overlap: number
  blocked: boolean
  result?: Compared
}
export type ModelTest = Compared & {
  dependency?: { exact: boolean; keys: string[]; warning?: string }
  time?: TimeReview
}
