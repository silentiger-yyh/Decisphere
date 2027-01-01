import { claimCheck, claimDate, claimNature, isGrounded, reasonInactive } from '../../core/engine.ts'
import { descriptiveOnly } from '../../core/housing.ts'
import { aiIdeas } from '../../core/topics.ts'
import { directionFor } from './preference.ts'
import { definition } from '../../core/fields.ts'
import { fmt, makeMetric, isLevel, levels, unique, days } from '../../core/model.ts'
import type { Claim, Entity, Evidence, Level, Metric, State, AiIdea } from '../../core/model.ts'
import type { Analysis } from '../../core/engine.ts'

export type Anchor = {
  start?: number
  end?: number
  alignment?: '原句' | '空白差异'
  sourceKey?: string
  doc: string
  quote: string
  subject: string
  role: string
  date: string
}
export type Candidate = {
  coverage?: { observed: number; total: number; conflicts: number; minimum: number }
  metric: Metric
  direction: AiIdea['direction']
  rationale: string
  question: string
  rule: string
  range: string
  adopted: boolean
  trial: boolean
  hold: string
  origins: number
  subjects: number
  examples: Anchor[]
  changes: number
  disputes: number
  method: string
}
type Sample = { claim: Claim; doc: Evidence; entity: Entity; chain: string }

function usable(s: State, a: Analysis) {
  const groups = new Map<string, Sample[]>()
  const metrics = new Map(s.profile.metrics.map(m => [m.key, m]))
  for (const d of s.docs) {
    if (reasonInactive(d, a.asOf)) continue
    for (const c of d.claims) {
      const e = a.entities.get(c.target)
      const ref = { doc: d, claim: c, origin: a.group.get(d.id)!, skip: '' }
      const m = metrics.get(c.key) ?? definition(c.key),
        date = claimDate(d, c)
      if (
        !e ||
        !isLevel(e.kind) ||
        e.status === '背景' ||
        e.status === '暂放' ||
        reasonInactive(d, a.asOf, c) ||
        !date ||
        c.condition ||
        c.personal ||
        claimNature(d, c) !== '事实'
      )
        continue
      if (
        m &&
        (!m.levels.includes(e.kind) || m.unit !== c.unit || (m.maxAge && days(a.asOf, date) > m.maxAge))
      )
        continue
      if (claimCheck(d, c) !== '已核实' && !isGrounded(ref)) continue
      if (!groups.has(c.key)) groups.set(c.key, [])
      groups.get(c.key)!.push({ doc: d, claim: c, entity: e, chain: ref.origin })
    }
  }
  return groups
}
export function linkCitation(sample: Sample, role = '观测'): Anchor {
  const { doc, claim, entity } = sample
  return {
    doc: doc.id,
    quote: claim.aiQuote || claim.quote || doc.text.slice(0, 190),
    subject: entity.name,
    date: claimDate(doc, claim),
    role,
  }
}

