import { createHash } from 'node:crypto'
import { repeatedFrames } from '../cognition/hypotheses/structure.ts'
import { sharedMeasurements } from './redundancy.ts'
import { analyze } from '../../core/engine.ts'
import type { Analysis } from '../../core/engine.ts'
import type { Level, State, Metric } from '../../core/model.ts'
import type { Candidate } from '../cognition/indicators.ts'

// Eligibility for a *shared* automatic scale is a product policy, not an
// estimate of reliability. Never apply it to explicit household scenarios.
export const comparisonPolicy = Object.freeze({
  minimumCoverage: 0.8,
  minimumOverlap: 2,
  maximumAxes: 12,
  maximumProbes: 45,
})
export type Scope = {
  metrics: Metric[]
  held: { key: string; reason: string }[]
  comparison?: { kind: '全组' | '局部'; total: number; covered: number; version: string; minimum: number }
}
type Option = {
  candidate: Candidate
  ids: Set<string>
  conflicts: Set<string>
  readings: Set<string>
  values: Set<number>
  origins: Set<string>
}
function common(a: Set<string>, b: Set<string>) {
  let n = 0
  for (const x of a) if (b.has(x)) n++
  return n
}
function dependencies(m: Metric) {
  if (m.key === 'cost' || m.key === 'quote') return ['amount']
  if (m.key === 'area') return ['area']
  if (/单价|每平(?:方米)?价格/.test(m.label) && /元|万/.test(m.unit)) return ['amount', 'area']
  return []
}
function duplicates(p: Option, q: Option) {
  const a = dependencies(p.candidate.metric),
    b = dependencies(q.candidate.metric)
  if (a.some(x => b.includes(x))) return true
  // Shared primitive evidence, not merely a statistical correlation.
  return (
    p.readings.size > 0 &&
    q.readings.size > 0 &&
    common(p.readings, q.readings) === Math.min(p.readings.size, q.readings.size)
  )
}
function preference(c: Candidate) {
  if (c.metric.key === 'cost') return 0
  if (dependencies(c.metric).length > 1) return 2
  return 1
}
export function cohort(s: State, base: Analysis, candidates: Candidate[], level: Level): Scope {
  const { minimumCoverage, minimumOverlap, maximumAxes, maximumProbes } = comparisonPolicy
  const possible = candidates.filter(c => c.trial && c.metric.levels.includes(level))
  const subjects = base.visible.filter(r => !r.paused).map(r => r.entity)
  const total = subjects.length
  const held: Scope['held'] = []
  const defer = (c: Candidate, reason: string) => {
    c.trial = false
    c.hold = reason
    held.push({ key: c.metric.key, reason })
  }
  if (!possible.length) return { metrics: [], held }
  const frames = repeatedFrames(
    candidates.filter(c => c.metric.levels.includes(level)).map(c => c.metric),
    new Set(s.profile.metrics.map(m => m.key)),
  )
  const trial = analyze(s, { ...base.params, estimate: true, level, asOf: base.asOf, metrics: [] })
  const pool: Option[] = []
  for (const [index, candidate] of possible.entries()) {
    const frame = frames.get(candidate.metric.key)
    if (frame) {
      defer(
        candidate,
        '「' + frame.wrapper + '」出现在多个不同量纲中，先确认与「' + frame.shorter + '」的口径差别',
      )
      continue
    }
    if (index >= maximumProbes) {
      defer(candidate, '本次检查的指标数已达上限，暂不加入自动试算')
      continue
    }
    const entry: Option = {
      candidate,
      ids: new Set(),
      conflicts: new Set(),
      readings: new Set(),
      values: new Set(),
      origins: new Set(),
    }
    const m = candidate.metric
    for (const e of subjects) {
      const cell = trial.examine(e, m)
      if (cell.flag === '冲突') entry.conflicts.add(e.id)
      if (cell.val === null || cell.flag === '假设') continue
      entry.ids.add(e.id)
      entry.values.add(cell.val)
      for (const r of cell.used) {
        entry.origins.add(r.origin)
        entry.readings.add(
          JSON.stringify([
            r.doc.id,
            r.claim.target,
            r.claim.quote || r.claim.aiQuote || m.key,
            r.claim.unit,
            r.claim.value,
          ]),
        )
      }
    }
    const n = entry.ids.size
    candidate.coverage = { observed: n, total, conflicts: entry.conflicts.size, minimum: minimumCoverage }
    candidate.rationale += ' 当前层级有可比较读数 ' + n + ' / ' + total + '。'
    if (n < minimumOverlap || entry.values.size < 2 || entry.origins.size < 2) {
      defer(candidate, '当前层级缺少有差异的读数或独立来源')
      continue
    }
    // Derive endpoints from the same current subjects as coverage, never
    // from inactive objects, other levels or a disputed extreme.
    const min = [...entry.values].reduce((a, b) => Math.min(a, b), Infinity)
    const max = [...entry.values].reduce((a, b) => Math.max(a, b), -Infinity)
    const increasing = m.ideal > m.worst
    candidate.metric = { ...m, ideal: increasing ? max : min, worst: increasing ? min : max }
    pool.push(entry)
  }
  if (!pool.length) return { metrics: [], held }
  pool.sort(
    (p, q) =>
      q.ids.size - p.ids.size ||
      preference(p.candidate) - preference(q.candidate) ||
      q.origins.size - p.origins.size ||
      p.candidate.metric.key.localeCompare(q.candidate.metric.key),
  )
  const units = pool.map(o => o.candidate.metric.unit)
  const { rates: dependenciesInData, peers } =
    pool.length > 1 && (units.some(u => u.includes('/')) || new Set(units).size < units.length)
      ? sharedMeasurements(s, trial)
      : { rates: new Map<string, Set<string>>(), peers: new Map<string, Set<string>>() }
  const main = pool[0]
  const broad = main.ids.size >= total * minimumCoverage
  const accepted: Option[] = []
  // When no global axis qualifies, describe only the largest observable
  // subset. A conflict within it leaves a gap, never a numeric reading.
  for (const p of pool) {
    const c = p.candidate
    const shared = common(p.ids, main.ids)
    // A local subset may have one missing reading; that cell keeps its entire
    // uncertainty interval. Never relax the threshold for the global ranking.
    const localMinimum = Math.max(
      minimumOverlap,
      Math.min(main.ids.size - 1, Math.ceil(main.ids.size * minimumCoverage)),
    )
    if (broad && p.ids.size < total * minimumCoverage) {
      defer(
        c,
        '仅覆盖 ' +
          p.ids.size +
          ' / ' +
          total +
          '，低于全组 ' +
          minimumCoverage * 100 +
          '% 的试算要求。只在有读数的对象间核对。',
      )
      continue
    }
    if (!broad && (shared !== p.ids.size || shared < localMinimum)) {
      defer(c, '与本次局部比较范围不同，保留为另一组线索')
      continue
    }
    if (shared < minimumOverlap) {
      defer(c, '与其他试算项的共同对象不足')
      continue
    }
    const implied = dependenciesInData.get(c.metric.key)
    const candidate = pool.find(
      q =>
        implied?.has(q.candidate.metric.key) &&
        (broad
          ? q.ids.size >= total * minimumCoverage
          : q.ids.size === main.ids.size && common(q.ids, main.ids) === main.ids.size),
    )
    const overlap =
      candidate ??
      accepted.find(
        q =>
          dependenciesInData.get(q.candidate.metric.key)?.has(c.metric.key) ||
          peers.get(q.candidate.metric.key)?.has(c.metric.key),
      )
    if (overlap) {
      defer(c, '与「' + overlap.candidate.metric.label + '」存在可复算的读数重叠，暂不重复计权')
      continue
    }
    const preferred = pool.find(
      q =>
        q !== p &&
        preference(q.candidate) < preference(c) &&
        (broad
          ? q.ids.size >= total * minimumCoverage
          : q.ids.size === main.ids.size && common(q.ids, main.ids) === main.ids.size) &&
        dependencies(q.candidate.metric).some(k => dependencies(c.metric).includes(k)),
    )
    const prior = preferred ?? accepted.find(q => duplicates(p, q))
    if (prior) {
      defer(c, '与「' + prior.candidate.metric.label + '」共用基础读数，避免重复计权')
      continue
    }
    if (accepted.length >= maximumAxes) {
      defer(c, '超出本次试算项数，保留为候补')
      continue
    }
    accepted.push(p)
  }
  const metrics = accepted.map(p => ({ ...p.candidate.metric, weight: 1 }))
  const covered = new Set(accepted.flatMap(p => [...p.ids])).size
  const version = createHash('sha256')
    .update(
      JSON.stringify([
        level,
        subjects.map(e => e.id).sort(),
        accepted.map(p => [
          p.candidate.metric.key,
          p.candidate.metric.ideal,
          p.candidate.metric.worst,
          [...p.ids].sort(),
        ]),
      ]),
    )
    .digest('hex')
    .slice(0, 12)
  return {
    metrics,
    held,
    comparison: { kind: broad ? '全组' : '局部', total, covered, version, minimum: minimumCoverage },
  }
}
