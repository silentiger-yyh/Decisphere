import type { ArithmeticTest, CheckRow } from '../../engines/cognition/hypotheses/arithmetic.ts'
import { policy } from '../../engines/cognition/hypotheses/calibration.ts'
import { windowText } from '../../engines/cognition/hypotheses/chronology.ts'
import { explanation } from '../../engines/cognition/hypotheses/lexicon.ts'
import { fmt } from '../../core/model.ts'
import type { Anchor } from '../../engines/cognition/indicators.ts'
import type { Challenge } from '../../engines/cognition/hypotheses/challenge.ts'
import type { TermTest } from '../../engines/cognition/hypotheses/cooccurrence.ts'
import type { ModelTest, Sample } from '../../engines/cognition/hypotheses/fit.ts'
import { forecast, xValue, benchmark } from '../../engines/cognition/hypotheses/fit.ts'
import { source } from '../../engines/cognition/hypotheses/observations.ts'
import type { Verdict } from '../../engines/cognition/hypotheses/calibration.ts'
import type { Decision } from '../../engines/decision/index.ts'
export const pct = (n: number) => fmt(n * 100, 1) + '%'
const number = (n: number | null) => (n === null ? '—' : fmt(n, 4))
const prob = (n: number) => (n < 0.0001 ? '小于 0.0001' : fmt(n, 4))
export type Card = {
  key: string
  title: string
  kind: string
  state: Verdict
  summary: string
  reason: string
  lead: string
  metric: string
  change: string
  positive: number
  negative: number
  warning: string
  rank: number
  scoreable: boolean
  method: string
  proof: string
  timeProof?: string
  laterCases?: boolean
  adjusted: number | null
  unadjusted: number | null
}
export function numbers(t: ModelTest, d: Decision): Card {
  const p = t.proposal,
    m = p.model,
    y = p.outcome.metric
  const x = p.cause.type === '数值' ? p.cause.axis.metric : null
  const value = (n: number | null) => number(n) + (n === null ? '' : y.unit)
  const side = m.left < m.right ? '较高' : '较低'
  const direction =
    d.candidates.find(c => c.metric.key === y.key && c.metric.unit === y.unit)?.direction ?? '先调查'
  const confirm = t.vote.state === '支持复现'
  const label = xValue(p)
  const ai = p.outcome.via + (p.cause.type === '数值' ? p.cause.axis.via : p.cause.term.ai)
  const card: Card = {
    key: p.key,
    kind: x ? '条件指标' : '用词与读数',
    state: t.vote.state,
    adjusted: t.vote.adjusted,
    unadjusted: t.vote.p,
    title: (x ? label + '较高时' : label + '时') + '，' + y.label + '会' + side + '吗？',
    metric: x ? '按' + label + '分组的' + y.label + '差值' : '记录中是否' + label,
    summary: t.valid + ' 个留出对象 · 误差减小 ' + t.wins + ' · 增大 ' + t.losses + ' · 相同 ' + t.ties,
    change:
      t.valid && t.baseline ? '误差' + (t.gain >= 0 ? '降 ' : '升 ') + pct(Math.abs(t.gain)) : '无法比较',
    positive: t.wins,
    negative: t.losses,
    lead:
      (ai ? '含 AI 提取的观测或检索词。' : '') +
      '发现组 ' +
      m.size +
      ' 个对象。' +
      (x ? '按 ' + x.label + ' ≤ ' + fmt(m.split, 5) + x.unit + ' 与更高值' : '按未提及与提及') +
      '分为 ' +
      m.low +
      ' 与 ' +
      (m.size - m.low) +
      ' 个，' +
      y.label +
      '中位数为 ' +
      value(m.left) +
      ' 与 ' +
      value(m.right) +
      '。不分组时为 ' +
      value(m.center) +
      '。',
    reason: t.vote.why,
    rank: confirm ? (x ? 0 : 2) : t.vote.state === '反向或变差' ? 4 : 6,
    scoreable: !!x && confirm,
    warning: x
      ? '仅描述本批关联。分组差异也可能来自日期、对象构成、渠道或计算口径。目标方向为「' +
        direction +
        '」。'
      : '没写不代表没有。用词可能是平台模板或转述，只作调查线索。',
    method:
      '仅用发现组确定分界和中位数。留出组两侧分别 ' +
      t.low +
      ' 与 ' +
      t.high +
      ' 个，中位数 ' +
      value(t.first) +
      ' 与 ' +
      value(t.second) +
      '。分组前后平均绝对误差 ' +
      value(t.baseline) +
      ' → ' +
      value(t.modelError) +
      '。' +
      t.unaligned +
      ' 个缺少对齐读数，' +
      t.outside +
      ' 个超出发现范围。',
    proof:
      '每个留出对象分别比较两次绝对误差。不计平局，单侧符号检验 p ' +
      prob(t.vote.p) +
      '，本轮校正后 ' +
      prob(t.vote.adjusted) +
      '。',
  }
  if (m.joint && p.cause.type === '数值' && p.cause.second && x) {
    const z = p.cause.second.metric,
      other = m.joint
    const levels = (t.groupMedians ?? []).map((v, i) => (t.groupCounts[i] ? value(v) : '缺')).join(' / ')
    card.kind = '联合条件'
    card.title = x.label + '与' + z.label + '一起考虑，能更好地解释' + y.label + '吗？'
    card.metric = '按' + x.label + '和' + z.label + '分组的' + y.label + '差值'
    card.lead =
      '发现组 ' +
      m.size +
      ' 个对象。两项分界分别为 ' +
      fmt(m.split, 5) +
      x.unit +
      '、' +
      fmt(other.split, 5) +
      z.unit +
      '，等于边界计入低组。顺序为低低、低高、高低、高高。各组 ' +
      other.sizes.join(' / ') +
      ' 个，中位数 ' +
      other.centers.map(value).join(' / ') +
      '。'
    card.method =
      '留出组 ' +
      t.groupCounts.join(' / ') +
      ' 个，中位数 ' +
      levels +
      '。固定发现阶段的最佳简单对照（' +
      other.baseline +
      '），平均绝对误差 ' +
      value(t.baseline) +
      ' → ' +
      value(t.modelError) +
      '。未对齐 ' +
      t.unaligned +
      ' 个，超出范围 ' +
      t.outside +
      ' 个。' +
      (t.comparisons
        ? '不分组、仅第一项、仅第二项误差分别为 ' + t.comparisons.map(value).join('、') + '。'
        : '') +
      '联合结果须同时优于三者，且两侧差值变化方向一致。'
  }
  if (p.cause.type === '数值' && p.cause.window) {
    const span = windowText(p.cause.window)
    card.title = '相隔 ' + span + ' · ' + card.title
    card.lead = '各条件必须早于目标读数。最早条件与目标相隔 ' + span + '。' + card.lead
    card.metric += '（先后观测）'
    card.warning =
      '按资料的有效观测日期分段。记录先后不证明实际发生顺序。只支持手动指定方向的历史对照，不能替换当前分值。' +
      card.warning
  }
  if (p.outcome.document) {
    card.kind = '未归属读数'
    card.lead = card.lead.replaceAll('个对象', '份记录')
    card.summary = card.summary.replaceAll('个留出对象', '份留出记录')
    card.scoreable = false
    card.rank += 2
    card.warning = p.outcome.unlabeled
      ? '只识别出同一份资料里两个不同单位的独立数字。含义、主体和口径都未知，可能只是排版规律。须回原文确认，不形成事实或分数。'
      : '两项读数在同份原文中明确标注，尚未确定所指对象。仅供核查是否同一对象、日期与口径，不形成事实或分数。'
  }
  if (p.cause.type === '表述')
    card.method += explanation(p.cause.term) + '排除含否定或范围待核的组。没有提及只作记录方式的对照。'
  if (t.dependency?.exact) {
    card.scoreable = false
    card.rank += 3
    card.warning =
      (t.dependency.warning ?? '这三项读数可按同一算式近似复算，不视作独立发现，也不能据此给分。') +
      card.warning
  } else if (t.dependency)
    card.warning += '部分读数参与可复算关系。若多个相关量已计权，本项不提供综合替换。'
  card.proof += t.audit.note
  if (t.strict && p.cause.type === '数值') {
    const notes = [p.cause.axis, p.cause.second, p.outcome].flatMap(a =>
      a?.scope
        ? [
            '「' +
              a.metric.label +
              '」另含 ' +
              a.scope.labels.slice(0, 4).join('、') +
              (a.scope.labels.length > 4 ? ' 等 ' + a.scope.labels.length + ' 种写法' : '') +
              '，发现组增加 ' +
              a.scope.extra +
              ' 个读数。',
          ]
        : [],
    )
    const strict = t.strict
    card.kind = '待核口径'
    card.title = '假定写法等价 · ' + card.title
    card.scoreable = false
    card.rank += 2
    card.lead = notes.join('') + card.lead
    card.proof +=
      '去掉所有变体后，同一模型在 ' +
      strict.total +
      ' 个直接留出对象上，误差减小 ' +
      strict.wins +
      '，增大 ' +
      strict.losses +
      '。' +
      (strict.total
        ? '平均绝对误差 ' +
          value(strict.before / strict.total) +
          ' → ' +
          value(strict.after / strict.total) +
          '。'
        : '')
    card.warning =
      '假定不同修饰语可以合并。统计结果只供调查，不能据此认定含义相同或参与评分。若指不同时间或条件，请保持分开。' +
      card.warning
  }
  if (confirm && x && !p.outcome.document && !t.dependency?.exact && !t.strict) {
    const at = t.time,
      later = at?.result
    card.timeProof = at
      ? '按发现组资料结束日期的中位位置切分。' +
        at.cut +
        ' 及以前 ' +
        at.earlier +
        ' 个发现对象，之后 ' +
        at.later +
        ' 个留出对象。跨界排除 ' +
        at.overlap +
        ' 个。' +
        (later
          ? '早期重新拟合，分界 ' +
            fmt(later.proposal.model.split, 5) +
            x.unit +
            (later.proposal.model.joint && p.cause.type === '数值' && p.cause.second
              ? '、' + fmt(later.proposal.model.joint.split, 5) + p.cause.second.metric.unit
              : '') +
            '。后期 ' +
            later.valid +
            ' 个在范围内，平均绝对误差 ' +
            value(later.baseline) +
            ' → ' +
            value(later.modelError) +
            '。改善 ' +
            later.wins +
            '，变差 ' +
            later.losses +
            '，相同 ' +
            later.ties +
            '。' +
            later.vote.state +
            '，校正后 p ' +
            prob(later.vote.adjusted) +
            '。' +
            later.vote.why
          : '前期无法拟合或后期不足，不能据此判断能否跨期使用。') +
        '这是同一批资料的压力测试，不增加独立证据。'
      : '没有完全晚于前期分界的留出对象，尚无跨期验证。'
    card.laterCases = !!later?.valid
    if (at?.blocked) {
      card.scoreable = false
      card.rank = 1
      card.change = '暂停试算'
      card.summary = '后期出现反向或误差增大。' + card.summary
      card.warning = '整体通过，但时间检查未通过，已暂停评分。' + card.warning
    }
  }
  return card
}

