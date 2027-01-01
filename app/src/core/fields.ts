import { makeProfile } from './model.ts'
import type { Metric, State } from './model.ts'
import { countKeys, namedHousingField } from './housing.ts'

export function derivedKey(label: string, unit: string) {
  const str = label.trim() + '|' + unit.trim()
  let hash = 2166136261
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return 'field_' + (hash >>> 0).toString(36)
}
export const dict: Record<string, string[]> = {
  cost: [
    '总成本',
    '购置成本',
    '购房总成本',
    '购置总成本',
    '总支出',
    '落地价',
    '含税总价',
    '买入全款',
    '全款含税',
  ],
  quote: ['挂牌价', '挂牌', '报价', '叫价', '房东要价', '要价', '开价', '挂牌价格', '挂牌总价'],
  sold: ['成交价', '成交总价', '成交'],
  area: ['建面', '建筑面积'],
  bed: ['独立卧室数量'],
  noise: ['夜间噪声', '夜间噪音', '夜晚噪声', '卧室夜间噪声', '夜间分贝'],
  park: ['步行到公园', '公园步行', '走到公园', '距公园步行', '步行至公园'],
  light: ['日照', '日照时长', '采光时长'],
  fee: ['物业费', '物业管理费'],
}
const unitMap: Record<string, string> = {
  万元: '万',
  万人民币: '万',
  平方米: '㎡',
  平米: '㎡',
  平: '㎡',
  m2: '㎡',
  分贝: 'dB',
  db: 'dB',
  房: '室',
  居: '室',
  分钟: '分钟',
  min: '分钟',
  公里: 'km',
  米: 'm',
  时: '小时',
  '%': '%',
  '元/m2': '元/㎡',
  '元/平': '元/㎡',
  '元/平米': '元/㎡',
}
export const normUnit = (u: string) => {
  const key = u.normalize('NFKC').toLowerCase().trim()
  return Object.hasOwn(unitMap, key) ? unitMap[key] : u.trim()
}
const mini = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase()

type Descriptor = Pick<Metric, 'key' | 'label' | 'unit'>
// Only vocabulary, applicable level and freshness are shared. User weights,
// hard limits and endpoints never participate in recognizing a field.
const schema = makeProfile('').metrics.map(({ key, label, unit, levels, latest, maxAge }) => ({
  key,
  label,
  unit,
  levels,
  latest,
  maxAge,
}))
const lookup = new Map(
  schema.flatMap(m => [m.label, ...(dict[m.key] ?? [])].map(label => [mini(label), m] as const)),
)
export const definition = (key: string) => schema.find(t => t.key === key)
export const fieldUnit = (key: string, unit: string) =>
  countKeys.includes(key) && ['间', '个'].includes(unit) ? '室' : normUnit(unit)
type PhraseField = Descriptor & Pick<Metric, 'commute' | 'member' | 'place' | 'routeLabel'>
export function vocabulary(ms: Metric[]): PhraseField[] {
  const used = new Set(ms.map(m => m.key))
  return [
    ...schema.filter(m => !used.has(m.key)).map(m => ({ ...m, commute: false, member: '', place: '' })),
    ...ms,
  ]
}
export function fieldFor(name: string, unit: string, ms: Metric[]): Descriptor {
  const label = name.trim()
  const field = namedHousingField(label) ?? lookup.get(mini(label))
  if (field) return ms.find(m => m.key === field.key) ?? field
  const m = ms.find(x =>
    [
      x.label,
      ...(x.commute
        ? [
            x.routeLabel || '',
            x.place,
            x.member + '通勤',
            '到' + x.place,
            x.place + '通勤',
            x.member + '到' + x.place,
          ]
        : []),
    ]
      .filter(Boolean)
      .some(t => mini(t) === mini(label)),
  )
  const u = normUnit(unit)
  return m ?? { key: derivedKey(label, u), label, unit: u }
}

// Compatibility projection for old unadopted dynamic aliases. Do not rewrite
// the saved observations, revive ignored keys, or change an explicit rule.
export function canonicalState(s: State) {
  const configured = new Set([...s.profile.metrics.map(m => m.key), ...s.profile.ignored])
  // Fast path for projects which have never generated a dynamic alias.
  let changed = false
  const docs = s.docs.map(d => {
    if (!d.claims.some(c => c.key.startsWith('field_') && !configured.has(c.key))) return d
    let dirty = false
    const claims = d.claims.map(c => {
      if (!c.key.startsWith('field_') || configured.has(c.key)) return c
      const field = namedHousingField(c.label) ?? lookup.get(mini(c.label))
      if (!field || fieldUnit(field.key, c.unit) !== field.unit) return c
      dirty = changed = true
      return { ...c, key: field.key, label: field.label, unit: field.unit }
    })
    return dirty ? { ...d, claims } : d
  })
  return changed ? { ...s, docs } : s
}
