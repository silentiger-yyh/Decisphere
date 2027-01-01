import type { AiIdea, Metric } from '../../core/model.ts'
import type { DerivedMetric } from '../../core/topics.ts'
import { descriptiveOnly } from '../../core/housing.ts'

type Sample = {
  doc: { id: string }
  claim: { quote: string; aiQuote?: string }
  chain: string
  entity: { id: string }
}
type Direction = AiIdea['direction']
type Ruling = [Direction, string]

// Count only proposals made against the surviving observations. Duplicated
// pages and duplicate fragments cannot supply a second independent witness.
function proposals(idea: DerivedMetric | undefined, fresh: Sample[]) {
  const byDoc = new Map<string, Sample[]>()
  for (const sample of fresh) {
    if (!byDoc.has(sample.doc.id)) byDoc.set(sample.doc.id, [])
    byDoc.get(sample.doc.id)!.push(sample)
  }
  const directions = new Set<Direction>(),
    chains = new Set<string>(),
    subjects = new Set<string>()
  for (const { doc, idea: item } of idea?.proposals ?? []) {
    for (const sample of byDoc.get(doc) ?? []) {
      const q = [sample.claim.quote, sample.claim.aiQuote].filter((v): v is string => !!v)
      // A digit, a unit or punctuation shared with the source is not a
      // reason to import a direction. Require a grounded phrase.
      if (!/[\p{L}]{2}/u.test(item.quote) || !q.some(v => v.includes(item.quote) || item.quote.includes(v)))
        continue
      directions.add(item.direction)
      chains.add(sample.chain)
      subjects.add(sample.entity.id)
    }
  }
  return { directions, chains: chains.size, subjects: subjects.size }
}

// These are *declared trial assumptions*, never personal preferences.
// Use narrow measurement semantics, never a generic label substring as
// authority for an unknown quantity or an explicit request to investigate.
// Bare 到/去 can start a clipped verb phrase or denote a process, not a
// destination. Require an explicit trip, a place kind, or a declared route.
// An unfamiliar name stays available for review without assuming a benefit.
function trip(label: string) {
  if (/^(?:步行|骑行)|站口到|步行到|换乘|接送|接驳|走到|乘车|返家|回家/.test(label)) return true
  const path = label.match(
    /^(?:周末|节假日|早上|早高峰|晚高峰|平峰|上午|下午|晚上|夜间)*(自驾|地铁|公交|走路|骑行|步行)?(?:到|去)(?!的|了|过|后|前)([\p{L}\d·]{1,24})$/u,
  )
  if (!path) return false
  return (
    !!path[1] ||
    /(?:站|口|门|校|院|园|厂|楼|城|场|厅|店|馆|岗|公司|单位|学校|公寓|小区|大厦|中心|工作地|室|车间|广场|码头|基地|社区|园区|目的地)(?:用时|时间|时长)?$/.test(
      path[2],
    )
  )
}
function convention(label: string, unit: string, key: string, route: boolean): Ruling {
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
    ['cost', 'fee', 'noise'].includes(key) ||
    (['秒', '分钟', '小时', '次'].includes(unit) &&
      /(等候|等电梯|等待|排队|延误|通勤|绕行|耗时|延迟|过街次数)(?:时间|时长|次数|用时)?$/.test(label)) ||
    (unit === 'dB' && /噪音$|噪声$/.test(label))
  )
    return ['越低越好', '试算假设为减少明确的时间、支出或干扰负担，方向可调整']
  if (['分钟', '小时', '秒'].includes(unit) && (route || trip(label)))
    return ['越低越好', '同起止口径下，较短的行程更省时间']
  if (key === 'area' && unit === '㎡')
    return ['越高越好', '仅假设建筑空间较大有利，不能据此断定实际可用空间更大或更适合家庭']
  if (key === 'light') return ['越高越好', '假设偏好日照时长较长，仅用于试算']
  return ['先调查', '缺少方向依据，需确认偏好']
}

export function directionFor(
  key: string,
  label: string,
  unit: string,
  old: Metric | undefined,
  idea: DerivedMetric | undefined,
  fresh: Sample[],
): Ruling {
  if (old?.enabled && (old.weight > 0 || old.limit !== null))
    return [old.ideal > old.worst ? '越高越好' : '越低越好', '沿用你的家庭规则']
  const p = proposals(idea, fresh)
  if (p.directions.has('先调查')) return ['先调查', '相关提议明确要求先调查，保留问题']
  if (p.directions.size > 1) return ['先调查', '有效提议方向相反，需确认偏好']
  if (descriptiveOnly.includes(key) || key === 'sold') return ['先调查', '描述性字段不自动推定优劣']
  const ruling = convention(label, unit, key, !!old?.commute)
  if (p.directions.size === 0) return ruling
  const direction = [...p.directions][0]
  if ((ruling[0] !== '先调查' && ruling[0] !== direction) || (key === 'quote' && direction !== '越低越好'))
    return ['先调查', '与通常的负担或收益方向矛盾，需确认偏好']
  if (p.chains < 2 || p.subjects < 2) return ['先调查', '提议尚未对应至少两条来源链、两个对象的同口径读数']
  if (label.endsWith('样本占比') && ruling[0] === '先调查') return ruling
  return [direction, '模型在 ' + p.chains + ' 条来源链的读数上提出一致方向，仅作探索假设，不代表家庭偏好']
}