export function pointRefs(d: Decision, row: Sample, role: string) {
  const name = d.official.entities.get(row.unit.subject)?.name ?? row.observation.ref.doc.title
  const result = [source(row.observation, name, role)]
  if (row.companion) result.unshift(source(row.companion, name, role))
  if (row.input) result.unshift(source(row.input, name, role))
  return result
}
export function sampleCase(d: Decision, t: ModelTest, row: Sample) {
  const m = t.proposal.model
  const error = Math.abs(benchmark(m, row) - row.y)
  const pred = forecast(m, row)
  const loss = Math.abs(pred - row.y)
  const role = Math.abs(error - loss) < 1e-9 ? '相同' : error > loss ? '支持' : '反例'
  const refs = pointRefs(d, row, role)
  if (t.proposal.cause.type === '表述') {
    const mention = t.proposal.cause.term.hits.get(row.unit.id)
    if (mention) refs.unshift(mention)
  }
  const unit = t.proposal.outcome.metric.unit
  return {
    role,
    name: d.official.entities.get(row.unit.subject)?.name ?? row.observation.ref.doc.title,
    detail:
      (t.proposal.cause.type === '数值' && t.proposal.cause.window
        ? '条件 ' +
          [row.input?.date, row.companion?.date].filter(Boolean).join('、') +
          ' → 结果 ' +
          row.observation.date +
          '。'
        : '') +
      '原文读数 ' +
      number(row.y) +
      unit +
      '，分组参考 ' +
      number(pred) +
      unit +
      '，误差 ' +
      number(error) +
      ' → ' +
      number(loss) +
      unit +
      '。',
    refs,
  }
}

