import { analyze, claimDate, claimCheck, claimNature, reasonInactive } from './engine.ts'
import type { Analysis } from './engine.ts'
import { ancestors, hasLocationConflict, validate, toItems, days } from './model.ts'
import type { Claim, Evidence } from './model.ts'

export type ReviewRow = {
  id: string
  index: number
  doc: Evidence
  c: Claim
  title: string
  date: string
  value: string
  nature: string
  problem: string
  info: string
  priority: number
}
export type Decision = { status: '已核实' | '已否定'; date: string }
export type Decisions = Record<string, Decision>
export function reviewQueue(a: Analysis, ids: string[] = []) {
  const scores = new Map<Claim, number>()
  for (const { c, strength } of a.tasks)
    for (const ref of c.used) {
      scores.set(ref.claim, Math.max(scores.get(ref.claim) ?? 0, strength))
    }
  const list: ReviewRow[] = []
  const scope = new Set(ids)
  const metrics = new Map(a.metrics.map(m => [m.key, m]))
  for (const doc of a.source.docs) {
    if ((scope.size && !scope.has(doc.id)) || doc.inactiveAt || doc.check === '已否定') continue
    const location = hasLocationConflict(doc.text, a.source.profile.city)
    doc.claims.forEach((c, index) => {
      if (c.inactiveAt || claimCheck(doc, c) !== '待核实') return
      const e = a.entities.get(c.target)
      const title = e
        ? ancestors(e, a.entities)
            .reverse()
            .map(n => n.name)
            .join(' / ')
        : '对象不存在'
      const date = claimDate(doc, c),
        nature = claimNature(doc, c),
        m = metrics.get(c.key)
      const inactive = reasonInactive(doc, a.asOf, c)
      const problem = !e ? '对象不存在' : location ? '请先核对原文城市' : ''
      const info =
        inactive ||
        (date && m?.maxAge && days(a.asOf, date) > m.maxAge
          ? '已过复核期'
          : c.condition
            ? '仅在条件成立时试算'
            : !m
              ? '尚未用于本层级评分'
              : nature !== '事实' && !(nature === '体验' && m.personal)
                ? '该性质仅供查证'
                : c.personal && !m.personal
                  ? '个人量表未启用'
                  : m.limit !== null
                    ? '涉及硬限制'
                    : '当前计分项')
      const priority = scores.get(c) ?? (m !== undefined && !inactive ? 1 : 0)
      list.push({
        id: doc.id + '_' + index,
        doc,
        index,
        c,
        date,
        nature,
        title,
        problem,
        info,
        priority,
        value: String(c.value) + c.unit,
      })
    })
  }
  return list.sort((x, y) => y.priority - x.priority || y.doc.addedAt - x.doc.addedAt || x.index - y.index)
}
export function previewReview(a: Analysis, queue: ReviewRow[], choices: Decisions) {
  const changed = new Map<string, Evidence>()
  const current = new Map(a.source.docs.map(d => [d.id, d]))
  let confirmed = 0,
    rejected = 0
  for (const row of queue) {
    const choice = choices[row.id]
    if (!choice) continue
    const { doc, c, index } = row
    if (current.get(doc.id) !== doc || doc.claims[index] !== c || claimCheck(doc, c) !== '待核实')
      throw Error('原件已改变，请重新核实')
    const accept = choice.status === '已核实'
    if (accept && row.problem) throw Error(row.problem)
    if (accept && !(row.date || choice.date)) throw Error('请先补充观测日期')
    if (accept) confirmed++
    else rejected++
    const draft = changed.get(doc.id) || { ...doc, claims: doc.claims.slice() }
    draft.claims[index] = {
      ...c,
      check: choice.status,
      ...(accept && !row.date ? { observedOn: choice.date } : {}),
    }
    changed.set(doc.id, draft)
  }
  if (confirmed + rejected !== Object.keys(choices).length) throw Error('核对范围已变，请重新选择')
  const state = { ...a.source, docs: a.source.docs.map(d => changed.get(d.id) ?? d) }
  validate(toItems(state))
  const after = analyze(state, a.params, a.asOf)
  const prev = new Map(a.visible.map(r => [r.entity.id, r]))
  const diffs = after.visible.flatMap(r => {
    const old = prev.get(r.entity.id)
    if (
      !old ||
      (old.match === r.match && old.rank === r.rank && old.verdict === r.verdict && old.signal === r.signal)
    )
      return []
    return [{ before: old, after: r }]
  })
  return { put: [...changed.values()], after, diffs, confirmed, rejected }
}
