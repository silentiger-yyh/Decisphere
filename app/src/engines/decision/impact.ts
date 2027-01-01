import type { Analysis } from '../../core/engine.ts'
import type { Investigation } from '../cognition/investigations.ts'
import { fmt } from '../../core/model.ts'
import { valueLabel } from '../../core/engine.ts'

// Illustrate a hypothetical new dimension in the existing normalized score.
// Keep all previous criteria proportional. No opinion about the real reading.
export function impact(a: Analysis, study: Investigation) {
  if (study.hold || !study.candidate) return '仅供核查，不改变门槛和排序。'
  const m = study.candidate.metric
  if (!study.affected.length) return '未指向具体候选，暂不推演排名。'
  const target = a.rows.find(r => study.affected.includes(r.entity.id))
  if (!target) return '请先定位比较对象。'
  const current = target.cells.find(c => c.metric.key === m.key)
  if (current && !study.candidate.adopted)
    return '同一指标已在探索试算中，不能再次增加权重。正式采用前请先核对实测和家庭偏好。'
  if (study.candidate.adopted) {
    const c = current
    if (!c) return '已有同一规则。它在当前比较中未启用，请检查层级、权重或硬门槛。'
    return (
      target.entity.name +
      ' · ' +
      valueLabel(c) +
      '，' +
      (c.score === null
        ? '贡献尚未确定，范围为 ' + fmt(c.lo) + '–' + fmt(c.hi) + ' 分。'
        : '当前贡献 ' + fmt(c.lo, 2) + ' 分，' + c.flag + '。') +
      '点击评分依据可查实际观测。'
    )
  }
  if (target.gate !== '通过' || target.paused)
    return '该候选还有硬限制待处理或已暂放，新指标无法解除现有门槛。'
  if (study.affected.length !== 1 || a.ready.length < 2 || !target.rank || !a.weight)
    return '先为两个可比候选收集同口径实测，再判断排序变化。'
  const opponent = a.ready.find(row => row !== target)
  if (!opponent) return '还缺可比较的另一项。'
  const [first, other] = target === a.leader ? [target, opponent] : [opponent, target]
  const gap = first.lo - other.lo
  const need = gap * 9
  const label =
    '只比较' +
    first.entity.name +
    '与' +
    other.entity.name +
    '，按现有下界，假设新项占总权重 10%，原权重同比缩至 90%。'
  const effect =
    need > 100 + 1e-7
      ? '仅靠这一项无法逆转。'
      : need >= 100 - 1e-7
        ? '新项相差 100 分也只能追平。'
        : need <= 1e-7
          ? '现有下界相同，新项单项分较高的一方将领先。'
          : other.entity.name + '在新项上需要领先约 ' + fmt(need, 2) + ' 分才能追平，超过这个差值才会反超。'
  const relative = a.weight / 9
  const equivalent =
    !a.params?.estimate && relative >= 0.001 && relative <= 10000
      ? '原权重合计 ' + fmt(a.weight, 3) + '，本例新项相对权重约为 ' + fmt(relative, 3) + '。'
      : ''
  return label + effect + equivalent + '这是敏感性试算，未改变家庭规则。'
}
