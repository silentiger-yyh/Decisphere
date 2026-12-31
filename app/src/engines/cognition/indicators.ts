import { claimCheck, claimDate, claimNature, isGrounded, reasonInactive } from '../../core/engine.ts'
import { aiIdeas } from '../../core/intelligence.ts'
import { fmt, makeMetric, isLevel, levels, unique, days } from '../../core/model.ts'
import type { Claim, Entity, Evidence, Level, Metric, State, AiIdea } from '../../core/model.ts'
import type { Analysis } from '../../core/engine.ts'

export type Anchor = { doc: string; quote: string; subject: string; role: string; date: string }
export type Candidate = {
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

function directionFor(
  label: string,
  unit: string,
  old?: Metric,
  idea?: ReturnType<typeof aiIdeas>[number],
): [AiIdea['direction'], string] {
  if (old && old.enabled && (old.weight || old.limit !== null))
    return [old.ideal > old.worst ? '越高越好' : '越低越好', '沿用你的家庭规则']
  if (label.endsWith('样本占比')) {
    const event = label
      .split(' · ')
      .at(-1)!
      .replace(/样本占比$/, '')
    if (
      /并非|未发生|未出现|没有|并不|避免|取消|减少|改善|恢复|不再|未见|无故障|无积水|不拥堵|不迟到/.test(
        event,
      )
    )
      return ['先调查', '需要先确认否定词和事件含义']
    if (
      /失灵|故障|无法|迟到|晚点|延误|绕行|积水|停运|排队|无车位|没车位|堵车|淹水|超时|中断|停水|停电|被拒|漏水|超标|失败/.test(
        event,
      )
    )
      return ['越低越好', '将受阻的观测占比视为负担，仅比较本次样本']
    if (/成功|按时到达|准时到达|顺利通行|一次通过/.test(event))
      return ['越高越好', '将顺利完成的观测占比视为收益，仅比较本次样本']
    return ['先调查', '请确认该事件对家庭的意义']
  }
  if (
    /成本|开支|支出|费用|物业费|噪音|噪声|等候|等电梯|等待|排队|延误|超标|通勤|绕行|积水|停电|停水|故障|拥堵|投诉|漏水|渗水|停运|拥挤|迟到|耗时|维修费|延迟|污染|空置|漏雨|过街次数|风险/.test(
      label,
    )
  )
    return ['越低越好', '把时间、支出或干扰视为负担，方向可调整']
  if (
    ['分钟', '小时', '秒'].includes(unit) &&
    /^(?:(?:周末|节假日|早上|早高峰|晚高峰|平峰|上午|下午|晚上|夜间|自驾|地铁|公交|走路|骑行|步行)*(?:到|去)|步行|骑行)|站口到|步行到|换乘|接送|接驳|走到|乘车|返家|回家/.test(
      label,
    )
  )
    return ['越低越好', '同起止口径下，较短的行程更省时间']
  if (/日照|采光|绿化率|可用率|覆盖率|成功率|建筑面积|套内面积|使用面积|满足率|净高/.test(label))
    return ['越高越好', '把可用空间、采光或可用性视为收益，方向可调整']
  if (idea?.direction && idea.direction !== '先调查' && !old)
    return [idea.direction, '模型提出的方向，采用前请核对']
  return ['先调查', '现有资料无法推断你偏好的方向']
}

function usable(s: State, a: Analysis) {
  const groups = new Map<string, Sample[]>()
  const metrics = new Map(s.profile.metrics.map(m => [m.key, m]))
  for (const d of s.docs) {
    if (reasonInactive(d, a.asOf)) continue
    for (const c of d.claims) {
      const e = a.entities.get(c.target)
      const ref = { doc: d, claim: c, origin: a.group.get(d.id)!, skip: '' }
      const m = metrics.get(c.key),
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
      if (m && (m.unit !== c.unit || (m.maxAge && days(a.asOf, date) > m.maxAge))) continue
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
    const [direction, rule] = directionFor(label, unit, old, ai)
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
    const latest = old?.latest ?? true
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
      : ['sold', 'quote'].includes(key)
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
          maxAge: old?.maxAge || 0,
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
