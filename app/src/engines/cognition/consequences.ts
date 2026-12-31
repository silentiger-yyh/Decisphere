import { bound, claimDate, claimCheck, differences, valueLabel, crossover } from '../../core/engine.ts'
import type { Analysis, Cell, RecordRef } from '../../core/engine.ts'
import { unique, fmt } from '../../core/model.ts'
import type { Finding } from './relations.ts'
import type { Anchor } from './indicators.ts'

function citation(r: RecordRef, role: string): Anchor {
  return {
    subject: r.doc.title,
    doc: r.doc.id,
    date: claimDate(r.doc, r.claim),
    quote: r.claim.aiQuote || r.claim.quote || r.doc.text.slice(0, 240),
    role,
  }
}
function one(c: Cell) {
  return c.used.find(r => claimCheck(r.doc, r.claim) === '已核实') ?? c.used[0]
}
function direction(v: number) {
  return v > 0 ? '多 ' + fmt(v, 2) : '少 ' + fmt(-v, 2)
}

// Compute consequences from the same cells as the ranking. Use original evidence,
// never the prose produced by a language model, to derive the deltas.
export function consequences(a: Analysis): Finding[] {
  const result: Finding[] = []
  for (const row of a.visible) {
    const id = row.entity.id
    for (const c of row.cells) {
      if (c.flag !== '冲突') continue
      const reps = new Map<number, RecordRef>()
      for (const r of c.used) if (!reps.has(r.claim.value)) reps.set(r.claim.value, r)
      if (reps.size < 2) continue
      const ranges =
        c.metric.limit !== null
          ? '硬门槛为 ' + bound(c.metric) + '。'
          : '该项最多贡献 ' + fmt(c.hi, 2) + ' 分。'
      const affects = a.leader && row.hi + 1e-7 >= a.leader.lo && !row.blocked.length
      const same = unique(c.used.map(t => t.origin)).length === 1
      result.push({
        type: '冲突',
        title: row.entity.name + '的' + c.metric.label + '待核对',
        priority: affects ? 110 : 96,
        key: c.metric.key,
        body:
          c.reason +
          '。' +
          ranges +
          (affects ? '核实后，这项可能改变领先顺序。' : '') +
          (same ? '不同读数来自同一来源链。' : ''),
        action: '核对原始日期与统计范围，分别确认或停用有问题的观测。',
        subjects: [id],
        anchors: [...reps.values()]
          .slice(0, 6)
          .map(t => citation(t, fmt(t.claim.value, 3) + t.claim.unit + ' · ' + claimCheck(t.doc, t.claim))),
      })
    }
  }
  const lead = a.leader
  if (!lead) return result
  for (const second of a.ready.slice(1, 5)) {
    const diff = differences(lead, second).filter(
      t =>
        t.a.val !== null && t.b.val !== null && t.a.weight && Math.abs(t.lo) > 0.01 && one(t.a) && one(t.b),
    )
    const better = diff.find(v => v.lo > 0),
      worse = diff.find(v => v.lo < 0)
    if (!better || !worse) continue
    const describe = (v: typeof better) => {
      const change = v.a.val! - v.b.val!
      return (
        (v.a.metric.commute ? v.a.metric.member + '上班' : v.a.metric.label) +
        direction(change) +
        ' ' +
        v.a.metric.unit +
        '，' +
        (v.lo > 0 ? '多得 ' : '少得 ') +
        fmt(Math.abs(v.lo), 2) +
        ' 分'
      )
    }
    const anchors = [better, worse].flatMap(v => [
      citation(one(v.a), lead.entity.name + ' · ' + valueLabel(v.a)),
      citation(one(v.b), second.entity.name + ' · ' + valueLabel(v.b)),
    ])
    const changes = crossover(lead, second)[0]
    const action = changes
      ? '保持其他权重比例不变，' +
        changes.metric.label +
        '占比调到 ' +
        fmt(changes.share * 100, 2) +
        '% 左右，两者同分。再提高这项权重，对' +
        changes.winner +
        '更有利。'
      : '对照两项指标的读数与权重，缺失项仍可能改变顺序。'
    result.push({
      type: '条件推断',
      title: lead.entity.name + '与' + second.entity.name + '各有什么代价？',
      body:
        '按当前' +
        (a.params?.estimate ? '试算' : '核实') +
        '口径，选择' +
        lead.entity.name +
        '，' +
        describe(better) +
        '。代价是' +
        describe(worse) +
        '。',
      priority: 90,
      action,
      subjects: [lead.entity.id, second.entity.id],
      anchors,
    })
  }
  return result
}
