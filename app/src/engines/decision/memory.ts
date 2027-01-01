import { createHash } from 'node:crypto'
import { bound, valueLabel } from '../../core/engine.ts'
import { fmt, unique } from '../../core/model.ts'
import type { Entity, Profile } from '../../core/model.ts'
import type { Decision } from './index.ts'
import { movement } from './movement.ts'

export function pauseRecord(d: Decision, id: string, why: string): NonNullable<Entity['pause']> {
  const a = d.official,
    row = a.rows.find(r => r.entity.id === id)
  return {
    rev: d.revision,
    date: d.date,
    level: d.level,
    why,
    match: row?.match || '—',
    score: row?.verdict === '可比较' && a.weight ? row.lo : null,
    rival: a.ready.find(r => r.entity.id !== id && r.rank)?.lo ?? null,
    barriers:
      row?.cells
        .filter(c => c.gate !== '通过')
        .map(c => ({
          key: c.metric.key,
          label: c.metric.label,
          unit: c.metric.unit,
          limit: bound(c.metric),
          gate: c.gate,
          was:
            c.flag === '冲突'
              ? '冲突读数 ' +
                unique(c.used.map(r => fmt(r.claim.value, 3) + r.claim.unit))
                  .slice(0, 4)
                  .join(' / ')
              : valueLabel(c),
          doc: c.used[0]?.doc.id || '',
        })) ?? [],
  }
}

// Check the formal cohort, including its hidden rows. A changed exploratory score is
// insufficient. Dismissals attach to a transition, never to a revision number.
export function reconsider(d: Decision) {
  const a = d.official
  return a.rows.flatMap(row => {
    const at = row.entity.pause
    if (
      !row.paused ||
      !at ||
      at.level !== d.level ||
      row.gate !== '通过' ||
      row.entity.generated ||
      d.revision <= at.rev
    )
      return []
    const byKey = new Map(row.cells.map(c => [c.metric.key, c]))
    const changes = at.barriers.flatMap(old => {
      const now = byKey.get(old.key)
      const lifted = !now || now.metric.limit === null
      if (!lifted && (now.flag !== '确定' || !now.used.length || old.unit !== now.metric.unit)) return []
      const condition = lifted ? '已取消这项硬限制' : valueLabel(now!) + '，要求 ' + bound(now!.metric)
      const changed = lifted || bound(now!.metric) !== old.limit
      const reading = !lifted && valueLabel(now!) !== old.was
      const kind = changed ? (reading ? '读数和要求' : '家庭要求') : '核实读数'
      return [
        {
          key: old.key,
          kind,
          oldDoc: old.doc,
          doc: lifted ? '' : now!.used[0].doc.id,
          description:
            old.label +
            ' · 当时' +
            old.was +
            '（' +
            old.gate +
            '，要求 ' +
            old.limit +
            '），现在' +
            (lifted ? '' : '为 ') +
            condition +
            '。',
        },
      ]
    })
    if (changes.length !== at.barriers.length) return []
    const passed = changes.length > 0
    const caughtUp =
      at.score !== null &&
      row.verdict === '可比较' &&
      a.leader &&
      row.lo >= a.leader.lo - 1e-7 &&
      ((at.rival !== null && at.score < at.rival - 1e-7) || row.lo > at.score + 1e-7)
    if (!passed && !caughtUp) return []
    const why = passed
      ? '暂放时未通过或待核的门槛已解除'
      : '核实口径下，从 ' +
        fmt(at.score!) +
        ' 分下界变为 ' +
        fmt(row.lo) +
        ' 分，已追平或超过当前第一项的下界 ' +
        fmt(a.leader!.lo) +
        ' 分'
    const token = createHash('sha256')
      .update(
        JSON.stringify([
          at.rev,
          row.entity.id,
          changes.map(x => [x.key, x.description]),
          passed ? null : row.lo,
        ]),
      )
      .digest('hex')
    if (token === at.seen) return []
    const missing = row.gaps.map(c => c.metric.label)
    return [
      {
        id: row.entity.id,
        name: row.entity.name,
        rev: at.rev,
        date: at.date,
        reason: at.why,
        why,
        token,
        changes,
        before: at.match,
        after: row.match,
        remaining: missing.length
          ? '仍缺 ' +
            missing.slice(0, 4).join('、') +
            (missing.length > 4 ? ' 等 ' + missing.length + ' 项' : '') +
            '。'
          : row.verdict === '可比较'
            ? '现有规则下可比较。'
            : '尚不足以排序。',
      },
    ]
  })
}

export function recordJudgment(d: Decision, note: string): NonNullable<Profile['judgment']> {
  const row = d.result.leader || d.checks[0]?.r || d.result.visible[0]
  const anchors = row
    ? [...row.blocked, ...row.pending, ...row.pros, ...row.gaps]
        .flatMap(c =>
          c.used.slice(0, 2).map(r => ({ doc: r.doc.id, label: c.metric.label, reading: valueLabel(c) })),
        )
        .slice(0, 8)
    : []
  return {
    rev: d.revision + 1,
    date: d.date,
    level: d.level,
    rule: d.ruleVersion,
    basis: d.basis,
    match: row?.match ?? '—',
    subject: row?.entity.id || '',
    title: d.title,
    rationale: d.rationale.slice(0, 12000),
    next: d.action.slice(0, 3000),
    note,
    anchors,
  }
}

// A revision lacking a checkpoint can be replayed but cannot attest to a past recommendation.
export function compareJudgments(then: Decision, now: Decision) {
  const a = then.result,
    b = now.result,
    record = a.source.profile.judgment
  const original = record?.rev === then.revision ? record : undefined
  const sameSubject = a.level === b.level && a.firstKey && a.firstKey === b.firstKey && a.leader
  const sameRule = original?.rule === now.ruleVersion
  const note = original
    ? sameRule
      ? '当时保存的判断与下方重算结果使用同一规则版本。'
      : '规则版本从 ' +
        original.rule +
        ' 变为 ' +
        now.ruleVersion +
        '。下方归因使用现行算法回算，无法还原旧算法的独立影响。'
    : '此版本没有保存当时的判断。仅用现行算法和该版资料、家庭规则、日期回算。'
  return {
    original,
    note,
    comparison: movement(then, now),
    today: now.title,
    score: b.leader?.match || '—',
    date: now.date,
    stable: sameSubject ? '两次回算的领先对象相同。' : '',
    family:
      a.source.profile.goals === b.source.profile.goals
        ? '家庭目标文字未变。'
        : '家庭目标文字已修改，只有录入为规则的要求参与计算。',
    goals: a.source.profile.goals,
    earlier: a.source.profile.finalNote,
    selected: a.entities.get(a.source.profile.decided)?.name || '',
  }
}
