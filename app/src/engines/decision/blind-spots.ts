import { ancestors, unique } from '../../core/model.ts'
import { reasonInactive, claimDate } from '../../core/engine.ts'
import type { Decision } from './index.ts'

// Never extrapolate to a population outside the workspace. A parent document
// supplies context, not an implicit observation about every dwelling.
export function blindSpots(d: Decision) {
  const a = d.result,
    days = new Set<string>(),
    active = new Set<string>()
  const channels = new Set<string>()
  let undated = 0,
    expired = 0,
    unplaced = 0
  for (const doc of a.source.docs) {
    const why = reasonInactive(doc, a.asOf)
    if (why === '已过有效期') expired++
    if (why) continue
    active.add(doc.id)
    if (doc.date) days.add(doc.date)
    else undated++
    channels.add(doc.channel)
    if (
      !doc.targets.length &&
      !doc.claims.some(c => !reasonInactive(doc, a.asOf, c)) &&
      !doc.edges.some(e => e.check !== '已否定')
    )
      unplaced++
  }

  const regions = new Map<string, { name: string; total: number; covered: number }>()
  const regionUnknown = '未标板块'
  const priority = new Map<string, number>()
  d.checks.forEach((x, i) => {
    if (!priority.has(x.r.entity.id)) priority.set(x.r.entity.id, i)
  })
  const byMetric = new Map(
    a.metrics.map(m => [
      m.key,
      { label: m.label, total: 0, firm: 0, hard: m.limit !== null, conflicts: 0, expired: 0 },
    ]),
  )
  const rows = a.visible
    .map(r => {
      const id = r.entity.id
      const region = ancestors(r.entity, a.entities).find(e => e.kind === '板块')
      const area = regions.get(region?.id || '') ?? {
        name: region?.name || regionUnknown,
        total: 0,
        covered: 0,
      }
      area.total++
      const docs = (a.byEntity.get(id) ?? []).filter(
        doc =>
          active.has(doc.id) &&
          (doc.targets.includes(id) ||
            doc.claims.some(c => c.target === id && !reasonInactive(doc, a.asOf, c)) ||
            doc.edges.some(e => (e.from === id || e.to === id) && e.check !== '已否定' && !e.condition)),
      )
      if (docs.length) area.covered++
      regions.set(region?.id || '', area)
      const chains = new Set(docs.map(doc => a.group.get(doc.id)))
      const positive = new Set<string>(),
        risk = new Set<string>()
      const dates = new Set<string>()
      for (const doc of docs) {
        if (doc.date) dates.add(doc.date)
        for (const e of doc.edges)
          if (e.check !== '已否定' && !e.condition && (e.from === id || e.to === id)) {
            if (e.polarity === '利好') positive.add(a.group.get(doc.id)!)
            if (e.polarity === '风险') risk.add(a.group.get(doc.id)!)
          }
      }
      const firm = r.cells.filter(c => c.flag === '确定')
      const basis = new Set(
        firm.flatMap(c =>
          c.used
            .filter(t => !t.autoScope && (t.claim.check ?? t.doc.check) === '已核实')
            .map(t => t.origin),
        ),
      )
      const observations = new Set(
        firm.flatMap(c => c.used.map(v => claimDate(v.doc, v.claim))).filter(Boolean),
      )
      for (const c of r.cells) {
        const v = byMetric.get(c.metric.key)!
        v.total++
        if (c.flag === '确定') v.firm++
        if (c.flag === '冲突') v.conflicts++
        if (c.flag === '过期') v.expired++
      }
      const critical = priority.get(id)
      const check = critical === undefined ? undefined : d.checks[critical]
      const gaps: string[] = []
      if (!docs.length) gaps.push('没有直接指向该候选的有效资料')
      if (basis.size === 1) gaps.push('核实读数只来自一条来源链')
      if (!risk.size) gaps.push(positive.size ? '仅有利好标注，缺少相反线索' : '没有风险标注，风险仍未知')
      if (!positive.size && risk.size) gaps.push('仅有风险标注，应寻找反例或缓解措施')
      if (observations.size === 1) gaps.push('已用观测集中在同一天')
      const stale = r.cells.filter(c => c.flag === '过期')
      if (stale.length)
        gaps.push(
          '过期待复核 ' +
            stale
              .slice(0, 3)
              .map(c => c.metric.label)
              .join('、'),
        )
      const action = check
        ? '优先核对' + check.c.metric.label + '。' + check.explain
        : r.blocked.length
          ? '先确认拦截项是否仍成立，暂缓补齐次要资料。'
          : !docs.length
            ? '补一份直接指向该候选的原始材料。'
            : basis.size === 1
              ? '找与现有来源无关的现场记录或原始文件复核。'
              : !risk.size
                ? '查看现有原文有无遗漏的负面条件，再按实际使用时段核实。'
                : !positive.size
                  ? '查找支持不同结论的独立材料。'
                  : observations.size === 1
                    ? '换一个实际使用日期复测，检查结论能否复现。'
                    : '定期复查关键读数的有效期。'
      return {
        id,
        name: r.entity.name,
        region: area.name,
        firm: firm.length,
        total: r.cells.length,
        dates: dates.size,
        docs: docs.length,
        chains: chains.size,
        positive: positive.size,
        risk: risk.size,
        gaps,
        action,
        critical,
        blocked: r.gate === '拦截',
        leader: r.rank === 1,
        score: r.match,
        sources: unique([...stale.flatMap(c => c.refs.map(v => v.doc)), ...docs])
          .slice(0, 3)
          .map(v => ({ id: v.id, title: v.title })),
      }
    })
    .sort(
      (x, y) =>
        Number(x.blocked) - Number(y.blocked) ||
        (x.critical ?? Infinity) - (y.critical ?? Infinity) ||
        Number(y.leader) - Number(x.leader) ||
        y.gaps.length - x.gaps.length,
    )
  const unknown = regions.get('')?.total || 0,
    regionsKnown = regions.size - Number(unknown > 0)
  const sorted = Array.from(days).sort()
  const metrics = [...byMetric.values()].sort((x, y) => Number(y.hard) - Number(x.hard) || x.firm - y.firm)
  return {
    rows,
    regions: [...regions.values()],
    metrics,
    unknown,
    expired,
    undated,
    unplaced,
    scope:
      d.basis +
      '。覆盖仅指本空间已有资料，未覆盖的市场范围未知。候选统计只看直接提及，计分可能沿用上级的已核实观测。',
    geography:
      '涉及 ' +
      regionsKnown +
      ' 个已知板块，' +
      unknown +
      ' 个候选尚未标明板块。' +
      (regionsKnown < 2 ? '跨板块对比依据不足。' : ''),
    time:
      active.size +
      ' 份有效资料，' +
      days.size +
      ' 个有日期的采集或事件日' +
      (sorted.length ? '（' + sorted[0] + ' 至 ' + sorted.at(-1) + '）' : '') +
      '，' +
      undated +
      ' 份日期待补，' +
      expired +
      ' 份过期。',
    diversity:
      channels.size +
      ' 类采集渠道，' +
      unplaced +
      ' 份有效资料尚未关联对象。' +
      (channels.size === 1 ? '可尝试不同渠道核对。' : '') +
      (a.lineage.limited ? '有 ' + a.lineage.limited + ' 份因长度或相似候选拥挤未能完整比对转载。' : ''),
    warning:
      '正反线索按有效、无附加条件的直接关联标注和来源链计数，可能含待核判断。没有标注不能证明没有风险。',
  }
}
