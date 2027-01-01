import { fmt } from '../../core/model.ts'
import { descriptiveOnly } from '../../core/housing.ts'
import type { Decision } from './index.ts'
import { duplicatesPair } from '../cognition/hypotheses/overlap.ts'
import type { Book } from '../cognition/hypotheses/index.ts'
import type { Point } from '../cognition/hypotheses/observations.ts'
import { source } from '../cognition/hypotheses/observations.ts'
import { comparisonPolicy } from './cohort.ts'
import { cmp, policy } from '../cognition/hypotheses/calibration.ts'

type Entry = { id: string; name: string; baseline: number; original: Point; added: Point }
const eps = 1e-8

// Weight w is on the additional axis. The cohort and the original scale
// never move, so the first intersection has a closed-form solution. This
// is a deterministic sensitivity check, not an inferential hypothesis.
function scenario(
  rows: Entry[],
  increasing: boolean,
  low: number,
  high: number,
  label: string,
  unit: string,
) {
  const pending = rows.map(item => {
    const fraction = (item.added.value - low) / (high - low)
    const score = 100 * (increasing ? fraction : 1 - fraction)
    return { ...item, score, total: (item.baseline + score) / 2 }
  })
  const winner = pending[0]
  const original = pending.filter(v => Math.abs(v.baseline - winner.baseline) < eps)
  let challenger: typeof winner | undefined,
    threshold = 1
  for (const v of pending) {
    const difference = winner.baseline - v.baseline
    const advantage = v.score - winner.score
    if (advantage <= eps) continue
    const weight = difference / (difference + advantage)
    if (weight < threshold) {
      challenger = v
      threshold = weight
    }
  }
  const ordered = pending.sort((a, b) => b.total - a.total || cmp(a.id, b.id))
  const first = ordered[0]
  const ties = ordered.filter(t => Math.abs(t.total - first.total) < eps)
  const text =
    original.length > 1
      ? '原先有 ' + original.length + ' 项并列首位，无法指定单一翻转点。'
      : !challenger
        ? '只要原项仍有权重，当前首位不变。'
        : '新项权重约为 ' +
          fmt(threshold * 100, 2) +
          '% 时，原首位与「' +
          challenger.name +
          '」同分。再提高时原首位将落后。'
  return {
    increasing,
    direction: label + (increasing ? '偏高' : '偏低'),
    first: first.id,
    original: winner.id,
    count: ties.length,
    priorCount: original.length,
    threshold: original.length > 1 || !challenger ? null : threshold,
    challenger: original.length === 1 ? challenger?.id : undefined,
    description: text,
    summary:
      '各占一半时，' +
      (ties.length > 1 ? ties.length + ' 个对象并列首位，示例为' : '首位为') +
      '「' +
      first.name +
      '」' +
      fmt(first.total, 2) +
      ' 分。',
    examples: [
      ...new Set([winner, first, ...(challenger && original.length === 1 ? [challenger] : [])]),
    ].map(v => ({
      id: v.id,
      name: v.name,
      base: v.baseline,
      score: v.score,
      total: v.total,
      raw: v.added.value,
      formula:
        '原项 ' +
        fmt(v.baseline, 2) +
        ' 分，新项 ' +
        fmt(v.added.value, 5) +
        unit +
        ' 得 ' +
        fmt(v.score, 2) +
        ' 分。等权 ' +
        fmt(v.total, 2) +
        ' 分。',
      refs: [source(v.original, v.name, '原项'), source(v.added, v.name, '备选项')],
    })),
  }
}

// A single cold-start dimension is particularly easy to mistake for a
// recommendation. Show opposing preferences side by side, without turning
// a disputed direction, a repeated formula or a missing value into utility.
export function tradeoffs(d: Decision, b: Book) {
  if (
    !d.trial ||
    d.scope.metrics.length !== 1 ||
    d.official.weight > 0 ||
    d.result.ready.length < policy.minTest
  )
    return []
  const metric = d.scope.metrics[0]
  if (metric.unit.includes('/')) return []
  const base = b.axes.find(a => a.metric.key === metric.key && a.metric.unit === metric.unit)
  if (!base) return []
  const ready = new Map(
    d.result.ready
      .filter(r => !r.paused && r.gate === '通过' && Math.abs(r.lo - r.hi) < eps)
      .map(r => [r.entity.id, r]),
  )
  const units = new Map(b.part.units.filter(u => u.subject).map(u => [u.id, u.subject]))
  const options = new Map(
    d.candidates
      .filter(c => c.direction === '先调查' && !c.adopted && !c.disputes)
      .map(c => [c.metric.key, c]),
  )
  const derived = new Set(b.arithmetic.filter(t => t.vote.state === '支持复现').map(t => t.plan.rate.key))
  const comparisons = []
  for (const axis of b.axes) {
    const { key, label, unit } = axis.metric
    const candidate = options.get(key)
    if (
      !candidate ||
      key === metric.key ||
      unit !== candidate.metric.unit ||
      unit.includes('/') ||
      derived.has(axis.key) ||
      b.overlap.some(t => duplicatesPair(t, [axis.key, base.key])) ||
      descriptiveOnly.includes(key) ||
      key === 'sold' ||
      key === 'bed' ||
      key === 'bedrooms'
    )
      continue
    const rows: Entry[] = []
    let low = Infinity,
      high = -Infinity
    for (const [id, added] of axis.points) {
      const original = base.points.get(id),
        r = ready.get(units.get(id) ?? '')
      if (
        !original ||
        !r ||
        original.date !== added.date ||
        (original.ref.doc.id === added.ref.doc.id && original.quote === added.quote) ||
        !r.cells.some(c => c.metric.key === metric.key && c.val === original.value && c.weight > 0)
      )
        continue
      low = Math.min(low, added.value)
      high = Math.max(high, added.value)
      rows.push({ id: r.entity.id, name: r.entity.name, baseline: r.lo, original, added })
    }
    if (
      rows.length < Math.max(policy.minTest, d.result.ready.length * comparisonPolicy.minimumCoverage) ||
      high <= low
    )
      continue
    rows.sort((a, b) => b.baseline - a.baseline || cmp(a.id, b.id))
    if (rows[0].baseline - rows.at(-1)!.baseline < eps) continue
    comparisons.push({
      key,
      label,
      unit,
      low,
      high,
      coverage: rows.length,
      total: d.result.ready.length,
      title: '如果还考虑「' + label + '」',
      scope:
        '当前只有「' +
        metric.label +
        '」参与探索分。取同日有两项原始读数的 ' +
        rows.length +
        ' / ' +
        d.result.ready.length +
        ' 个对象。' +
        candidate.rule +
        '。',
      explanation:
        '保留原项分数。将新项的 ' +
        fmt(low, 5) +
        ' 至 ' +
        fmt(high, 5) +
        unit +
        ' 线性映射为 0 至 100 分，偏低时反向。两种方向都只是临时假设，门槛与正式排名不变。',
      scenarios: [false, true].map(inc => scenario(rows, inc, low, high, label, unit)),
    })
  }
  return comparisons.sort((a, b) => b.coverage - a.coverage || cmp(a.key, b.key))
}
