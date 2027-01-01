import { z } from 'zod'
import { readingProblem } from './housing.ts'

export function hasLocationConflict(text: string, city: string) {
  const home = city.trim().replace(/市$/, '')
  if (!home) return false
  const raw = text.slice(0, 20000)
  if (/不是(?:本地|本市)|同名异地|异地同名|外市同名|跨城市|地址写着|所在城市不明/.test(raw)) return true
  const names = Array.from(
    raw.matchAll(
      /(?:^|城市[：:为是 ]+|位于|地址[：:为是 ]+|所在地[：:为是 ]+|项目位于)([\u4e00-\u9fa5]{2,5}?)市(?=[辖区县，,。；;：:\s/]|$|[\u4e00-\u9fa5]{1,3}区)/g,
    ),
  ).map(m => m[1])
  return names.some(t => !t.endsWith(home))
}
export const levels = ['板块', '小区', '楼栋', '房源'] as const
export const kinds = [...levels, '交通', '道路', '配套', '规划', '其他'] as const
export const types = ['事实', '体验', '观点', '传闻', '推断'] as const
export const checks = ['待核实', '已核实', '已否定'] as const
export const sources = [
  '个人笔记',
  '实地考察',
  '房源平台',
  '聊天记录',
  '公开文件',
  '网页摘录',
  '导入资料',
  '其他',
] as const
export type Level = (typeof levels)[number]
export type Kind = (typeof kinds)[number]
export const id = (prefix = 'x') => prefix + '_' + crypto.randomUUID().replaceAll('-', '').slice(0, 20)
export function day(shift = 0, from = new Date()) {
  const d = new Date(from)
  d.setDate(d.getDate() + shift)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export function days(a: string, b: string) {
  return Math.round((Date.parse(a) - Date.parse(b)) / 86400000)
}
export function fmt(n: number, digits = 1) {
  return Number(n.toFixed(digits)).toString()
}
export const unique = <T>(list: T[]) => Array.from(new Set(list))
export const textNorm = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '')
const key = z
  .string()
  .min(1)
  .max(150)
  .regex(/^[\p{L}\p{N}_.~|％%²㎡°·/（）()\-]+$/u)
  .refine(s => !['__proto__', 'prototype', 'constructor'].includes(s))
const ref = key.or(z.literal(''))
const small = z.string().max(240)
const nonempty = small.trim().min(1)
const date = z.iso.date()
const num = z.number().min(-1e10).max(1e10)
const point = z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).nullable()
export const validHalf = (m: { ideal: number; worst: number; half?: number }) =>
  m.half === undefined || (m.half > Math.min(m.ideal, m.worst) && m.half < Math.max(m.ideal, m.worst))
const metricSchema = z
  .object({
    key,
    label: nonempty,
    unit: z.string().max(24),
    weight: z.number().min(0).max(10000),
    ideal: num,
    worst: num,
    half: num.optional(),
    limit: num.nullable(),
    maxAge: z.number().int().min(0).max(36500),
    verificationMinutes: z.number().min(0).max(100000).optional(),
    latest: z.boolean(),
    personal: z.boolean(),
    levels: z.array(z.enum(levels)).min(1),
    enabled: z.boolean(),
    commute: z.boolean(),
    routeLabel: small.optional(),
    member: small,
    place: small,
    point,
    desc: z.string().max(1200),
    inspiration: z
      .object({
        title: z.string().max(500),
        check: z.string().max(600),
        anchors: z
          .array(
            z.object({
              doc: key,
              quote: z.string().max(1000),
              role: small,
              date: date.or(z.literal('')),
            }),
          )
          .min(2)
          .max(8),
      })
      .optional(),
  })
  .refine(m => m.ideal !== m.worst, { message: '理想值和最差值不能相同' })
  .refine(validHalf, { message: '50 分对应值须在满分值和零分值之间' })
