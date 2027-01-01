import type { Analysis, RecordRef, Row } from '../../core/engine.ts'
import { claimDate, claimCheck, reasonInactive, valueLabel } from '../../core/engine.ts'
import { attention } from '../../core/archive.ts'
import { fmt, unique } from '../../core/model.ts'
import { planImpact } from '../../core/traces.ts'
import { minimalRelaxations } from '../../core/robustness.ts'
import type { Anchor } from './indicators.ts'
import type { Finding } from './relations.ts'

function cite(r: RecordRef, role: string): Anchor {
  return {
    doc: r.doc.id,
    subject: r.doc.title,
    date: claimDate(r.doc, r.claim),
    quote: r.claim.aiQuote || r.claim.quote || r.doc.text.slice(0, 220),
    role,
  }
}
function support(r: Row) {
  return r.cells
    .filter(c => c.val !== null && c.used.length)
    .sort((x, y) => Number(y.metric.limit !== null) - Number(x.metric.limit !== null) || y.lo - x.lo)
    .slice(0, 5)
    .map(c => cite(c.used[0], c.metric.label + ' ' + valueLabel(c)))
}
export function alerts(a: Analysis): Finding[] {
  const items: Finding[] = []
  for (const t of attention(a).slice(0, 10)) {
    const c = t.cell,
      topic = t.row.entity.name + ' · ' + c.metric.label
    const refs = (
      t.expired
        ? c.refs.filter(r => r.skip.startsWith('已过'))
        : c.used.filter(r => claimCheck(r.doc, r.claim) === '已核实')
    ).slice(0, 3)
    if (!refs.length) continue
    items.push({
      type: '到期提醒',
      title: topic + (t.expired ? ' 需要更新' : ' 将到期'),
      body:
        (t.expired
          ? '资料已过复核期或有效期。'
          : '有效至 ' + t.end + '。若没有新资料，从 ' + t.next + ' 起，') +
        (t.gate ? '该硬门槛需要重新核对。' : '这项最多影响 ' + fmt(c.weight * 100) + ' 分。'),
      action: '补充同口径的新证据。再次打开、收藏或抓取相同网页都不会续期。',
      subjects: [t.row.entity.id],
      priority: t.lead ? 98 : 77,
      anchors: refs.map(r => cite(r, t.expired ? '曾用快照' : '当前读数')),
    })
  }
  // Paused candidates never move back into the shortlist without a user decision.
  for (const row of a.rows
    .filter(
      r =>
        r.paused &&
        !r.entity.pause &&
        r.verdict === '可比较' &&
        r.pros.length &&
        (!a.leader || r.lo >= a.leader.lo - 1e-7),
    )
    .slice(0, 6)) {
    items.push({
      type: '值得重看',
      title: row.entity.name + ' 暂放中，现有读数已可比较',
      body:
        '按当前条件可得 ' +
        row.match +
        ' 分，' +
        (a.leader ? '下界不低于当前领先对象。' : '当前清单中还没有可排序对象。') +
        '该对象仍在暂放清单中。',
      action: '核对当初暂放的理由是否还成立，在对比推演中勾选纳入暂放对象。',
      subjects: [row.entity.id],
      priority: 94,
      anchors: support(row),
    })
  }
  for (const option of minimalRelaxations(a).slice(0, 3)) {
    const r = option.rows[0]
    items.push({
      type: '门槛分析',
      priority: 96,
      title: '全部未过门槛，' + r.entity.name + ' 差多少？',
      body:
        option.changes
          .map(
            c =>
              c.metric.label +
              '需放宽 ' +
              fmt(Math.abs(c.val! - c.metric.limit!), 3) +
              c.metric.unit +
              ' 至 ' +
              valueLabel(c),
          )
          .join('，') + '。按现有读数其余门槛均可通过。',
      action: '仅展示最小可行变化，不修改家庭要求。可保持现有限制并继续寻找候选。',
      subjects: option.rows.slice(0, 6).map(row => row.entity.id),
      anchors: option.changes.slice(0, 5).map(c => cite(c.used[0], c.metric.label)),
    })
  }
  // Bounded counterfactuals. Rank plans by the number of affected cells,
  // and never use ungrounded co-mentions as numerical causal links.
  const plans = new Map<string, number>()
  for (const row of a.visible)
    for (const c of row.cells) {
      const ids = unique(
        c.refs
          .filter(r => !reasonInactive(r.doc, a.asOf, r.claim) && r.claim.condition)
          .map(r => r.claim.condition),
      )
      for (const id of ids) plans.set(id, (plans.get(id) ?? 0) + 1)
    }
  for (const [key] of [...plans].sort((x, y) => y[1] - x[1]).slice(0, 6)) {
    if (a.entities.get(key)?.kind !== '规划') continue
    const { effects, after } = planImpact(a, key)
    const visible = effects.filter(t => !t.before.paused && t.cells.some(c => c.changed))
    if (!visible.length) continue
    const keyChanged = a.firstKey !== after.firstKey
    const focus = visible.find(v => v.after.rank === 1) || visible[0]
    const cell = focus.cells.find(c => c.changed)!
    const anchors = cell.after.used
      .filter(r => r.claim.condition === key)
      .slice(0, 3)
      .map(r => cite(r, '假设成立时'))
    if (!anchors.length) continue
    if (cell.before.used[0]) anchors.push(cite(cell.before.used[0], '现状对照'))
    const verdict = keyChanged
      ? '领先项从 ' + (a.headline || '暂无') + ' 变为 ' + (after.headline || '暂无') + '。'
      : '不会改变当前领先项。'
    items.push({
      type: '条件推断',
      priority: keyChanged ? 96 : 81,
      title: '如果「' + a.entities.get(key)!.name + '」兑现，会影响谁？',
      body:
        visible.length +
        ' 个候选有变化。' +
        focus.before.entity.name +
        ' 的' +
        cell.before.metric.label +
        '由 ' +
        valueLabel(cell.before) +
        ' 变为 ' +
        valueLabel(cell.after) +
        '，匹配分 ' +
        focus.before.match +
        ' → ' +
        focus.after.match +
        '。' +
        verdict,
      action: '请分别查证规划兑现时间、适用范围和条件读数。此结果仅供推演。',
      subjects: [key, ...visible.slice(0, 5).map(v => v.before.entity.id)],
      anchors,
    })
  }
  return items
}
