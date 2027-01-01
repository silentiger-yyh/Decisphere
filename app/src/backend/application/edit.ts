import { pauseRecord, reconsider, recordJudgment } from '../../engines/decision/memory.ts'
import { z } from 'zod'
import {
  checks,
  levels,
  types,
  id,
  unique,
  makeMetric,
  commute,
  makeClaim,
  newEntity,
  newDoc,
  scenarioFor,
  validHalf,
  kinds,
  exactKeys,
  isLevel,
} from '../../core/model.ts'
import type { Metric, Evidence, Change, Scenario, Claim, State } from '../../core/model.ts'
import { dropAuto } from '../../core/intelligence.ts'
import { claimCheck, reasonInactive } from '../../core/engine.ts'
import { readingProblem } from '../../core/housing.ts'
import { validity } from '../../core/archive.ts'
import { routePlace } from '../../core/meaning.ts'
import { definition, derivedKey, fieldFor } from '../../core/fields.ts'
import { ingest } from '../../engines/cognition/intake.ts'
import { key, small, tagList, dateInput } from './intake.ts'
import type { Snapshot } from './project.ts'
import type { Candidate } from '../../engines/cognition/indicators.ts'
import { LocalError } from '../persistence/storage.ts'

export const number = z
  .union([
    z.number(),
    z
      .string()
      .trim()
      .regex(/^-?(?:\d+|\d*\.\d+)$/)
      .transform(Number),
  ])
  .pipe(z.number().finite().min(-1e10).max(1e10))
const maybe = number
  .or(z.literal(''))
  .or(z.null())
  .transform(n => (n === '' ? null : n))
const amount = number.pipe(z.number().nonnegative().max(10000))
const check = z.enum(checks)
const title = small.min(1)
const long = z.string().max(12000)
const entity = z.object({
  id: small.default(''),
  name: title,
  kind: z.enum(kinds),
  parent: small.default(''),
  status: z.enum(['比较中', '重点关注', '暂放', '背景']),
  aliases: z.string().max(2400).default(''),
  pauseReason: small.optional(),
  note: long.default(''),
  lat: maybe.default(null),
  lon: maybe.default(null),
})
const metricInput = z.object({
  key: small.default(''),
  label: small,
  unit: small.max(24),
  weight: amount,
  limit: maybe,
  ideal: number,
  worst: number,
  half: maybe.optional(),
  maxAge: number.pipe(z.number().int().min(0).max(36500)),
  verificationMinutes: maybe.optional(),
  member: small.default(''),
  place: small.default(''),
  commute: z.boolean().default(false),
  lat: maybe.optional(),
  lon: maybe.optional(),
  latest: z.boolean().default(true),
  enabled: z.boolean().default(true),
  desc: long.max(1200).default(''),
  personal: z.boolean().optional(),
})
const address = z.object({ id: key })
const observation = address.extend({
  index: z.number().int().min(-1),
  active: z.boolean().optional(),
  check: check.optional(),
  observedOn: dateInput.optional(),
  until: dateInput.optional(),
  target: key.optional(),
  value: number.optional(),
  key: key.optional(),
  quote: z.string().max(1000).optional(),
  tree: z.boolean().optional(),
  condition: small.optional(),
})
const docEdit = address.extend({
  title,
  source: title,
  origin: small,
  independent: small.optional(),
  date: dateInput,
  until: dateInput,
  tags: z.string().max(2400),
  nature: z.enum(types),
  memo: long,
  check,
  text: z.string().max(1500000).optional(),
  target: small.optional(),
  localOnly: z.boolean().optional(),
  verifyAll: z.boolean().default(false),
})
export const experiment = z.object({
  id: small.default(''),
  name: small.default(''),
  level: z.enum(levels).optional(),
  asOf: dateInput.default(''),
  includePaused: z.boolean().default(false),
  plans: z.array(key).max(100).default([]),
  muted: z.array(key).max(240).default([]),
  rules: z
    .array(z.object({ key, limit: maybe, weight: amount }))
    .max(160)
    .default([]),
})
export function scenario(p: Snapshot, raw: unknown): Scenario {
  const input = experiment.parse(raw)
  const old = p.s.scenarios.find(s => s.id === input.id)
  if (input.id && !old) throw new LocalError('这份推演已不存在。')
  if (old && !input.rules.length) return old
  const profile = p.s.profile
  const saved = old || scenarioFor(profile)
  const available = new Map(
    (old ? saved.metrics : [...saved.metrics, ...p.decision.scope.metrics]).map(m => [m.key, m]),
  )
  const missing = input.rules.some(r => !available.has(r.key))
  if (missing) throw new LocalError('试算指标已变化，请刷新页面。', 409)
  for (const r of input.rules) {
    const m = available.get(r.key)!
    available.set(r.key, { ...m, limit: r.limit, weight: r.weight, enabled: true })
  }
  return {
    ...saved,
    level: input.level || profile.level,
    name: input.name || saved.name,
    asOf: input.asOf,
    includePaused: input.includePaused,
    plans: input.plans,
    muted: input.muted,
    metrics: [...available.values()],
  }
}
export function getDocument(p: Snapshot, id: string) {
  const d = p.lookup.get(id)
  if (!d) throw new LocalError('找不到资料。请刷新当前空间。', 404)
  return d
}

