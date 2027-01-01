import { asc, median } from './calibration.ts'
import { contrast } from './interaction.ts'
import type { Sample, Reference } from './fit.ts'
import type { Evidence } from '../../../core/model.ts'
function publication(d: Evidence) {
  let place = d.source.trim()
  if (/^https?:/.test(d.url))
    try {
      place = new URL(d.url).hostname.toLowerCase()
    } catch {
      /* use source label */
    }
  const id = JSON.stringify([d.channel, place])
  return id
}
type Stratum = Map<string, number[][]>
// Check for a complete lack of cross-source overlap, and reversals hidden
// by pooling. Absence of a veto is not proof of freedom from confounding.
export function controls(m: Reference) {
  const size = m.joint ? 4 : 2
  const publishers: Stratum = new Map(),
    months: Stratum = new Map()
  const memo = new WeakMap<Evidence, string>()
  const sourceOf = (d: Evidence) => {
    if (!memo.has(d)) memo.set(d, publication(d))
    return memo.get(d)!
  }
  const locations = (r: Sample) =>
    JSON.stringify(
      [r.input?.ref.doc, r.companion?.ref.doc, r.observation.ref.doc]
        .filter((d): d is Evidence => !!d)
        .map(sourceOf),
    )
  function add(group: Stratum, key: string, index: number, y: number) {
    if (!group.has(key))
      group.set(
        key,
        Array.from({ length: size }, () => []),
      )
    group.get(key)![index].push(y)
  }
  function observe(row: Sample, index: number) {
    add(publishers, locations(row), index, row.y)
    add(months, row.observation.date.slice(0, 7), index, row.y)
  }
  function inspect(groups: Stratum, label: string, total: number) {
    const difference = m.joint ? contrast(m.joint.centers) : m.right - m.left
    let clear = 0,
      opposite = 0,
      adequate = 0,
      represented = 0,
      covered = 0
    for (const bins of groups.values()) {
      const n = bins.reduce((s, t) => s + t.length, 0)
      if (n < size * 3) continue
      adequate++
      represented += n
      if (bins.some(b => b.length < 3)) continue
      const values = bins.map(t => median(t.sort(asc)))
      const sign = (m.joint ? contrast(values) : values[1] - values[0]) * difference
      covered += n
      clear++
      if (sign < 0) opposite++
    }
    const hold =
      adequate >= 2 && represented >= total * 0.8 && clear === 0
        ? '分组与' + label + '难以分开，没有足够的同层对照。'
        : clear >= 2 && covered >= total * 0.6 && opposite === clear
          ? '按' + label + '分开后，各可比组都与总体方向相反。'
          : ''
    return { hold, groups: groups.size, clear, opposite }
  }
  function audit(total: number) {
    const source = inspect(publishers, '来源渠道', total),
      calendar = inspect(months, '观测月份', total)
    const hold = source.hold || calendar.hold
    const note =
      '留出组涉及 ' +
      source.groups +
      ' 种来源组合、' +
      calendar.groups +
      ' 个观测月。' +
      (source.groups === 1
        ? '来源集中，尚无跨渠道检验。'
        : '可在同来源内对照 ' + source.clear + ' 组，方向相反 ' + source.opposite + ' 组。')
    return { source, calendar, hold, note }
  }
  return { observe, audit }
}