export type Metric = z.infer<typeof metricSchema>
const revision = z.number().int().positive()
const pauseSchema = z.object({
  rev: revision,
  date,
  level: z.enum(levels),
  why: small,
  match: small,
  score: num.nullable(),
  rival: num.nullable(),
  seen: small.optional(),
  barriers: z
    .array(
      z.object({
        key,
        label: nonempty,
        limit: small,
        unit: small,
        was: small,
        gate: small,
        doc: ref,
      }),
    )
    .max(160),
})
const judgmentSchema = z.object({
  rev: revision,
  date,
  level: z.enum(levels),
  rule: small,
  basis: small,
  match: small,
  subject: ref,
  title: z.string().max(2000),
  rationale: z.string().max(12000),
  next: z.string().max(3000),
  note: z.string().trim().min(1).max(3000),
  anchors: z
    .array(
      z.object({
        doc: key,
        label: small,
        reading: small,
      }),
    )
    .max(8),
})
const profileSchema = z.object({
  type: z.literal('profile'),
  id: z.literal('profile'),
  city: nonempty,
  title: nonempty,
  level: z.enum(levels),
  goals: z.string().max(12000),
  metrics: z.array(metricSchema).max(160),
  ignored: z.array(small),
  decided: ref,
  finalNote: z.string().max(12000),
  judgment: judgmentSchema.optional(),
})
const entitySchema = z.object({
  type: z.literal('entity'),
  id: key,
  generated: z.boolean().optional(),
  listingDoc: key.optional(),
  pause: pauseSchema.optional(),
  name: nonempty,
  kind: z.enum(kinds),
  aliases: z.array(nonempty),
  parent: ref,
  point,
  note: z.string().max(12000),
  status: z.enum(['比较中', '重点关注', '暂放', '背景']),
})
const claimSchema = z.object({
  target: key,
  key,
  scopeFrom: small.optional(),
  extraction: z.enum(['原句', '中位数', '同义归并', '样本占比']).optional(),
  frequency: z
    .object({
      events: z.number().int().nonnegative().max(999999),
      total: z.number().int().positive().max(999999),
    })
    .optional(),
  samples: z.array(num).max(32).optional(),
  inactiveAt: z.number().int().positive().max(8640000000000000).optional(),
  label: nonempty,
  unit: z.string().max(24),
  value: num,
  tree: z.boolean(),
  condition: ref,
  quote: z.string().max(1000),
  ai: z.enum(['新增', '佐证']).optional(),
  aiQuote: z.string().max(700).optional(),
  outdated: z.boolean().optional(),
  personal: z.boolean(),
  check: z.enum(checks).optional(),
  nature: z.enum(types).optional(),
  observedOn: date.optional(),
  until: date.optional(),
})
const edgeSchema = z.object({
  from: key,
  to: key,
  verb: nonempty,
  ai: z.boolean().optional(),
  quote: z.string().max(700).optional(),
  check: z.enum(checks).optional(),
  note: z.string().max(600),
  polarity: z.enum(['利好', '风险', '相关']),
  condition: ref,
})
const fileSchema = z.object({
  container: z.boolean().optional(),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  name: nonempty,
  size: z.number().int().nonnegative(),
  mime: small,
})
export const aiDirections = ['越低越好', '越高越好', '先调查'] as const
const idea = z.object({
  label: nonempty,
  unit: z.string().max(24),
  direction: z.enum(aiDirections),
  quote: z.string().max(700),
  reason: z.string().max(550),
  question: z.string().max(550),
})
export type AiIdea = z.infer<typeof idea>
const aiNote = z.object({
  review: z.array(small).max(32).optional(),
  digest: z.string().max(96),
  at: z.number(),
  model: small,
  summary: z.string().max(3000),
  ideas: z.array(idea).max(50),
  targets: z.array(key).max(200),
  tags: z.array(small).max(24),
  omitted: z.number().nonnegative().int(),
  parts: z.number().int().positive(),
})
export type AiNote = z.infer<typeof aiNote>
const evidenceSchema = z.object({
  type: z.literal('evidence'),
  localOnly: z.boolean().optional(),
  ai: aiNote.optional(),
  id: key,
  title: nonempty,
  text: z.string().max(1500000),
  url: z.string().max(4096),
  source: nonempty,
  origin: small,
  independent: small.optional(),
  channel: z.enum(sources),
  nature: z.enum(types),
  check: z.enum(checks),
  date: date.or(z.literal('')),
  until: date.or(z.literal('')),
  addedAt: z.number(),
  inactiveAt: z.number().int().positive().max(8640000000000000).optional(),
  inactiveNote: z.string().max(500).optional(),
  tags: z.array(nonempty),
  targets: z.array(key),
  claims: z.array(claimSchema).max(300),
  edges: z.array(edgeSchema).max(300),
  files: z.array(fileSchema).max(30),
  memo: z.string().max(12000),
})
const scenarioSchema = z.object({
  type: z.literal('scenario'),
  id: key,
  name: nonempty,
  metrics: z.array(metricSchema),
  muted: z.array(key),
  plans: z.array(key),
  level: z.enum(levels),
  asOf: date.or(z.literal('')),
  includePaused: z.boolean(),
})
const feedSchema = z.object({
  type: z.literal('feed'),
  id: key,
  name: nonempty,
  url: z.string().url().max(4096),
  target: ref,
  auto: z.boolean(),
  last: z.number(),
  lastSuccess: z.number().optional(),
  stamp: small,
  error: small,
})
export const itemSchema = z.discriminatedUnion('type', [
  profileSchema,
  entitySchema,
  evidenceSchema,
  scenarioSchema,
  feedSchema,
])
export type Profile = z.infer<typeof profileSchema>
export type Entity = z.infer<typeof entitySchema>
export type Claim = z.infer<typeof claimSchema>
export type Edge = z.infer<typeof edgeSchema>
export type Attachment = z.infer<typeof fileSchema>
export type Evidence = z.infer<typeof evidenceSchema>
export type Scenario = z.infer<typeof scenarioSchema>
export type Feed = z.infer<typeof feedSchema>
export type Item = z.infer<typeof itemSchema>
export type Space = { id: string; name: string; demo: boolean; rev: number; updated: number; city: string }
export type Version = { rev: number; title: string; at: number; date: string }
export type State = {
  profile: Profile
  entities: Entity[]
  docs: Evidence[]
  scenarios: Scenario[]
  feeds: Feed[]
}
export type Change = {
  title: string
  put?: Item[]
  drop?: string[]
  understand?: 'on' | 'local' | 'once'
  aiMode?: import('./connections.ts').ConsentMode
  expectedAuto?: string
}
export function asState(items: Item[]): State {
  return {
    profile: items.find(i => i.type === 'profile') as Profile,
    entities: items.filter(i => i.type === 'entity'),
    docs: items.filter(i => i.type === 'evidence'),
    scenarios: items.filter(i => i.type === 'scenario'),
    feeds: items.filter(i => i.type === 'feed'),
  }
}
export const toItems = (s: State): Item[] => [
  s.profile,
  ...s.entities,
  ...s.docs,
  ...s.scenarios,
  ...s.feeds,
]
export function apply(items: Item[], change: Change) {
  const index = new Map(items.map(i => [i.id, i]))
  for (const k of change.drop ?? []) index.delete(k)
  for (const item of change.put ?? []) index.set(item.id, item)
  return Array.from(index.values())
}
export const exactKeys = [
  'cost',
  'quote',
  'sold',
  'bed',
  'area',
  'floor',
  'layoutRooms',
  'possibleRooms',
  'bedrooms',
  'insideArea',
  'unspecifiedArea',
]
export function validate(items: Item[]) {
  const { profile: p, entities, docs, feeds, scenarios } = asState(items)
  if (!p || items.length !== new Set(items.map(i => i.id)).size)
    throw Error('空间缺少家庭设置或存在重复编号')
  const map = new Map(entities.map(e => [e.id, e]))
  const check = (k: string) => {
    if (k && !map.has(k)) throw Error('有关联对象已不存在，请刷新后检查资料')
  }
  const uniqueMetrics = (ms: Metric[]) => {
    if (ms.length !== unique(ms.map(m => m.key)).length) throw Error('出现重复指标编号')
    if (ms.length !== unique(ms.map(m => m.label.trim().toLowerCase())).length)
      throw Error('每个指标需要不同的名称')
    for (const m of ms) {
      if (!validHalf(m)) throw Error('50 分对应值须在满分值和零分值之间')
      if (m.commute && (!m.place.trim() || !m.member.trim())) throw Error('请填写通勤成员和地点')
      if (m.commute && (m.ideal > m.worst || m.unit !== '分钟')) throw Error('通勤使用分钟，时间越短越好')
    }
  }
  check(p.decided)
  uniqueMetrics(p.metrics)
  scenarios.forEach(s => {
    uniqueMetrics(s.metrics)
    s.plans.forEach(check)
  })
  for (const e of entities) {
    check(e.parent)
    if (e.parent) {
      const par = map.get(e.parent)!
      if (!isLevel(par.kind) || (isLevel(e.kind) && levels.indexOf(par.kind) >= levels.indexOf(e.kind)))
        throw Error('上级应为更大范围的板块、小区或楼栋')
    }
  }
  for (const d of docs) {
    if (d.until && d.date && d.until < d.date) throw Error('有效截止日不能早于资料日期')
    d.targets.forEach(check)
    for (const c of d.claims) {
      check(c.target)
      check(c.condition)
      if (
        (c.until || d.until) &&
        (c.observedOn || d.date) &&
        (c.until || d.until) < (c.observedOn || d.date)
      )
        throw Error('观测有效截止日不能早于观测日期')
      if (
        c.frequency &&
        (c.frequency.events > c.frequency.total ||
          c.unit !== '%' ||
          Math.abs(c.value - (c.frequency.events / c.frequency.total) * 100) > 1e-7)
      )
        throw Error('样本占比和原始次数不符')
      if (c.tree && exactKeys.includes(c.key)) throw Error('价格、面积、卧室和楼层不能套用到下级对象')
      const m = p.metrics.find(m => m.key === c.key)
      const effectiveCheck = d.check === '已否定' ? '已否定' : (c.check ?? d.check)
      if (effectiveCheck === '已核实') {
        const problem = readingProblem(m ?? c, c.value)
        if (problem) throw Error(problem)
      }
      if (m && m.unit !== c.unit) throw Error('「' + m.label + '」的单位与既有资料不一致，请新建指标')
    }
    for (const e of d.edges) {
      check(e.from)
      check(e.to)
      check(e.condition)
      if (e.from === e.to) throw Error('请为关系选择两个不同的对象')
    }
  }
  feeds.forEach(f => check(f.target))
}
export function isLevel(kind: Kind): kind is Level {
  return (levels as readonly string[]).includes(kind)
}
export function makeMetric(
  key: string,
  label: string,
  unit: string,
  ideal: number,
  worst: number,
  weight: number,
  opts: Partial<Metric> = {},
): Metric {
  return {
    key,
    label,
    unit,
    weight,
    ideal,
    worst,
    limit: null,
    maxAge: 0,
    latest: false,
    personal: false,
    levels: [...levels],
    enabled: true,
    commute: false,
    member: '',
    place: '',
    point: null,
    desc: '',
    ...opts,
  }
}
export function commute(
  member: string,
  place: string,
  weight = 20,
  limit = 45,
  extra: Partial<Metric> = {},
) {
  return makeMetric(id('trip'), member + ' · ' + place, '分钟', 20, 70, weight, {
    limit,
    commute: true,
    member,
    place,
    latest: true,
    maxAge: 120,
    desc: '工作日高峰，单程从门到门。地点变更请新建，不复用旧路线。',
    ...extra,
  })
}
export function makeProfile(city = '武汉市', title = '我的购房决策'): Profile {
  return {
    id: 'profile',
    type: 'profile',
    city,
    title,
    level: '房源',
    goals: '',
    decided: '',
    finalNote: '',
    ignored: [],
    metrics: [
      makeMetric('cost', '购置总成本', '万', 300, 450, 30, {
        levels: ['房源'],
        latest: true,
        maxAge: 60,
        desc: '房款加税费、中介等一次性必付费用。挂牌价单独保留，不自动当作总成本。',
      }),
      makeMetric('bed', '独立卧室数量', '室', 4, 1, 0, {
        levels: ['房源'],
        desc: '按当前可使用的独立卧室计。标称户型、书房和待改造空间不自动计入。',
      }),
      makeMetric('area', '建筑面积', '㎡', 130, 65, 15, { levels: ['房源'] }),
      makeMetric('noise', '夜间噪声', 'dB', 35, 65, 15, {
        levels: ['小区', '楼栋', '房源'],
        maxAge: 365,
        desc: '同一时段、同类位置和窗户状态才适合比较。',
      }),
      makeMetric('park', '步行到公园', '分钟', 5, 30, 10, { latest: true, maxAge: 365 }),
      makeMetric('light', '日照时长', '小时', 5, 0, 10, { levels: ['楼栋', '房源'] }),
      makeMetric('fee', '物业费', '元/㎡', 1, 6, 0, { levels: ['小区', '楼栋', '房源'], latest: true }),
      makeMetric('quote', '挂牌价', '万', 300, 450, 0, { levels: ['房源'], latest: true, maxAge: 60 }),
      makeMetric('sold', '成交价', '万', 300, 450, 0, { levels: ['房源'], latest: true }),
    ],
  }
}
export function newEntity(name = '', kind: Kind = '小区', parent = ''): Entity {
  return {
    id: id('n'),
    type: 'entity',
    name,
    kind,
    parent,
    point: null,
    aliases: [],
    note: '',
    status: isLevel(kind) ? '比较中' : '背景',
  }
}
export function newDoc(data: Partial<Evidence> = {}): Evidence {
  return {
    type: 'evidence',
    id: id('d'),
    title: '',
    source: '个人笔记',
    text: '',
    url: '',
    channel: '个人笔记',
    origin: '',
    nature: '事实',
    check: '待核实',
    date: day(),
    until: '',
    addedAt: Date.now(),
    tags: [],
    targets: [],
    claims: [],
    edges: [],
    files: [],
    memo: '',
    ...data,
  }
}
export function makeClaim(
  target: string,
  m: Pick<Metric, 'key' | 'label' | 'unit'>,
  value: number,
  opts: Partial<Claim> = {},
): Claim {
  return {
    target,
    key: m.key,
    label: m.label,
    unit: m.unit,
    value,
    condition: '',
    tree: false,
    quote: '',
    personal: false,
    ...opts,
  }
}
export const referenced = (d: Evidence) =>
  unique(
    [
      ...d.targets,
      ...d.claims.flatMap(c => [c.target, c.condition]),
      ...d.edges.flatMap(e => [e.from, e.to, e.condition]),
    ].filter(Boolean),
  )
export function ancestors(node: Entity, map: Map<string, Entity>) {
  const out = [node]
  while (out.length < 8) {
    const par = map.get(out[out.length - 1].parent)
    if (!par || out.includes(par)) break
    out.push(par)
  }
  return out
}
export const scoreText = (a: number, b: number) =>
  Math.abs(a - b) < 1e-7 ? fmt(a) : fmt(Math.floor(a * 10) / 10) + '–' + fmt(Math.ceil(b * 10) / 10)
export const scenarioFor = (p: Profile): Scenario => ({
  type: 'scenario',
  id: id('s'),
  name: '我的推演',
  metrics: structuredClone(p.metrics),
  level: p.level,
  asOf: '',
  plans: [],
  muted: [],
  includePaused: true,
})
