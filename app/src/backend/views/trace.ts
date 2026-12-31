import { z } from 'zod'
import { planImpact, routes } from '../../core/traces.ts'
import { valueLabel, reasonInactive } from '../../core/engine.ts'
import { LocalError } from '../persistence/storage.ts'
import type { Store } from '../persistence/storage.ts'
import type { Snapshot } from '../application/project.ts'
import { key } from '../application/intake.ts'

const options = z.object({
  id: key,
  tab: z.enum(['关联路径', '条件推演', '历史引用']).default('关联路径'),
  offset: z.number().int().nonnegative().default(0),
})
export function trace(store: Store, sid: string, p: Snapshot, args: unknown) {
  const { id, offset, tab } = options.parse(args)
  const a = p.decision.result,
    obj = a.entities.get(id)
  if (!obj) throw new LocalError('找不到这个对象。')
  const name = (id: string) => a.entities.get(id)?.name || ''
  const page = <T>(rows: T[]) => ({
    tab,
    name: obj.name,
    total: rows.length,
    rows: rows.slice(offset, offset + 12),
    prev: offset ? Math.max(0, offset - 12) : -1,
    next: offset + 12 < rows.length ? offset + 12 : -1,
    plan: obj.kind === '规划',
  })
  if (tab === '历史引用') {
    const history = store.references(sid, id)
    return {
      ...page(
        history.map(h => ({
          rev: h.rev,
          date: h.date,
          until: h.to,
          title: h.title,
          summary: h.removed
            ? '此版本移除了引用'
            : h.docs + ' 份原件、' + h.scenarios + ' 个情景直接引用该对象',
          examples: h.examples,
        })),
      ),
      note: '版本按引用发生变化的时间排列。引用本身不代表得分改变，可打开当时的分析复算。',
    }
  }
  if (tab === '条件推演') {
    if (obj.kind !== '规划') throw new LocalError('只有规划对象才能作为条件启用。')
    const result = planImpact(a, id)
    const rows = result.effects.flatMap(effect => {
      const cells = effect.cells.filter(c =>
        c.before.refs.some(r => r.claim.condition === id && !reasonInactive(r.doc, a.asOf, r.claim)),
      )
      if (!cells.length) return []
      return [
        {
          id: effect.before.entity.id,
          title: effect.before.entity.name,
          summary:
            effect.before.match +
            ' → ' +
            effect.after.match +
            ' 分   ·   ' +
            (effect.before.gate === effect.after.gate
              ? '门槛仍为' + effect.after.gate
              : effect.before.gate + ' → ' + effect.after.gate),
          details: cells.map(c => ({
            path: c.via.map(t => t.name).join(' → '),
            body:
              c.before.metric.label +
              ' ' +
              valueLabel(c.before) +
              ' → ' +
              valueLabel(c.after) +
              '   ·   ' +
              c.after.reason,
            doc: c.before.refs.find(
              r => r.claim.condition === id && !reasonInactive(r.doc, a.asOf, r.claim),
            )!.doc.id,
          })),
        },
      ]
    })
    return {
      ...page(rows),
      note:
        '仅在这次假设中' +
        (result.active ? '停用' : '启用') +
        '该规划。' +
        (a.firstKey === result.after.firstKey
          ? '重算后领先项不变。'
          : '领先项从 ' + (a.headline || '暂无') + ' 变为 ' + (result.after.headline || '暂无') + '。') +
        '缺少条件读数的关系不产生分值。',
    }
  }
  const predicted = routes(a, id),
    backward = routes(a, id, true)
  const rows = [
    { ...backward, reverse: true },
    { ...predicted, reverse: false },
  ].flatMap(x =>
    x.paths.map(path => ({
      id: path.end.id,
      title: path.end.name,
      summary:
        (x.reverse ? '依赖的上游' : '可能受影响的下游') +
        '   ·   ' +
        path.steps.length +
        ' 步' +
        (path.steps.some(e => e.pending) ? '   ·   含待核实关系' : ''),
      details: path.steps.map(e => ({
        path: name(e.from) + '  →  ' + e.verb + '  →  ' + name(e.to),
        doc: e.doc.id,
        body:
          (e.condition ? '前提为「' + name(e.condition) + '」。' : '') +
          (e.pending ? '待核实。' : '') +
          (e.note || e.doc.title),
      })),
    })),
  )
  return {
    ...page(rows),
    note:
      '只沿明确记录的关系、条件和可继承读数追溯，每个端点取一条最短路径。' +
      (predicted.limited || backward.limited ? '展示到第五步。' : '') +
      '关联不能直接证明因果。',
  }
}