// Aggregate only values from the same object level, unit and observable time.
// One conflict stays visible but never expands a sample range or supplies a score.
export function discoverIndicators(s: State, analysis: Analysis): Candidate[] {
  const a = analysis
  const ideas = new Map(aiIdeas(s, a.asOf).map(i => [i.metric.key, i]))
  const groups = usable(s, a)
  const result: Candidate[] = []
  for (const [key, set] of groups) {
    if (s.profile.ignored.includes(key)) continue
    const old = s.profile.metrics.find(m => m.key === key),
      first = set[0].claim
    const label = old?.label ?? first.label,
      unit = old?.unit ?? first.unit
    const adopted = !!old?.enabled && (!!old.weight || old.limit !== null)
    const ai = ideas.get(key)
    const policy = old ?? definition(key)
    const scope = unique(
      set.flatMap(v =>
        isLevel(v.entity.kind)
          ? v.claim.tree
            ? levels.slice(levels.indexOf(v.entity.kind))
            : [v.entity.kind]
          : [],
      ),
    )
    const level = scope.includes(a.level) ? a.level : scope[0]
    const buckets = new Map<string, Sample[]>()
    for (const x of set) {
      if (
        x.claim.unit !== unit ||
        (x.entity.kind !== level &&
          (!x.claim.tree || levels.indexOf(x.entity.kind as Level) > levels.indexOf(level)))
      )
        continue
      if (!buckets.has(x.entity.id)) buckets.set(x.entity.id, [])
      buckets.get(x.entity.id)!.push(x)
    }
    const values: number[] = [],
      fresh: Sample[] = [],
      problems: Sample[] = [],
      replaced: Sample[] = []
    const latest = policy?.latest ?? true
    let disputes = 0,
      changes = 0
    for (const bucket of buckets.values()) {
      const time = (x: Sample) => claimDate(x.doc, x.claim)
      bucket.sort((x, y) => time(y).localeCompare(time(x)) || y.doc.addedAt - x.doc.addedAt)
      const best = bucket.find(x => claimCheck(x.doc, x.claim) === '已核实') ?? bucket[0]
      const current = bucket.filter(x => !latest || time(x) >= time(best))
      const different =
        latest && bucket.find(x => time(x) < time(best) && x.claim.value !== best.claim.value)
      if (different) {
        changes++
        replaced.push(different)
      }
      if (unique(current.map(x => x.claim.value)).length > 1) {
        disputes++
        problems.push(...current)
        continue
      }
      values.push(current[0].claim.value)
      fresh.push(...current)
    }
    const [direction, rule] = directionFor(key, label, unit, old, ai, fresh)
    const origins = new Set(fresh.map(v => v.chain)).size
    const min = values.reduce((n, v) => Math.min(n, v), Infinity),
      max = values.reduce((n, v) => Math.max(n, v), -Infinity)
    const diff = values.length >= 2 && max > min
    const ascending = direction === '越高越好'
    const low = values.length ? min : 0,
      high = diff ? max : low + Math.max(1, Math.abs(low) * 0.25)
    const rates = fresh.flatMap(x => (x.claim.frequency ? [x.claim.frequency] : []))
    const hold = rates.some(f => f.total < 5)
      ? '有对象不足 5 次观测，先补同口径记录或明确采用规则'
      : descriptiveOnly.includes(key)
        ? '请先核实属性口径和适用时间，仅作档案参考，不自动参与试算'
        : key === 'sold' || (key === 'quote' && direction === '先调查')
          ? '报价和成交价只供参考，不能替代购置总成本'
          : direction === '先调查'
            ? '先确定方向和偏好'
            : values.length < 2
              ? '需要两个可比对象'
              : origins < 2
                ? '还缺独立来源'
                : !diff
                  ? '当前读数相同，不能拉开差距'
                  : old?.enabled === false
                    ? '你已停用该指标'
                    : ''
    const method = set.some(x => x.claim.frequency)
      ? '事件次数 ÷ 同一活动总次数 × 100%'
      : set.some(x => x.claim.samples)
        ? '同次实测取中位数'
        : '逐条读取原文'
    const range = diff
      ? fmt(min, 3) + '–' + fmt(max, 3) + unit
      : values.length
        ? fmt(min, 3) + unit
        : '无一致读数'
    const rationale =
      values.length +
      ' 个对象、' +
      origins +
      ' 条来源链。' +
      (diff ? '相差 ' + fmt(max - min, 3) + unit + '。' : '') +
      (disputes ? disputes + ' 个对象的口径有冲突。' : '') +
      (changes ? changes + ' 个对象出现更新。' : '') +
      (rates.length ? '只描述已记录的样本，不能当作未来概率。' : '')
    const question =
      ai?.question || '确认「' + label + '」是否在同一范围和条件下测量，你能接受的边界是多少？'
    const metric = adopted
      ? { ...old! }
      : makeMetric(key, label, unit, ascending ? high : low, ascending ? low : high, 10, {
          levels: scope,
          latest,
          maxAge: policy?.maxAge || 0,
          desc: method + '。' + question,
          personal: old?.personal ?? false,
          commute: old?.commute ?? false,
          member: old?.member ?? '',
          place: old?.place ?? '',
          point: old?.point ?? null,
        })
    const ordered = [...fresh].sort((x, y) => x.claim.value - y.claim.value)
    const examples: Anchor[] = [],
      seen = new Set<string>()
    for (const sample of [
      ordered[0],
      ordered.at(-1),
      ...problems.slice(0, 4),
      ...replaced.slice(0, 2),
      ...ordered,
    ]) {
      if (!sample) continue
      const k = sample.chain + '|' + sample.entity.id + '|' + sample.claim.value
      if (seen.has(k)) continue
      seen.add(k)
      examples.push(
        linkCitation(
          sample,
          (problems.includes(sample)
            ? '冲突'
            : replaced.includes(sample)
              ? '较早读数'
              : sample.claim.frequency
                ? sample.claim.frequency.events + ' / ' + sample.claim.frequency.total + ' 次'
                : sample.claim.samples
                  ? '中位数'
                  : '原始读数') +
            ' ' +
            fmt(sample.claim.value, 3) +
            unit,
        ),
      )
      if (examples.length >= 10) break
    }
    result.push({
      metric,
      adopted,
      trial: !hold && !adopted,
      origins,
      subjects: values.length,
      direction,
      rule,
      range,
      method,
      disputes,
      changes,
      examples,
      rationale,
      question,
      hold,
    })
    ideas.delete(key)
  }
  for (const [key, i] of ideas) {
    if (s.profile.ignored.includes(key) || !i.quote || !i.first.text.includes(i.quote)) continue
    result.push({
      metric: i.metric,
      direction: i.direction,
      rationale: i.reason,
      rule: '模型建议',
      question: i.question,
      range: '待测量',
      hold: '尚无可用的一致观测',
      adopted: i.adopted,
      trial: false,
      origins: new Set(i.docs.map(d => a.group.get(d.id))).size,
      subjects: 0,
      changes: 0,
      disputes: 0,
      method: '原文提出问题',
      examples: [
        { doc: i.first.id, date: i.first.date, subject: i.first.title, quote: i.quote, role: '模型引用' },
      ],
    })
  }
  return result.sort(
    (x, y) =>
      Number(y.trial) - Number(x.trial) ||
      Number(y.adopted) - Number(x.adopted) ||
      y.subjects - x.subjects ||
      y.origins - x.origins ||
      x.metric.label.localeCompare(y.metric.label, 'zh-CN'),
  )
}