export function suggestedRoutes(s: State, ideas: Candidate[]) {
  const existing = new Set(s.profile.metrics.map(m => m.key))
  return ideas.flatMap(c => {
    const place = routePlace(c.metric.label)
    if (
      !place ||
      c.metric.unit !== '分钟' ||
      existing.has(c.metric.key) ||
      !c.subjects ||
      c.metric.key !== derivedKey(c.metric.label, '分钟')
    )
      return []
    return [
      {
        id: c.metric.key,
        place,
        label: c.metric.label,
        name: c.metric.label + ' · ' + c.subjects + ' 个对象 · ' + c.origins + ' 条来源链',
      },
    ]
  })
}

function modifyMetric(s: State, args: unknown, ideas: Candidate[]): Change {
  const { lat, lon, ...input } = metricInput.parse(args),
    profile = s.profile
  const metric = profile.metrics.find(m => m.key === input.key)
  const idea = ideas.find(i => i.metric.key === input.key)
  if (input.key && !metric && !idea) throw new LocalError('这项提议已发生变化，请刷新后重试。', 409)
  if (input.ideal === input.worst || !validHalf({ ...input, half: input.half ?? undefined }))
    throw new LocalError('满分和零分读数必须不同，中间值应介于二者之间。')
  let m: Metric
  if (input.commute) {
    if (!input.member || !input.place || input.ideal >= input.worst)
      throw new LocalError('请填写家庭成员和工作地点，通勤越短越好。')
    if (metric?.commute && input.place !== metric.place)
      throw new LocalError('目的地改变后请新增通勤，并停用旧路线。旧记录会保留。')
    if (metric && !metric.commute) throw new LocalError('不能把既有评价规则直接改成通勤。')
    const binding = suggestedRoutes(s, ideas).find(r => r.id === input.key)
    if (idea && !metric && (!binding || binding.place !== input.place))
      throw new LocalError('所选路线与地点不一致，请重新选择。')
    const inferred = binding ?? suggestedRoutes(s, ideas).find(r => r.label === '到' + input.place)
    m =
      metric ??
      commute(
        input.member,
        input.place,
        input.weight,
        45,
        inferred ? { key: inferred.id, routeLabel: inferred.label } : {},
      )
  } else {
    if (metric?.commute) throw new LocalError('通勤规则请在家庭通勤中编辑。')
    if (!input.label) throw new LocalError('请填写指标名称。')
    const field = fieldFor(input.label, input.unit, [])
    const policy = definition(field.key)
    if (!metric && !idea) {
      if (profile.metrics.some(v => v.key === field.key))
        throw new LocalError('该口径已有规则，请直接编辑原指标。')
      if (field.unit !== input.unit)
        throw new LocalError('该口径的标准单位为「' + field.unit + '」，请换算后录入。')
    }
    m =
      metric ??
      idea?.metric ??
      makeMetric(
        field.key,
        input.label,
        input.unit,
        input.ideal,
        input.worst,
        input.weight,
        policy ? { levels: policy.levels, latest: policy.latest, maxAge: policy.maxAge } : {},
      )
    if (m.unit !== input.unit && (metric || idea))
      throw new LocalError('历史指标的单位不能改变。可添加其他口径。')
  }
  const label = input.commute ? input.member + ' · ' + input.place : input.label
  const next: Metric = {
    ...m,
    ...input,
    label,
    unit: input.commute ? '分钟' : input.unit,
    key: m.key,
    verificationMinutes:
      input.verificationMinutes === undefined
        ? m.verificationMinutes
        : (input.verificationMinutes ?? undefined),
    half: input.half ?? undefined,
    personal: input.personal ?? m.personal,
  }
  if (input.commute && (lat !== undefined || lon !== undefined)) {
    if ((lat == null) !== (lon == null)) throw new LocalError('请同时填写经纬度。')
    if (lat != null && lon != null && (Math.abs(lat) > 90 || Math.abs(lon) > 180))
      throw new LocalError('经度应在 ±180°，纬度应在 ±90° 范围内。')
    next.point = lat != null && lon != null ? { lat, lon } : null
  }
  if (
    profile.metrics.some(
      x =>
        x.key !== next.key &&
        x.label.normalize('NFKC').replace(/\s/g, '') === next.label.normalize('NFKC').replace(/\s/g, ''),
    )
  )
    throw new LocalError('指标名称已存在，请改名或编辑原指标。')
  const list = [...profile.metrics.filter(t => t.key !== next.key), next]
  return {
    title: (metric ? '调整' : '采用') + '指标 · ' + label,
    put: [{ ...profile, metrics: list, ignored: profile.ignored.filter(id => id !== next.key) }],
  }
}
function modifyObservation(p: Snapshot, args: unknown): Change {
  const v = observation.parse(args),
    d = getDocument(p, v.id)
  let c = d.claims[v.index]
  if (v.index === -1) {
    const field = p.s.profile.metrics.find(m => m.key === v.key)
    if (!field || !v.target || v.value === undefined)
      throw new LocalError('请选择归属对象和指标，填写读数。')
    c = makeClaim(v.target, field, v.value, { check: '待核实' })
  }
  if (!c) throw new LocalError('找不到这一项，请重新查看资料。')
  if (v.tree && exactKeys.includes(c.key)) throw new LocalError('房屋价格、面积与户型只能属于单一房源。')
  if (v.condition && p.decision.result.entities.get(v.condition)?.kind !== '规划')
    throw new LocalError('请选择有效的规划前提。')
  const manual =
    (v.condition !== undefined && v.condition !== c.condition) ||
    (v.value !== undefined && v.value !== c.value) ||
    (v.target !== undefined && v.target !== c.target)
  const next: Claim = {
    ...c,
    condition: v.condition ?? c.condition,
    value: v.value ?? c.value,
    target: v.target ?? c.target,
    tree: v.tree ?? c.tree,
    check: v.check ?? (manual ? '待核实' : c.check),
    quote: v.quote ?? c.quote,
    observedOn: v.observedOn === undefined ? c.observedOn : v.observedOn || undefined,
    until: v.until === undefined ? c.until : v.until || undefined,
    inactiveAt: v.active === undefined ? c.inactiveAt : v.active ? undefined : Date.now(),
  }
  if (!p.decision.result.entities.has(next.target)) throw new LocalError('请先选择当前空间中的对象。')
  if (exactKeys.includes(next.key) && p.decision.result.entities.get(next.target)?.kind !== '房源')
    throw new LocalError('价格、面积、卧室和楼层需要明确到具体房源。')
  if (next.until && (next.observedOn || d.date) > next.until)
    throw new LocalError('有效截止日不能早于观测日。')
  if (
    manual ||
    (v.quote !== undefined && v.quote !== c.quote) ||
    (next.scopeFrom && next.scopeFrom !== d.source && v.check === '已核实')
  ) {
    delete next.scopeFrom
    delete next.samples
    delete next.frequency
    delete next.extraction
    delete next.ai
    delete next.aiQuote
    delete next.outdated
  }
  if (next.check === '已核实' && d.check === '已否定')
    throw new LocalError('此资料已被否定，请先复核原件。')
  const claims = d.claims.slice()
  if (v.index === -1) claims.push(next)
  else claims[v.index] = next
  return { title: '更新观测 · ' + c.label, put: [{ ...d, claims }] }
}
function modifyDocument(p: Snapshot, raw: unknown): Change {
  const { tags, verifyAll, target, text, ...values } = docEdit.parse(raw)
  const old = getDocument(p, values.id)
  // The WPF multiline control normalizes line endings. Preserve the original text and offsets.
  const changed = text !== undefined && text.replace(/\r\n?/g, '\n') !== old.text.replace(/\r\n?/g, '\n')
  const reassigned = !!target && (old.targets.length !== 1 || old.targets[0] !== target)
  if (target && !p.decision.result.entities.has(target))
    throw new LocalError('找不到这个对象。请重新选择。')
  if (reassigned && verifyAll) throw new LocalError('请先保存新归属，再逐项核实观测。')
  if (values.date && values.until && values.date > values.until)
    throw new LocalError('请检查有效截止日期。')
  let doc: Evidence = {
    ...old,
    ...values,
    text: changed ? text! : old.text,
    independent: changed || reassigned ? undefined : (values.independent ?? old.independent),
    tags: tagList(tags),
    targets: target === undefined ? old.targets : target ? [target] : [],
  }
  if (changed) {
    const clean = dropAuto(doc, true)
    const claims = clean.claims
      .filter(c => !c.extraction || c.inactiveAt || claimCheck(old, c) !== '待核实')
      .map(c =>
        c.inactiveAt || claimCheck(old, c) === '已否定'
          ? c
          : { ...c, check: '待核实' as const, outdated: true },
      )
    doc = { ...clean, check: '待核实', claims, targets: target ? [target] : [], edges: [], ai: undefined }
    const rechecked = ingest(p.s, [doc])
    return { title: '修订原文并重新识别 · ' + doc.title, put: [...rechecked.entities, ...rechecked.docs] }
  }
  if (reassigned && target) {
    const oldTargets = unique([
      ...old.targets,
      ...old.claims.filter(c => !c.inactiveAt && claimCheck(old, c) !== '已否定').map(c => c.target),
    ])
    if (oldTargets.length > 1 || old.edges.length)
      throw new LocalError('此资料涉及多个对象或关系，请在单条观测中修改对象。')
    const subject = p.decision.result.entities.get(target)!
    if (old.claims.length && !isLevel(subject.kind)) throw new LocalError('这些读数需要归属到可比较对象。')
    if (old.claims.some(c => exactKeys.includes(c.key)) && subject.kind !== '房源')
      throw new LocalError('原文包含房源专属读数，请选择具体房源。')
    // Explicit reassignment invalidates the old trust, inference and inheritance.
    // Previously withdrawn or denied observations stay withdrawn.
    const claims = doc.claims.map(c =>
      c.inactiveAt || claimCheck(old, c) === '已否定'
        ? c
        : {
            ...c,
            target,
            tree: false,
            ai: undefined,
            aiQuote: undefined,
            check: '待核实' as const,
            outdated: true,
          },
    )
    doc = { ...doc, claims, ai: undefined, check: '待核实' }
    if (!old.claims.length && !reasonInactive(doc, p.date)) {
      const r = ingest(p.s, [doc])
      if (!r.entities.length && r.docs[0].targets.every(id => id === target)) doc = r.docs[0]
    }
    return { title: '修改归属并等待核实 · ' + doc.title, put: [doc] }
  }
  if (verifyAll) {
    if (values.check !== '已核实' || doc.inactiveAt) throw new LocalError('请先把有效的原件设为已核实。')
    doc.claims = doc.claims.map(c =>
      c.outdated || reasonInactive(doc, p.date, c) ? c : { ...c, check: '已核实' },
    )
  }
  return { title: '修改资料 · ' + doc.title, put: [doc] }
}
export function unassigned(p: Snapshot) {
  return p.active.filter(
    d => d.text.trim() && !d.ai && !d.claims.length && !d.edges.length && !d.targets.length,
  )
}
export function edit(p: Snapshot, op: string, args: unknown, ideas = p.decision.candidates): Change {
  const { s } = p,
    profile = s.profile
  switch (op) {
    case 'rebuild': {
      const docs = unassigned(p)
      if (!docs.length) throw new LocalError('没有需要重新识别的有效资料。')
      const result = ingest(s, docs)
      const fresh = result.docs.filter(d => d.targets.length || d.claims.length)
      if (!fresh.length)
        throw new LocalError(
          '重新检查了 ' + docs.length + ' 份正文，没有发现能明确归属的读数。原资料保持不变。',
        )
      return {
        title: '本地检查 ' + docs.length + ' 份旧资料，新关联 ' + fresh.length + ' 份',
        put: [...result.entities, ...fresh],
      }
    }
    case 'metric':
      return modifyMetric(s, args, ideas)
    case 'observation':
      return modifyObservation(p, args)
    case 'measure': {
      const v = z
        .object({
          key,
          target: key,
          value: number,
          date: z.iso.date(),
          note: small.min(1),
          verified: z.boolean(),
        })
        .parse(args)
      const m = profile.metrics.find(t => t.key === v.key)
      const e = p.decision.result.entities.get(v.target)
      if (!m || !e || !isLevel(e.kind) || !m.levels.includes(e.kind) || v.date > p.date)
        throw new LocalError('请核对指标、适用对象和实测日期。')
      const problem = readingProblem(m, v.value)
      if (problem) throw new LocalError(problem + '。')
      const quote = m.label + ' ' + v.value + m.unit + '。' + v.note
      const d = newDoc({
        title: ('实测 · ' + e.name + ' · ' + m.label).slice(0, 200),
        text: quote,
        targets: [e.id],
        check: v.verified ? '已核实' : '待核实',
        nature: '事实',
        localOnly: true,
        channel: '实地考察',
        source: '本人实测',
        date: v.date,
        claims: [makeClaim(e.id, m, v.value, { quote })],
      })
      return { title: '补充实测 · ' + m.label, put: [d] }
    }
    case 'editDoc':
      return modifyDocument(p, args)
    case 'validity': {
      const { id, active, note } = address
        .extend({ active: z.boolean(), note: small.default('') })
        .parse(args)
      const d = getDocument(p, id)
      return {
        title: (active ? '恢复资料' : '设为无效') + ' · ' + d.title,
        put: [validity(d, active, Date.now(), note)],
      }
    }
    case 'household': {
      const v = z
        .object({
          title,
          level: z.enum(levels),
          goals: long,
          decided: small.optional(),
          finalNote: long.optional(),
        })
        .parse(args)
      return { title: '修改家庭需求与决策记录', put: [{ ...profile, ...v }] }
    }
    case 'ignore': {
      const { id } = address.parse(args)
      const ignored = profile.ignored.includes(id)
        ? profile.ignored.filter(t => t !== id)
        : [...profile.ignored, id]
      return { title: '修改候选指标的可见范围', put: [{ ...profile, ignored }] }
    }
    case 'remember': {
      const { note, basisRevision } = z
        .object({ note: z.string().trim().min(1).max(3000), basisRevision: z.number().int().positive() })
        .parse(args)
      if (basisRevision !== p.rev) throw new LocalError('记录期间判断已变，请重新打开当前判断。')
      return {
        title: '记录家庭判断 · ' + p.date,
        put: [{ ...profile, judgment: recordJudgment(p.decision, note) }],
      }
    }
    case 'keepPaused': {
      const { id, token } = address.extend({ token: small.min(1) }).parse(args)
      const e = s.entities.find(x => x.id === id)
      if (!e?.pause || !reconsider(p.decision).some(t => t.id === id && t.token === token))
        throw new LocalError('这条提醒已经变化，请重新查看。')
      return { title: '继续暂放 · ' + e.name, put: [{ ...e, pause: { ...e.pause, seen: token } }] }
    }
    case 'entity': {
      const { lat, lon, aliases, pauseReason, ...v } = entity.parse(args)
      const old = s.entities.find(n => n.id === v.id)
      if (v.id && !old) throw new LocalError('对象不存在。')
      const base = old ?? newEntity(v.name, v.kind, v.parent)
      if ((lat === null) !== (lon === null)) throw new LocalError('请同时填写经纬度。')
      const point = lat !== null && lon !== null ? { lat, lon } : null
      const pause =
        v.status !== '暂放'
          ? undefined
          : old?.status === '暂放' && old.pause
            ? { ...old.pause, why: pauseReason ?? old.pause.why }
            : pauseRecord(p.decision, base.id, pauseReason ?? '')
      return {
        title: '确认对象 · ' + v.name,
        put: [{ ...base, ...v, id: base.id, pause, aliases: tagList(aliases), point, generated: false }],
      }
    }
    case 'saveScenario': {
      const next = scenario(p, args)
      return { title: '保存推演 · ' + next.name, put: [next] }
    }
    case 'dropScenario': {
      const { id } = address.parse(args)
      if (!s.scenarios.some(t => t.id === id)) throw new LocalError('情景不存在。')
      return { title: '移除已保存的推演', drop: [id] }
    }
    case 'watch': {
      const v = z
        .object({ doc: small.default(''), feed: small.default(''), enabled: z.boolean() })
        .parse(args)
      const old = s.feeds.find(q => q.id === v.feed)
      if (old) return { title: '修改网页跟踪', put: [{ ...old, auto: v.enabled }] }
      const doc = getDocument(p, v.doc)
      if (!/^https:\/\//i.test(doc.url)) throw new LocalError('仅支持公开 HTTPS 网址。')
      const existing = s.feeds.find(t => t.url === doc.url)
      return {
        title: '设置公开网页跟踪',
        put: [
          existing
            ? { ...existing, auto: v.enabled }
            : {
                id: id('feed'),
                type: 'feed',
                name: doc.title,
                url: doc.url,
                target: doc.targets[0] || '',
                auto: v.enabled,
                last: 0,
                stamp: '',
                error: '',
              },
        ],
      }
    }
    default:
      throw new LocalError('未知的编辑命令。', 404)
  }
}
