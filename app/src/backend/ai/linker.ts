import { incompatibleRole, truncatedUnit } from '../../core/measurement.ts'
import { recordCells } from '../../core/record.ts'
import { supplement } from '../../engines/cognition/scoped-measures.ts'
import { nameSurface, windowLocator, type Span } from '../../core/anchors.ts'
import { seriesMember, statementAt } from '../../core/statement.ts'
import {
  availabilityConcern,
  measurementOwner,
  localListingToken,
  localReference,
  listingScope,
  localDescription,
  hasListingMeasures,
} from '../../engines/cognition/subject.ts'
import { qualifiedName } from '../../core/meaning.ts'
import {
  makeClaim,
  newEntity,
  hasLocationConflict,
  isLevel,
  levels,
  exactKeys,
  unique,
  referenced,
  validate,
  toItems,
} from '../../core/model.ts'
import type { Evidence, Claim, Entity, State, Kind, AiIdea, Item } from '../../core/model.ts'
import { normUnit, fieldUnit } from '../../core/fields.ts'
import { countKeys, supportsRooms, timeKeys, excludesFees } from '../../core/housing.ts'
import { aiField, compact, dropAuto } from '../../core/intelligence.ts'
import { digest } from './reading.ts'
import type { Reading } from './reading.ts'

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
const nameKey = (s: string) =>
  compact(s)
    .replace(/(\d)(?:号楼|#楼?|幢|栋)/g, '$1栋')
    .replace(/[\s·号]/g, '')
    .replace(/(\d)室$/, '$1')
const houseName = (s: string) => clean(s).replace(/(\d)\s*室$/, '$1')
const grounded = (text: string, q: string) => q.trim().length >= 2 && q.length <= 700 && text.includes(q)
function hasNumber(q: string, n: number, u: string) {
  if (!u || !Number.isFinite(n) || Math.abs(n) > 1e10) return false
  const quote = compact(q).replace(/([一二两三四五六七八九])(?=[室房居])/g, (_, x) =>
    String('一二两三四五六七八九'.indexOf(x) + (x === '一' || x === '二' ? 1 : 0)),
  )
  const matches = Array.from(quote.matchAll(/(?<![\d.])[-+]?\d+(?:\.\d+)?(?![\d.])/g))
  const unit = compact(u)
  for (const m of matches) {
    if (Number(m[0]) !== n) continue
    const rest = quote.slice(m.index! + m[0].length)
    if (!rest.startsWith(unit) || unit.length === 0) continue
    if ((unit === '万' || unit === '万元' || unit === '元') && /^(万元?|元)(?:\/|每|一平|一㎡)/.test(rest))
      continue
    if (unit === '米' && rest.startsWith('米/')) continue
    if (
      /^(?:万|万元|元|秒|分钟|米|平方米|平米|平|m2|室)(?:以上|以下|左右|起售|起步|上下|出头|以内|起)/.test(
        rest,
      )
    )
      continue
    return true
  }
  return false
}
const quoteUnits = (u: string) =>
  (
    ({
      万: ['万', '万元'],
      室: ['室', '房', '居'],
      '㎡': ['㎡', '平方米', '平米', '平', 'm²'],
      dB: ['分贝', 'dB'],
      分钟: ['分种', '分钟', 'min'],
      m: ['m', '米'],
      km: ['km', '公里'],
      小时: ['小时'],
      '元/㎡': ['元/平', '元/平米', '元/㎡'],
    }) as Record<string, string[]>
  )[u] || [u]
function checkValue(input: Reading['observations'][number], key: string, target: Entity, unit: string) {
  const { quote: q, value: n } = input
  if (countKeys.includes(key) || timeKeys.includes(key)) {
    if (!supportsRooms(q, key, n)) return false
  } else if (!quoteUnits(unit).some(u => hasNumber(q, n, u))) return false
  if (exactKeys.includes(key) && target.kind !== '房源') return false
  if (['cost', 'sold', 'area', 'quote', 'bed'].includes(key) && n <= 0) return false
  if (key === 'bed' && (!Number.isInteger(n) || n > 20)) return false
  if (/万|分钟|秒|室|dB|㎡/.test(unit) && n < 0) return false
  if (
    key === 'cost' &&
    !/购置总成本|购房总成本|总成本|含税总价|所有费用|全部费用|含费总|落地价|总支出|买入全款|购置成本|含税费|算上税费|全款含税/.test(
      q,
    )
  )
    return false
  if (key === 'cost' && /不含税|未含|另算|另付|另计|待加|需另/.test(q)) return false
  if (key === 'quote' && !/挂牌|报价|要价|叫价|开价|报出|出价/.test(q)) return false
  if (key === 'sold' && !/成交|签约总价/.test(q)) return false
  if (key === 'area' && /套内|使用面积|实用|阳台面积|公摊面积|赠送面积/.test(q) && !/建筑面积|建面/.test(q))
    return false
  if (key === 'area' && /(?:套内|使用面积|实用)[^\d，。]{0,5}$/.test(q.split(String(n))[0])) return false
  if (key === 'area' && !/建面|建筑面积/.test(q)) return false
  if (
    /(?:不到|不超过|不少于|不低于|至少|约为?|大概|接近|超过|起步|[<>≤≥≈])\s*\d|\d\s*(?:万|万元|分钟|米|秒|平)?\s*[-—–～~至到]\s*\d/.test(
      q.replace(/(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}/g, ''),
    )
  )
    return false
  const raw = compact(q)
  if (
    (key === 'cost' || key === 'quote' || key === 'sold') &&
    (raw.match(/\d+(?:\.\d+)?万/g) || []).length > 1
  ) {
    const i = raw.indexOf(n + '万')
    const last =
      raw
        .slice(0, i)
        .split(/\d+(?:\.\d+)?万/)
        .pop() || ''
    if (key === 'cost' && !/总成本|含税|含费|总支出|落地价|全部费用|购置成本/.test(last)) return false
    if (key === 'quote' && !/挂牌|报价|要价|开价|叫价/.test(last)) return false
    if (key === 'sold' && !/成交|签约总价/.test(last)) return false
  }
  return true
}
function scopeSafe(quote: string, text: string, local: Map<string, Set<Entity>>, entity: Entity) {
  const targets = Array.from(local.entries()).flatMap(([k, v]) =>
    Array.from(v)
      .filter(e => e.kind === entity.kind)
      .map(e => ({ k, id: e.id })),
  )
  if (new Set(targets.map(t => t.id)).size <= 1) return true
  // Reject a reading if the same source has two plausible subjects for the same excerpt.
  const index = text.indexOf(quote)
  if (index === -1 || text.indexOf(quote, index + quote.length) >= 0) return false
  const before = nameKey(text.slice(Math.max(0, index - 900), index))
  const inside = nameKey(quote)
  const mentioned = unique(targets.filter(t => inside.includes(t.k)).map(t => t.id))
  if (mentioned.length) return mentioned.length === 1 && mentioned[0] === entity.id
  const matches = targets.map(t => ({ ...t, pos: before.lastIndexOf(t.k) })).sort((a, b) => b.pos - a.pos)
  return (
    !!matches.length &&
    matches[0].pos >= 0 &&
    matches[0].id === entity.id &&
    !matches.slice(1).some(t => t.pos === matches[0].pos && t.id !== entity.id)
  )
}
const matches = (n: Entity, key: string) => [n.name, ...n.aliases].some(t => nameKey(t) === key)
const generic =
  /^(?:接驳车|班车|工作室|学校|地铁|地铁站|公园|交通|公交车|车站|附近|小区|家里|房源|单位|家|高架|医院|幼儿园|这套房|门口|门厅|车位|我的公司|工作地点|南门|东门|北门|西门)$/
function originScope(q: string, name: string, kind: Kind) {
  const k = nameKey(name),
    t = nameKey(q)
  if (!k || generic.test(name) || /[|｜\t\r\n]/.test(name)) return false
  if (kind === '房源') {
    if (/(?:路|街|道|巷|弄|大道|胡同)\s*\d+\s*号?$|\d+\s*号$/.test(name)) return false
    if (/房号未公开|地址不详|房号不详|房号待定|门牌号不明/.test(q)) return false
    const number = k.match(/(\d{3,5})$/)?.[1]
    if (
      !number ||
      !new RegExp('(?<![0-9])' + number + '(?![0-9]|[.]|万|元|平|m2|秒|米|分钟|年|天|个|户|套|层)').test(t)
    )
      return false
  }
  return t.includes(k) || compact(q).includes(compact(name))
}
function protectiveNature(
  d: Evidence,
  c: Reading['observations'][number],
  context: NonNullable<ReturnType<typeof statementAt>>,
): Claim['nature'] {
  if (d.nature === '传闻' || d.nature === '观点' || d.nature === '推断') return d.nature
  if (context.report) return '传闻'
  if (c.condition || context.forecast) return '推断'
  if (c.nature === '事实' && d.nature === '体验') return '体验'
  return c.nature
}
export function mergeReadings(
  s: State,
  source: Evidence,
  parts: { reading: Reading; text: string }[],
  model: string,
) {
  if (source.inactiveAt || source.check === '已否定' || !parts.length)
    throw Error('原文状态已改变，请重新选择。')
  if (parts.some(p => !source.text.includes(p.text))) throw Error('原文已变更，丢弃旧结果。')
  const d = dropAuto(source)
  const foreign = hasLocationConflict(d.text, s.profile.city) || d.tags.includes('需核对城市')
  const all = [...s.entities],
    added: Entity[] = []
  const targetIds = new Set<string>(),
    autoTags = new Set<string>(),
    ideas: AiIdea[] = [],
    summary: string[] = []
  const claims = [...d.claims],
    edges = [...d.edges]
  const originalTargets = new Set(referenced(d))
  let omitted = 0
  const review = new Set<string>()
  for (const { reading: r, text } of parts) {
    if (r.summary.trim()) summary.push(clean(r.summary).slice(0, 380))
    if (foreign) {
      omitted += r.nodes.length + r.links.length + r.observations.length + r.ideas.length
      continue
    }
    for (const raw of r.tags) {
      const k = clean(raw)
      if (k && k.length < 21 && !d.tags.includes(k) && autoTags.size < 12) autoTags.add(k)
    }
    const start = d.text.indexOf(text)
    const locate = windowLocator(d.text, text, d.text.indexOf(text, start + 1) === -1 ? start : undefined)
    const local = new Map<string, Set<Entity>>()
    const unresolved = new Set<string>()
    function bind(n: string, e: Entity) {
      const key = nameKey(n)
      if (!local.has(key)) local.set(key, new Set())
      local.get(key)!.add(e)
      targetIds.add(e.id)
    }
    function resolve(name: string): Entity | undefined {
      const k = nameKey(name)
      if (!k || unresolved.has(k)) return
      const found = local.get(k)
      if (found?.size) return found.size === 1 ? [...found][0] : undefined
      const matchesKnown = all.filter(
        e => matches(e, k) && (originalTargets.has(e.id) || nameKey(text).includes(k)),
      )
      return matchesKnown.length === 1 ? matchesKnown[0] : undefined
    }
    const depth = (k: Kind) => (isLevel(k) ? levels.indexOf(k) : 5)
    if (d.targets.length) {
      for (const e of all) if (d.targets.includes(e.id)) bind(e.name, e)
    }
    const sheet =
      d.targets.length && d.claims.some(c => c.extraction === '原句') && recordCells(d.text)
        ? all.filter(e => e.kind === '房源' && e.listingDoc === d.id && d.targets.includes(e.id))
        : []
    const anchored = sheet.length === 1 ? sheet[0] : undefined
    if (anchored) bind(localListingToken, anchored)
    // Distinguish possible identities from tags, facts or years that the
    // reader incorrectly returned as extra subjects. Never merge two valid
    // identity proposals. Both still have to survive source-level checks.
    const mentions = new Map<Reading['nodes'][number], ReturnType<typeof nameSurface>>()
    for (const n of r.nodes) {
      if (n.kind !== '小区') continue
      const excerpt = locate(n.quote.trim() || n.name)
      if (!excerpt) {
        if (n.quote.trim()) unresolved.add(nameKey(n.name))
        continue
      }
      const suffix = d.text.slice(excerpt.end, excerpt.end + 30)
      const cut = nameKey(excerpt.quote).endsWith(nameKey(n.name)) && /^\s*[（(]/.test(suffix)
      const mention = cut ? ({ kind: 'ambiguous' } as const) : nameSurface(n.name, excerpt.quote)
      if (mention?.kind === 'ambiguous') unresolved.add(nameKey(n.name))
      mentions.set(n, mention)
    }
    const communities = r.nodes.filter(
      n =>
        n.kind === '小区' &&
        !r.nodes.some(x => x.kind === '小区' && x.name === n.parent) &&
        mentions.get(n)?.kind !== 'ambiguous' &&
        (n.quote.trim()
          ? locate(n.quote) && (mentions.get(n)?.kind === 'surface' || originScope(n.quote, n.name, n.kind))
          : locate(n.name)),
    )
    const scopedSubjects = new Map<Entity, Span>()
    const proposed = r.nodes.filter(n => {
      if (n.kind !== '房源') return false
      if (localReference(n.name, n.parent, localListingToken) || originScope(n.quote, n.name, n.kind))
        return true
      return (
        !!locate(n.quote) &&
        hasListingMeasures(n.quote) &&
        communities.some(c => localDescription(clean(n.name), clean(c.name), text))
      )
    })
    for (const node of [...r.nodes].sort((a, b) => depth(a.kind) - depth(b.kind))) {
      const mention = mentions.get(node)
      if (mention?.kind === 'ambiguous') {
        review.add('名称有多个写法或省略了限定内容，需核对上级全称')
        omitted++
        continue
      }
      if (mention?.kind === 'surface') review.add('按原文完整字段恢复括注，不设跨资料别名')
      if (mention?.kind === 'partial') review.add('上级称谓只匹配原文栏位的一部分，需核对全称')
      const name = mention?.kind === 'surface' ? mention.name : clean(node.name),
        k = nameKey(name)
      const span = locate(node.quote)
      // A missing quote can only be restored for a literal, unique parent
      // name. Never repair a supplied false quotation or an invented address.
      const literal =
        !node.quote.trim() && node.kind === '小区' && communities.length === 1 && proposed.length === 1
          ? locate(name)
          : undefined
      const raw = { ...node, quote: span?.quote ?? literal?.quote ?? node.quote }
      let parent = resolve(raw.parent)
      if (literal) review.add('上级名称按原文定位，归属仍待核实')
      const token = localReference(name, raw.parent, localListingToken)
      if (anchored && raw.kind === '房源') {
        if (token && (!raw.parent || parent?.id === anchored.parent)) bind(name, anchored)
        else {
          omitted++
          review.add('原表已有单条对象。其他称呼或房号需单独核实')
        }
        continue
      }
      let provisional = token
      if (
        raw.kind === '房源' &&
        !provisional &&
        proposed.length === 1 &&
        proposed.includes(node) &&
        communities.length === 1 &&
        span
      ) {
        const siteToken = clean(communities[0].name)
        const site = resolve(siteToken)
        // A model may use a description as its *local* target token. The
        // description never becomes a reusable name, identity or alias.
        if (site?.kind === '小区' && name.startsWith(siteToken) && !originScope(raw.quote, name, '房源')) {
          if (
            localDescription(name, siteToken, text) &&
            (clean(raw.parent) === siteToken ||
              r.nodes.some(
                n => n.name === raw.parent && n.kind === '楼栋' && clean(n.parent) === siteToken,
              ))
          ) {
            provisional = true
            parent = site
          }
        }
      }
      if (provisional && raw.kind === '房源') {
        const known = unique([...local.values()].flatMap(set => [...set]))
        const issue = !span
          ? '对象引文未定位'
          : proposed.some(t => t.name !== node.name)
            ? '同一材料另有具名对象'
            : listingScope(d, raw.quote, parent, known, parts.length)
        if (!parent || issue) {
          review.add(issue || '需指定归属')
          omitted++
          continue
        }
        if (!token) review.add('模型给出描述性名称，未采纳为门牌。仅按原文保留临时记录')
        const concern = availabilityConcern(d.text)
        if (concern) review.add(concern)
        let e = all.find(n => n.kind === '房源' && n.parent === parent.id && n.listingDoc === d.id)
        if (!e) {
          const title = parent.name.slice(0, 170) + ' · 房号待核 ' + d.id.slice(-5)
          e = { ...newEntity(title, '房源', parent.id), generated: true, listingDoc: d.id }
          all.push(e)
          added.push(e)
        }
        if (span) scopedSubjects.set(e, span)
        bind(name, e)
        if (token) bind(localListingToken, e)
        bind(e.name, e)
        continue
      }
      if (
        !k ||
        (!span && !literal) ||
        name.length > 135 ||
        (raw.kind === '楼栋' && /(?:高|低|中|中间|底|顶)(?:楼)?层$/.test(name)) ||
        !grounded(text, raw.quote) ||
        !originScope(raw.quote, name, raw.kind) ||
        targetIds.size >= 160
      ) {
        omitted++
        continue
      }
      if (raw.parent && (!parent || !isLevel(parent.kind) || depth(parent.kind) >= depth(raw.kind))) {
        omitted++
        continue
      }
      if (
        (raw.kind === '楼栋' && (!parent || parent.kind !== '小区')) ||
        (raw.kind === '房源' &&
          (!parent || !isLevel(parent.kind) || !['小区', '楼栋'].includes(parent.kind)))
      ) {
        omitted++
        continue
      }
      const matchesExact = all.filter(e => e.kind === raw.kind && matches(e, k))
      const within = parent ? matchesExact.filter(e => e.parent === parent.id) : matchesExact
      if (within.length > 1 || (!within.length && matchesExact.some(e => !e.parent))) {
        omitted++
        continue
      }
      let e = within[0]
      if (!e) {
        const localName = raw.kind === '房源' ? houseName(name) : name
        const title =
          parent &&
          ['楼栋', '房源'].includes(raw.kind) &&
          !nameKey(localName).includes(nameKey(parent.name))
            ? parent.name + ' ' + localName
            : localName
        if (title.length > 220) {
          omitted++
          continue
        }
        const suffix = parent
          ? all.filter(v => v.parent === parent.id && v.kind === raw.kind && matches(v, nameKey(title)))
          : []
        if (suffix.length > 1) {
          omitted++
          continue
        }
        if (suffix.length) e = suffix[0]
        else {
          e = { ...newEntity(title, raw.kind, parent?.id || ''), generated: true }
          all.push(e)
          added.push(e)
        }
      }
      bind(name, e)
      if (mention?.kind === 'surface') bind(node.name, e)
      bind(e.name, e)
    }
    for (const raw of r.observations) {
      const span = locate(raw.quote)
      if (!span) {
        review.add('读数引文无法唯一定位，请补全上下文')
        omitted++
        continue
      }
      const c = { ...raw, quote: span.quote }
      const entity = resolve(c.target),
        plan = resolve(c.condition)
      const u = normUnit(compact(c.unit))
      const f = aiField(c.label, u, s.profile.metrics, c.quote)
      const unit = fieldUnit(f.key, u)
      const m = s.profile.metrics.find(m => m.key === f.key)
      const convert = unit === '元' && f.unit === '万' && ['cost', 'sold', 'quote'].includes(f.key)
      const value = convert ? c.value / 10000 : c.value
      if (seriesMember(d.text, c.quote, c.value, span.start)) {
        review.add('多个数字共用单位，需核对各分量的对应关系，暂不录成单值')
        omitted++
        continue
      }
      const scoped = statementAt(d.text, c.quote, c.value, span.start)
      if (!scoped || scoped.observed === null || scoped.negative) {
        review.add(
          !scoped
            ? '读数引文未定位'
            : scoped.negative
              ? '有否定或更正，需核对原值'
              : '观测时间有歧义或日期无效',
        )
        omitted++
        continue
      }
      if (
        incompatibleRole(scoped.local, c.label, unit, c.value) ||
        incompatibleRole(c.quote, c.label, unit, c.value)
      ) {
        review.add('局部读数与总量角色不同，请核对原字段')
        omitted++
        continue
      }
      const context = scoped.sentence,
        observedOn = scoped.observed
      const repeatedPlace =
        m?.commute &&
        s.profile.metrics.some(v => v.key !== m.key && v.commute && compact(v.place) === compact(m.place))
      if (
        (d.until && observedOn && observedOn > d.until) ||
        (m?.commute &&
          (!compact(context).includes(compact(m.place)) ||
            (m.routeLabel && qualifiedName('到' + m.place, m.unit, c.quote) !== m.routeLabel) ||
            value < 0 ||
            (repeatedPlace && !compact(context).includes(compact(m.member))))) ||
        !entity ||
        !grounded(text, c.quote) ||
        !f.label ||
        f.label.length > 80 ||
        !unit ||
        unit.length > 24 ||
        (!convert && f.unit !== unit) ||
        truncatedUnit(scoped.local, c.value, unit) ||
        !checkValue(c, f.key, entity, unit) ||
        ((countKeys.includes(f.key) || timeKeys.includes(f.key)) &&
          !supportsRooms(context, f.key, c.value)) ||
        (f.key === 'cost' && excludesFees(context)) ||
        (c.condition && (!plan || plan.id === entity.id)) ||
        claims.length >= 300
      ) {
        omitted++
        continue
      }
      if (
        entity.kind === '房源' &&
        /(?:别的|其他|另一|对面|邻居家的|隔壁)(?:一?套|房源|户型)|(?:小区|项目|楼盘|通用)(?:的)?(?:示意图|样板|户型图)|并非(?:该|这|本)套/.test(
          scoped.sentence,
        )
      ) {
        review.add('该读数可能属于其他对象或背景示意')
        omitted++
        continue
      }
      if (scopedSubjects.size) {
        const reach = measurementOwner(scoped.local, scoped.sentence)
        const child = scopedSubjects.has(entity)
        const parent = entity.kind === '小区' || entity.kind === '楼栋'
        if (
          (child || parent) &&
          (reach === 'other' || (child && reach === 'parent') || (parent && reach === 'record'))
        ) {
          review.add('读数未能支持所指层级，不在单条记录和上级之间传递')
          omitted++
          continue
        }
      }
      if (
        anchored &&
        d.claims.some(
          v =>
            v.target === anchored.id &&
            v.extraction === '原句' &&
            v.unit === f.unit &&
            v.value === value &&
            (v.target !== entity.id || v.key !== f.key) &&
            !!v.quote &&
            (v.quote.includes(c.quote) || c.quote.includes(v.quote)),
        )
      ) {
        omitted++
        review.add('同一表格读数已有明确字段和归属，不重复计入另一口径或对象')
        continue
      }
      if (!scopeSafe(c.quote, text, local, entity)) {
        omitted++
        continue
      }
      const condition = plan?.id || '',
        nature = protectiveNature(d, c, scoped)
      const index = claims.findIndex(
        v =>
          v.target === entity.id &&
          v.condition === condition &&
          v.key === f.key &&
          v.unit === f.unit &&
          v.value === value &&
          ((v.observedOn || d.date) === (observedOn || d.date) ||
            (!v.observedOn && !v.ai && !!observedOn && !!v.quote && c.quote.includes(v.quote))),
      )
      if (index >= 0) {
        const prior = claims[index]
        if ((prior.check ?? d.check) === '待核实' && !prior.ai)
          claims[index] = {
            ...prior,
            ai: '佐证',
            aiQuote: c.quote,
            observedOn: observedOn || prior.observedOn,
            outdated: undefined,
            check: '待核实',
            nature: prior.nature && prior.nature !== '事实' ? prior.nature : nature,
          }
        continue
      }
      claims.push(
        makeClaim(entity.id, f, value, {
          observedOn: observedOn || undefined,
          quote: c.quote,
          aiQuote: c.quote,
          ai: '新增',
          check: '待核实',
          condition,
          nature,
        }),
      )
    }
    for (const [e, range] of scopedSubjects) {
      const reserved = new Set(
        r.observations
          .filter(c => c.condition || c.nature !== '事实')
          .map(c => aiField(c.label, c.unit, s.profile.metrics, c.quote).key),
      )
      const extra = supplement(d, e, range, claims, s.profile.metrics, reserved).slice(
        0,
        300 - claims.length,
      )
      if (extra.length) review.add('按同一条原句补录 ' + extra.length + ' 个读数，仍需核实')
      claims.push(...extra)
    }
    for (const raw of r.links) {
      const found = locate(raw.quote)
      if (!found) {
        omitted++
        continue
      }
      const e = { ...raw, quote: found.quote }
      const from = resolve(e.from),
        to = resolve(e.to),
        condition = resolve(e.condition)
      if (
        !from ||
        !to ||
        from.id === to.id ||
        !clean(e.verb) ||
        !grounded(text, e.quote) ||
        (e.condition && !condition) ||
        edges.length >= 300
      ) {
        omitted++
        continue
      }
      const inQuote = (n: Entity) => [n.name, ...n.aliases].some(x => nameKey(e.quote).includes(nameKey(x)))
      if (!inQuote(from) && !inQuote(to)) {
        omitted++
        continue
      }
      if (
        edges.some(
          k =>
            k.to === to.id &&
            k.from === from.id &&
            k.verb === clean(e.verb) &&
            k.condition === (condition?.id || ''),
        )
      )
        continue
      edges.push({
        from: from.id,
        to: to.id,
        verb: clean(e.verb).slice(0, 60),
        condition: condition?.id || '',
        note: e.quote.slice(0, 580),
        polarity: e.polarity,
        ai: true,
        quote: e.quote,
        check: '待核实',
      })
    }
    for (const raw of r.ideas) {
      const found = locate(raw.quote)
      if (!found) {
        omitted++
        continue
      }
      const g = { ...raw, quote: found.quote }
      if (
        !grounded(text, g.quote) ||
        !clean(g.label) ||
        g.label.length > 80 ||
        g.unit.length > 24 ||
        ideas.length >= 50
      ) {
        omitted++
        continue
      }
      const f = aiField(clean(g.label), g.unit, s.profile.metrics, g.quote)
      if (fieldUnit(f.key, g.unit) !== f.unit) {
        omitted++
        continue
      }
      if (ideas.some(i => i.label === f.label && i.unit === f.unit && i.direction === g.direction)) continue
      ideas.push({
        label: f.label,
        unit: f.unit,
        direction: g.direction,
        reason: clean(g.reason).slice(0, 450),
        question: clean(g.question).slice(0, 450),
        quote: g.quote,
      })
    }
  }
  if (foreign) summary.unshift('城市归属可能不符，已隔离全部结构化提议。')
  const targets = Array.from(targetIds).filter(k => !d.targets.includes(k)),
    tags = Array.from(autoTags)
  const out: Evidence = {
    ...d,
    targets: unique([...d.targets, ...targets]),
    tags: unique([...d.tags, ...tags]),
    claims,
    edges,
    ai: {
      digest: digest(source),
      at: Date.now(),
      model,
      ...(review.size ? { review: [...review] } : {}),
      summary:
        [...Array.from(review, v => '待核 · ' + v), ...unique(summary)].join('\n').slice(0, 2800) ||
        '暂未找到有直接依据的内容。',
      ideas,
      targets,
      tags,
      omitted,
      parts: parts.length,
    },
  }
  const state = { ...s, entities: all, docs: s.docs.map(doc => (doc.id === out.id ? out : doc)) }
  validate(toItems(state))
  return { put: [...added, out] as Item[], state, added, doc: out, omitted }
}
