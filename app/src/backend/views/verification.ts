import { z } from 'zod'
import { number } from '../application/edit.ts'
import { LocalError } from '../persistence/storage.ts'
import type { Decision } from '../../engines/decision/index.ts'
import type { CheckPlan } from '../../engines/decision/verification.ts'
import { testReadings } from '../../engines/decision/verification.ts'
import { bound } from '../../core/engine.ts'
import type { Analysis, Row } from '../../core/engine.ts'
import { fmt, unique } from '../../core/model.ts'
import type { Snapshot } from '../application/project.ts'

// Scores display a single decimal, but sorting and equality use full values.
// Keep this distinction visible when a trial crosses a very narrow threshold.
export function smallLead(a: Analysis, subject?: Row) {
  const [first, second] = a.ready
  if (!second || a.tie || !first.rank || (subject && subject !== first && subject !== second)) return ''
  const gap = first.lo - second.lo
  if (gap >= 0.1 - 1e-7) return ''
  const amount = gap < 0.001 ? '不足 0.001' : '约 ' + fmt(gap, 3)
  return '前两名下界相差' + amount + ' 分，按未舍入分数排序。'
}

export function checkCard(x: CheckPlan, p: Snapshot) {
  const { r, c } = x
  const refs = c.used.length ? c.used : c.refs
  return {
    id: r.entity.id,
    key: c.metric.key,
    doc: refs[0]?.doc.id || '',
    tag: x.tag,
    flag: c.flag,
    title: r.entity.name + ' · ' + c.metric.label,
    text: x.explain,
    why: x.why,
    good: x.good,
    bad: x.bad,
    evidence: unique(refs.map(v => v.doc))
      .slice(0, 4)
      .map(d => ({ doc: d.id, title: d.title })),
    canMeasure:
      r.entity.kind === p.s.profile.level && p.s.profile.metrics.some(m => m.key === c.metric.key),
    current:
      '当前 ' +
      r.match +
      ' 分 · ' +
      r.gate +
      ' · 本项贡献 ' +
      fmt(c.lo, 2) +
      (c.lo !== c.hi ? '–' + fmt(c.hi, 2) : '') +
      ' 分',
    inputs: x.readings.map(v => ({
      key: v.metric.key,
      label: v.metric.label,
      unit: v.unit,
      bound: bound(v.metric),
      options: unique(
        v.used.filter(y => y.claim.key === v.metric.key).map(y => String(y.claim.value)),
      ).slice(0, 6),
    })),
  }
}
// Joint tasks can have two entry points. Preserve both in the full list and
// keep room on the home page for a different investigation.
export function firstChecks(d: Decision) {
  const shown = new Set<string>()
  const result: CheckPlan[] = []
  for (const x of d.checks) {
    const fingerprint = JSON.stringify([x.r.entity.id, x.tag, x.readings.map(v => v.metric.key).sort()])
    if (shown.has(fingerprint)) continue
    shown.add(fingerprint)
    result.push(x)
    if (result.length === 3) break
  }
  return result
}

export function allChecks(d: Decision, p: Snapshot, start: number) {
  const size = 16
  const n = d.checks.length
  const offset = Math.min(start, Math.max(0, Math.floor((n - 1) / size) * size))
  return {
    total: n,
    offset,
    prev: offset ? offset - size : -1,
    next: offset + size < n ? offset + size : -1,
    rows: d.checks.slice(offset, offset + size).map(x => checkCard(x, p)),
  }
}
const input = z.object({
  id: z.string(),
  entries: z
    .array(z.object({ key: z.string(), value: number }))
    .min(1)
    .max(12),
  revision: z.number().int(),
})
export function checkTrial(d: Decision, args: unknown) {
  const { entries, id, revision } = input.parse(args)
  if (revision !== d.revision) throw new LocalError('资料已经更新，请重新打开优先核实。', 409)
  try {
    const { r, row, next, remaining, shared } = testReadings(d.result, id, entries)
    const pending = remaining[0]
    const note =
      row.gate === '拦截'
        ? '触发硬门槛，该候选已拦截。'
        : row.gate === '待核'
          ? '还有硬门槛待核实。'
          : pending
            ? pending.c.metric.label + ' · ' + pending.reason
            : next.contenders.length
              ? next.contenders
                  .slice(0, 2)
                  .map(v => v.entity.name)
                  .join('、') +
                (next.contenders.length > 2 ? '等 ' + next.contenders.length + ' 项' : '') +
                '仍可能追平或反超。'
              : '本项已代入，实际读数仍需核实。'
    const range = r.match + ' → ' + row.match
    return {
      range,
      gate: row.gate,
      leader: next.headline || '暂无',
      tie: next.tie,
      shared: shared.length,
      summary:
        '假设成立时，' +
        row.entity.name +
        ' ' +
        range +
        '。' +
        (next.leader ? (next.tie ? '下界并列' : '下界领先') + ' · ' + next.headline : '暂无可比较的候选') +
        '。' +
        smallLead(next, row) +
        note +
        (shared.length ? '同步影响 ' + shared.length + ' 个共用读数的候选。' : '') +
        '未保存。',
    }
  } catch (e) {
    throw new LocalError(e instanceof Error ? e.message : '无法试算该值。')
  }
}