export function textCard(t: TermTest): Card {
  const p = t.plan,
    m = p.train
  const cautious = t.vote.state === '支持复现' && t.sentence.sensitive
  const counts = (a: { both: number; total: number; left: number; right: number }) =>
    '两者同时 ' +
    a.both +
    '，仅前者 ' +
    (a.left - a.both) +
    '，仅后者 ' +
    (a.right - a.both) +
    '，均未提及 ' +
    (a.total - a.right - a.left + a.both)
  return {
    key: p.key,
    kind: '表达共现',
    state: t.vote.state,
    adjusted: t.vote.adjusted,
    unadjusted: t.vote.p,
    title: '「' + p.a.word + '」与「' + p.b.word + '」是否更常一起出现？',
    metric: cautious ? '共提对句式敏感' : '同组共提频率',
    summary:
      (cautious ? '去掉同句后证据不足。' : '') +
      '留出组共同提及 ' +
      t.both +
      ' 次，跨资料 ' +
      t.across +
      ' 次。含否定 ' +
      t.negative +
      ' 次，其他范围待核 ' +
      t.caution +
      ' 次。',
    change: t.left && t.right ? fmt(t.lift, 2) + ' 倍' : '无法比较',
    positive: t.separate.both,
    negative: t.negative,
    lead:
      explanation(p.a) +
      explanation(p.b) +
      (p.a.ai || p.b.ai ? '有 AI 在原文中提议检索词。' : '') +
      p.stratum +
      '。发现组 ' +
      m.total +
      ' 组。' +
      counts(m) +
      '。同一对象的多份资料合计一次。',
    reason: cautious ? '在当前留出组可复现，但依赖同一句中的用词，可能是惯用句式。' : t.vote.why,
    rank: t.vote.state === '支持复现' ? (cautious ? 6 : 3) : t.vote.state === '反向或变差' ? 5 : 7,
    scoreable: false,
    method:
      '留出组 ' +
      t.total +
      ' 组。' +
      counts(t) +
      '。去掉任一表达含否定或范围待核的整组后，余 ' +
      t.clear.total +
      ' 组。' +
      counts(t.clear) +
      '，相对频率 ' +
      fmt(t.clearLift, 2) +
      ' 倍。相对频率等于共同提及组数乘总组数，再除以两个表达各自的提及组数。',
    proof:
      '单侧 Fisher 精确检验。全部提及 p ' +
      prob(t.allP) +
      '，排除否定和范围待核后 p ' +
      prob(t.clearP) +
      '。前两种口径都要通过。再排除同短语的 ' +
      t.together +
      ' 组，余 ' +
      t.separate.total +
      ' 组，其中共同提及 ' +
      t.separate.both +
      ' 组，复查 p ' +
      prob(t.separateP) +
      '。取最大者，本轮校正后 ' +
      prob(t.vote.adjusted) +
      '。最后一项只作否决。' +
      (t.sentence.removed
        ? '再单独排查句式。移除另有同句联用的 ' +
          t.sentence.removed +
          ' 组后，余 ' +
          t.sentence.total +
          ' 组，仍共同提及 ' +
          t.sentence.both +
          ' 组，p ' +
          prob(t.sentence.p) +
          '。此项只提示局限，不改变原检验。'
        : ''),
    warning: '同一组提到两个表达，不能证明两件事都发生了。模板、同名、反语或共同话题都会造成共现，不计分。',
  }
}
export function probeCard(t: Challenge): Card {
  const c = t.comparison
  const question = c
    ? '从所引读数另问，若两项均有差别，' +
      c.x +
      '较高时，' +
      c.y +
      '是否总是' +
      (c.higher ? '较高' : '较低') +
      '？'
    : ''
  const detail = c
    ? '引文含 ' +
      c.seed +
      ' 个可比对象。在 ' +
      c.date +
      ' 的其他对象中，有 ' +
      c.available +
      ' 个同时具备两项可比读数，另有 ' +
      c.skipped +
      ' 个不适用。逐对比较，同向于引文 ' +
      c.matches +
      ' 对，反例 ' +
      c.reversals +
      ' 对，至少一项相同 ' +
      c.tied +
      ' 对。'
    : ''
  const n = (k: string) => t.counts.find(x => x.kind === k)?.n ?? 0
  return {
    key: t.key,
    kind: 'AI 反查',
    state: '待查线索',
    adjusted: null,
    unadjusted: null,
    title: t.link.title,
    metric: c ? '引文外的顺序检验' : '回查未引用资料',
    summary:
      question +
      '排除原提议的 ' +
      t.excluded +
      ' 条来源链。' +
      t.counts.map(x => x.kind + ' ' + x.n).join(' · '),
    change: c ? c.reversals + ' 对反例' : t.total + ' 条外部线索',
    positive: n('同值旁证'),
    negative: n('否定线索') + n('同日冲突'),
    lead: t.link.body,
    reason: t.link.action,
    rank: n('同日冲突') || n('否定线索') || c?.reversals ? 1 : 5,
    scoreable: false,
    method:
      '用原文词语及同对象同口径读数，在未引用的有效资料中再次搜索。每条来源链优先展示冲突或否定。检索词包括 ' +
      (t.terms.join('、') || '无') +
      '。',
    proof:
      detail +
      '这条提议可能看过全库，不能复用内部留出检验。相同数值只支持该项读数，否定词只提示阅读上下文。',
    warning:
      (c
        ? '各对共享对象，不能按独立证据计数。这里只检验从引文引出的严格顺序，不能验证原解释或因果。'
        : '') + 'AI 原提议与新线索都需要核实，不改变分数。',
  }
}
export type Example = { role: string; name: string; detail: string; refs: Anchor[] }

