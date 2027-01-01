import type { Decision } from '../../engines/decision/index.ts'
import { fmt } from '../../core/model.ts'
import { valueLabel } from '../../core/engine.ts'

const round = (x: number) => Math.round(10 * x) / 10
const name = (label: string) => (label.length > 7 ? label.slice(0, 6) + '…' : label)
const concise = (label: string) => {
  if (label === '购置总成本') return '总成本'
  if (label === '步行到公园') return '公园步行'
  // Keep the quantity visible on a short axis. The full time and definition
  // remain in the tooltip, where they cannot be mistaken for the axis value.
  const measure = label.match(/(?:^|\s)(无障碍绕行增时|出行绕行增时|到达余量|所需服务中断时长)$/)
  return measure ? measure[1].replace(/^(?:所需|无障碍)/, '') : name(label)
}
// Values are the engine's normalized utilities. Do not fill unknown axes with
// zero, display an interval as a point or use polygon area as a score.
export function profileChart(d: Decision) {
  const a = d.result.leader
  if (!a) return
  const b = d.comparison?.right
  const cells = a.cells
    .filter(
      c =>
        c.weight > 0 &&
        c.score !== null &&
        c.val !== null &&
        (c.flag === '确定' || c.flag === '初判') &&
        Number.isFinite(c.score),
    )
    .sort((l, r) => r.weight - l.weight)
  const shared = cells
    .flatMap(c => {
      const other = b?.cells.find(
        x =>
          x.metric.key === c.metric.key &&
          x.val !== null &&
          (x.flag === '确定' || x.flag === '初判') &&
          x.weight > 0 &&
          x.score !== null &&
          Number.isFinite(x.score),
      )
      if (b && !other) return []
      const label =
        c.metric.commute && c.metric.member ? name(c.metric.member + '通勤') : concise(c.metric.label)
      const tip =
        c.metric.label +
        '   ·   权重 ' +
        fmt(100 * c.weight) +
        '%\n' +
        a.entity.name +
        '   ' +
        valueLabel(c) +
        '   /   ' +
        fmt(c.score!) +
        ' 分' +
        (b && other
          ? '\n' + b.entity.name + '   ' + valueLabel(other) + '   /   ' + fmt(other.score!) + ' 分'
          : '')
      return [
        {
          label,
          key: c.metric.key,
          tip,
          score: c.score!,
          second: other?.score ?? null,
          raw: valueLabel(c),
        },
      ]
    })
    .slice(0, 7)
  const n = shared.length
  const cx = 166,
    cy = 120,
    r = 84
  const point = (i: number, ratio: number) => {
    const angle = (2 * Math.PI * i) / n - Math.PI / 2
    return { x: round(cx + ratio * r * Math.cos(angle)), y: round(cy + ratio * r * Math.sin(angle)) }
  }
  const polygon = (values: number[]) =>
    values
      .map((v, i) => {
        const p = point(i, v)
        return (i ? 'L' : 'M') + p.x + ',' + p.y
      })
      .join(' ') + ' Z'
  const axes = shared.map((m, i) => {
    const { x, y } = point(i, 1)
    const text = point(i, 1.23)
    return {
      ...m,
      x,
      y,
      main: point(i, m.score / 100),
      alt: point(i, (m.second ?? 0) / 100),
      l: Math.max(0, Math.min(249, text.x - 41 + (text.x > cx + 18 ? 26 : text.x < cx - 18 ? -26 : 0))),
      t: text.y - 10,
    }
  })
  const radar =
    n >= 3 &&
    shared.filter(v => v.score > 0).length >= 3 &&
    (!b || shared.filter(v => v.second && v.second > 0).length >= 3)
  return {
    name: a.entity.name,
    other: b?.entity.name ?? '',
    radar,
    axes,
    mini: cells.slice(0, 3).map(c => ({
      name: c.metric.label,
      score: c.score,
      value: valueLabel(c),
      flag: c.flag,
      weight: fmt(100 * c.weight) + '%',
    })),
    rings: radar ? [1, 0.75, 0.5, 0.25].map(v => ({ path: polygon(shared.map(() => v)) })) : [],
    line: radar ? polygon(shared.map(v => v.score / 100)) : '',
    second: radar && b ? polygon(shared.map(v => (v.second ?? 0) / 100)) : '',
    note: '按权重展示最多 7 项有明确读数的共同指标。越靠外越符合偏好，外圈为 100 分。悬停查看原值。',
  }
}
