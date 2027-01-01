import { fit, pairs, testModel } from './fit.ts'
import type { ModelTest, TimeReview, Sample } from './fit.ts'
import { fitJoint, contrast } from './interaction.ts'
import type { Partition } from './partition.ts'
import { policy } from './calibration.ts'

// Sensitivity to drift, not another independent replication. Use dates of
// the discovery side only for the cutoff. Require the entire subject's
// documents and all paired measurements to be on the appropriate side.
function span(r: Sample) {
  let start = r.observation.date,
    end = start
  const include = (date: string) => {
    if (date < start) start = date
    if (date > end) end = date
  }
  for (const d of r.unit.docs) include(d.date)
  if (r.input) include(r.input.date)
  if (r.companion) include(r.companion.date)
  return { start, end }
}
export function later(r: Sample, cut: string) {
  return r.unit.test && span(r).start > cut
}

export function forward(t: ModelTest, part: Partition, family: number): TimeReview | undefined {
  const p = t.proposal
  if (p.cause.type !== '数值' || p.outcome.document || t.dependency?.exact || t.vote.state !== '支持复现')
    return
  const rows = pairs(part.units, p.cause, p.outcome).map(row => ({ ...span(row), row }))
  const dates = rows
    .filter(r => !r.row.unit.test)
    .map(r => r.end)
    .sort()
  if (!dates.length) return
  const cut = dates[Math.floor((dates.length - 1) / 2)]
  const early = rows.filter(r => !r.row.unit.test && r.end <= cut).map(r => r.row)
  const next = rows.filter(r => r.row.unit.test && r.start > cut).map(r => r.row.unit)
  const overlap = rows.filter(r => r.start <= cut && r.end > cut).length
  if (!next.length) return
  const sizes = { cut, earlier: early.length, later: next.length, overlap }
  const model = p.cause.second
    ? fitJoint(early.map(r => ({ x: r.x, z: r.companion!.value, y: r.y })))
    : fit(early)
  if (!model || next.length < policy.minTest) return { ...sizes, blocked: false }
  const result = testModel({ ...p, model }, { ...part, units: next }, family)
  const diff = (m: typeof model) => (m.joint ? contrast(m.joint.centers) : m.right - m.left)
  const flipped = diff(model) * diff(p.model) < 0
  // A later failure can remove eligibility, never promote an original failure.
  // Low power alone is not evidence for reversal.
  const blocked = result.vote.state === '反向或变差' || (result.vote.state === '支持复现' && flipped)
  return { ...sizes, blocked, result }
}