export function formulaCard(t: ArithmeticTest): Card {
  const { plan: p, vote: v } = t
  const rule = p.total.metric.label + ' × ' + 10 ** p.power + ' ÷ ' + p.denominator.metric.label
  const n = t.values.length
  return {
    key: p.key,
    kind: '算式核对',
    state: v.state,
    adjusted: v.adjusted,
    unadjusted: v.p,
    title: rule + ' 能复算' + p.rate.metric.label + '吗？',
    metric: '相对差异',
    summary:
      '留出 ' + n + ' 条，误差带内 ' + t.agree + ' 条，超出 ' + (n - t.agree) + ' 条。先查差异较大的原句。',
    reason: v.why,
    lead:
      '发现组 ' +
      p.n +
      ' 条。根据单位中的分母生成候选，按实际比值的中位数量级确定倍率。' +
      p.agree +
      ' 条在 ' +
      pct(policy.relativeGap) +
      ' 误差带内。',
    change: n ? '带内 ' + pct(t.agree / n) : '缺少对照',
    positive: t.agree,
    negative: n - t.agree,
    warning:
      (p.rate.document ? '仅检查同篇数字，未确定对象、币种或实际含义。' : '') +
      '算式可能由平台生成。可复算不能证明输入真实，也不能把同源读数当作多个独立优点。',
    rank: v.state === '支持复现' ? 0 : 5,
    scoreable: false,
    method:
      '固定 ' +
      rule +
      '。相对差异等于复算值与原值之差的绝对值除以原值。两组各至少 ' +
      policy.minTest +
      ' 条，带内占比均须达到 ' +
      pct(policy.minAgreement) +
      '。',
    proof:
      '按对象或来源标识的摘要固定留出配对，交换每对原值再算。原配对误差更小 ' +
      t.wins +
      ' 对，更大 ' +
      t.losses +
      ' 对，相同 ' +
      t.ties +
      ' 对。单侧检验 p ' +
      prob(v.p) +
      '，校正后 ' +
      prob(v.adjusted) +
      '。',
  }
}
export function formulaCase(d: Decision, t: ArithmeticTest, row: CheckRow): Example {
  const name = d.official.entities.get(row.unit.subject)?.name ?? row.rate.ref.doc.title
  const role = row.gap <= policy.relativeGap ? '带内' : '超出误差带'
  return {
    name,
    role,
    detail:
      fmt(row.total.value, 5) +
      ' × ' +
      10 ** t.plan.power +
      ' ÷ ' +
      fmt(row.denominator.value, 5) +
      ' = ' +
      fmt(row.computed, 5) +
      '，记录为 ' +
      fmt(row.rate.value, 5) +
      '，相对差异 ' +
      fmt(row.gap * 100, 4) +
      '%。',
    refs: [row.total, row.denominator, row.rate].map(r => source(r, name, role)),
  }
}

// Server owns bin definitions, medians and shared scale. The desktop only
// draws these values. A missing group must never turn into an observed zero.
export function comparisonGrid(t: ModelTest) {
  const { cause, outcome, model: m } = t.proposal
  const joint = m.joint
  const expected = joint?.centers ?? [m.left, m.right]
  const sizes = joint?.sizes ?? [m.low, m.size - m.low]
  const seen = joint ? t.groupCounts : [t.low, t.high]
  const actual = (t.groupMedians ?? [t.first, t.second]).map((v, i) => (seen[i] ? v : null))
  const both = [...expected, ...actual.filter((x): x is number => x !== null)]
  const unit = outcome.metric.unit,
    lower = Math.min(0, ...both),
    upper = Math.max(0, ...both)
  const pct = (x: number | null) =>
    x === null || upper <= lower ? 0 : (100 * (x - lower)) / (upper - lower)
  const level = (name: string, border: number, unit: string, hi: boolean) =>
    name + (hi ? ' > ' : ' ≤ ') + fmt(border, 5) + unit
  const cells = expected.map((v, i) => {
    const first =
      cause.type === '数值'
        ? level(cause.axis.metric.label, m.split, cause.axis.metric.unit, joint ? i >= 2 : !!i)
        : i
          ? '提到该词'
          : '未提到该词'
    const second =
      joint && cause.type === '数值' && cause.second
        ? '  ·  ' + level(cause.second.metric.label, joint.split, cause.second.metric.unit, i % 2 === 1)
        : ''
    const test = actual[i]
    return {
      condition: first + second,
      train: sizes[i],
      seen: seen[i],
      value: v,
      measured: test,
      refText: number(v) + unit + '  ·  ' + sizes[i] + ' 个',
      testText: test === null ? '没有可比读数' : number(test) + unit + '  ·  ' + seen[i] + ' 个',
      refBar: pct(v),
      testBar: pct(test),
      missing: test === null,
    }
  })
  return {
    title: outcome.metric.label + '的组内中位数',
    legend: '统一刻度 ' + number(lower) + ' 至 ' + number(upper) + unit,
    cells,
  }
}
