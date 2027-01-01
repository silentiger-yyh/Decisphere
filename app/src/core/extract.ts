import {
  hasLocationConflict,
  isLevel,
  makeClaim,
  makeMetric,
  newDoc,
  newEntity,
  sources,
  types,
  unique,
  day,
  referenced,
  levels,
} from './model.ts'
import type { Claim, Metric, Entity, State, Evidence, Kind, Level } from './model.ts'
import {
  categoricalLabel,
  compositeColumns,
  possibleUnit,
  literalReading,
  generalUnits,
  incompatibleRole,
  distanceSuffix,
  metricalTail,
} from './measurement.ts'
import { groupSources, reasonInactive } from './engine.ts'
import { countKeys, homeFacts, housingField, timeKeys, excludesFees } from './housing.ts'
import { dict, derivedKey, fieldFor, normUnit, vocabulary, fieldUnit } from './fields.ts'
export { derivedKey, fieldFor, normUnit } from './fields.ts'
const mini = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase()
const escapeRe = (s: string) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
const skipPattern =
  /^(?:第|约|有|是|才|共|仅|超|到|耗时|物件|编号|日期|联系|楼栋|截图|摘录点|电话|门牌|楼号|房号|单元|发表|数据|时间)$/
const chinese: Record<string, string> = {
  一: '1',
  二: '2',
  两: '2',
  三: '3',
  四: '4',
  五: '5',
  六: '6',
  七: '7',
  八: '8',
  九: '9',
}
export function measurements(text: string, ms: Metric[], target: string) {
  if (!target || !text.trim()) return []
  const fields: Claim[] = []
  const phrases = vocabulary(ms)
    .flatMap(m =>
      [
        m.label,
        ...(dict[m.key] ?? []),
        ...(m.commute
          ? [
              m.routeLabel || '',
              m.place,
              m.place + '通勤',
              m.member + '通勤',
              '到' + m.place,
              m.member + '到' + m.place,
            ]
          : []),
      ]
        .filter(Boolean)
        .map(s => ({ s: mini(s), m })),
    )
    .sort((a, b) => b.s.length - a.s.length)
  const customUnits = unique(ms.map(m => mini(m.unit)).filter(Boolean))
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|')
  const num = new RegExp(
    '(-?\\d+(?:\\.\\d+)?)(' + generalUnits + (customUnits ? '|' + customUnits : '') + ')?',
    'gi',
  )
  const contents = text.slice(0, 200000)
  const partialCosts = new Set(
    contents
      .split(/[。！!？?；;\r\n]/)
      .filter(excludesFees)
      .flatMap(v => v.split(/[，,｜|、]/)),
  )
  for (const part of contents.split(/[，,。！!？?；;｜|\r\n、]/)) {
    if (!part.trim() || part.length > 1500) continue
    const t = mini(part).replace(/([一二两三四五六七八九])(?=[室房居])/g, (_, k) => chinese[k])
    if (
      /(?:预计|预期|规划|未来|开通后|如果|假如|传闻|或将|尚未|不含税|说不准|听说|并非|不是|不可能|不到|不超过|不少于|不低于|超过|高于|低于|小于|大于|起售|以上|以下|至少|最多|大约|左右|约\d|曾经|早前|原本|上一版|去年|之前|原价|历史|原来|[<>≤≥≈~～至]\d|\d(?:万|万元|元|平|m2|室|分钟|分贝|秒|小时|%|平方米)?\s*[-—–～~到至]\s*\d)/.test(
        t,
      )
    )
      continue
    const literal = literalReading(part)
    const facts = homeFacts(part)
    for (const { key, value } of facts) {
      if (fields.length >= 80 || fields.some(c => c.key === key && c.value === value)) continue
      const field = ms.find(m => m.key === key) ?? housingField(key)
      fields.push(makeClaim(target, field, value, { quote: part.trim().slice(0, 450) }))
    }
    for (const hit of t.matchAll(num)) {
      if (fields.length >= 80) break
      const idx = hit.index!
      let unit = normUnit(hit[2] || '')
      const full = metricalTail(t.slice(idx + hit[1].length))
      const before = t.slice(0, idx).replace(/[:：=为约是达]+$/g, '')
      let after = t.slice(idx + hit[0].length)
      if (full) {
        unit = full
        after = ''
      }
      if (
        literal &&
        literal.value === Number(hit[1]) &&
        hit[2] &&
        after &&
        mini(literal.raw) === hit[2] + after
      ) {
        if (categoricalLabel(literal.label)) continue
        unit = literal.unit
        after = ''
      }
      if (unit === '室' || unit === '年' || /^(?:个|间)?(?:独立的?)?卧/.test(t.slice(idx + hit[1].length)))
        continue
      if (!unit && /^[年月日栋幢号期单楼室:]/.test(after)) continue
      if (/^起(?:售|步|价)?$/.test(after) || /^(?:起售|以上|以内|以下|起步|起价)/.test(after)) continue
      const perSquare =
        unit === '元/㎡' ||
        (['万', '元'].includes(unit) && /^(?:\/|每)(?:平方|平|㎡|m2)/i.test(after)) ||
        /每(?:平|㎡|m2)(?:方米)?(?:单价)?$/.test(before)
      if (
        ['万', '元', '元/㎡'].includes(unit) &&
        (/单价|均价|每平|每平方米|楼面价/.test(before) || perSquare) &&
        !before.endsWith('物业费')
      ) {
        if (!perSquare && !/单价|均价/.test(before)) continue
        const label = before.includes('成交')
          ? '成交单价'
          : before.includes('挂牌')
            ? '挂牌单价'
            : before.includes('均价')
              ? '均价'
              : '单价'
        const value = Number(hit[1]) * (unit === '万' ? 10000 : 1)
        const field = fieldFor(label, '元/㎡', ms)
        if (value > 0 && value <= 1e10 && field.unit === '元/㎡')
          fields.push(makeClaim(target, field, value, { quote: part.trim().slice(0, 350) }))
        continue
      }
      if (
        unit === '㎡' &&
        /套内|实用|使用面积|赠送|占地|公摊|绿化|公共|土地|阳台|客厅|卧室|主卧|次卧|厨房|卫生间|庭院|车位|花园面积|计容|地下室|露台|储藏/.test(
          before,
        )
      ) {
        const scope = before.match(
          /套内|实用|使用面积|赠送|占地|公摊|绿化|公共|土地|阳台|客厅|卧室|主卧|次卧|厨房|卫生间|庭院|车位|花园面积|计容|地下室|露台|储藏/,
        )?.[0]
        if (scope) {
          const label = scope.endsWith('面积') ? scope : scope + '面积'
          fields.push(
            makeClaim(target, fieldFor(label, '㎡', ms), Number(hit[1]), {
              quote: part.trim().slice(0, 350),
            }),
          )
        }
        continue
      }
      const fits = phrases.filter(p => before.endsWith(p.s))
      let m: Pick<Metric, 'key' | 'label' | 'unit'> | undefined = fits[0]?.m
      if (m && fits.some(f => f.s === fits[0].s && f.m.key !== m?.key)) continue
      if (m && (countKeys.includes(m.key) || timeKeys.includes(m.key))) continue
      if (m?.key === 'cost' && (partialCosts.has(part) || /不含|未含|另算|另付|另计|待加|需另/.test(t)))
        continue
      if (
        !m &&
        unit === '㎡' &&
        !/套内|实用|赠送|绿地|占地|公摊|阳台|客厅|卧室|花园|单价|均价/.test(before)
      )
        m = housingField('unspecifiedArea')
      let val = Number(hit[1])
      if (m && m.unit === '万' && unit === '元') {
        val /= 10000
        unit = '万'
      }
      if (m && m.key === 'fee' && unit === '元' && /^\/m2/.test(after)) unit = '元/㎡'
      if (m && m.unit === '分钟' && unit === '小时') {
        val *= 60
        unit = '分钟'
      }
      if (m && m.unit === 'm' && unit === 'km') {
        val *= 1000
        unit = 'm'
      }
      if (m && unit && mini(m.unit) !== mini(unit)) m = undefined
      if (!m && unit && hit[1].length < 10) {
        const raw = before.match(/[\p{Script=Han}A-Za-z]{2,16}$/u)?.[0] || ''
        const label = raw.replace(/^.*(?:实测|记录|当日|工作日|本次|目前|小区|房源|测得|约为)/, '')
        if (
          label.length < 2 ||
          label.length > 12 ||
          skipPattern.test(label) ||
          /[个第]$|摘录|截图片段|来源|日期|电话|单元|楼栋|房号|发布时间|房东挂牌|周末拍的/.test(label)
        )
          continue
        m = fieldFor(label, unit, ms)
        if (m.unit !== unit) continue
      }
      if (m && incompatibleRole(part, m.label, m.unit, val)) continue
      if (!m || !Number.isFinite(val) || Math.abs(val) > 1e10) continue
      if (
        ['bed', 'area', 'cost', 'quote', 'sold', 'noise', 'light', 'park', 'fee'].includes(m.key) &&
        val < 0
      )
        continue
      if (m.key === 'bed' && (val > 18 || !Number.isInteger(val))) continue
      if (!unit && after.length && /^[a-z%]/i.test(after)) continue
      if (m.unit === '万' && !unit && val > 10000) continue
      if (!fields.some(c => c.key === m!.key && c.value === val))
        fields.push(makeClaim(target, m, val, { quote: part.trim().slice(0, 350) }))
    }
  }
  return fields
}
export function aliasIndex(es: Entity[]) {
  return es
    .flatMap(e => [e.name, ...e.aliases].map(a => ({ id: e.id, term: mini(a) })))
    .filter(a => a.term.length >= 2)
    .sort((a, b) => b.term.length - a.term.length)
}
export function mentions(text: string, aliases: ReturnType<typeof aliasIndex>) {
  const t = mini(text.slice(0, 200000))
  const hits = aliases.filter(a => t.includes(a.term))
  return unique(
    hits
      .filter(
        a =>
          !hits.some(
            b =>
              b.term.length > a.term.length &&
              b.term.includes(a.term) &&
              !t.replaceAll(b.term, '').includes(a.term),
          ),
      )
      .map(a => a.id),
  )
}
// All suffix-based recognizers share this rejection rule. A place stated
// explicitly in a named field does not rely on a suffix guess.
export const ordinaryPhrase = (name: string) =>
  distanceSuffix(name) || /这里|那里|家里|群里|看到|信息|楼下|公里|卧室|走到|距离|乘车|换乘/.test(name)
export function suggestNames(text: string) {
  const list: { name: string; kind: Kind }[] = []
  const re =
    /(?:^|[，,:：\s、。|｜「【])(?:武汉市?|我在|今天去|看了|小区名称|小区|房源|楼盘)?([\u4e00-\u9fa5A-Za-z0-9·]{2,11}?(小区|花园|公馆|公寓|家园|名苑|新城|雅苑|华府|里|湾|庭|苑|板块|地铁站|广场|公园|高架|大学|小学|医院|站))(?:[A-Za-z\d第一期二三四五六七八九栋幢]|(?=[，：,。·\s|｜【】」]|$))/g
  for (const x of text.slice(0, 5000).matchAll(re)) {
    if (ordinaryPhrase(x[1])) continue
    const k = x[2]
    const kind: Kind =
      k === '板块'
        ? '板块'
        : k.endsWith('站')
          ? '交通'
          : k === '高架'
            ? '道路'
            : /广场|公园|大学|小学|医院/.test(k)
              ? '配套'
              : '小区'
    if (!list.some(a => a.name === x[1])) list.push({ name: x[1], kind })
  }
  return list.slice(0, 6)
}
export function identify(d: Evidence, es: Entity[], profile: State['profile'], alias = aliasIndex(es)) {
  if (hasLocationConflict(d.text, profile.city)) return { targets: d.targets, claims: [] as Claim[] }
  const targets = unique([...d.targets, ...mentions(d.text, alias)])
  const candidates = targets.filter(k => {
    const e = es.find(a => a.id === k)
    return e && isLevel(e.kind)
  })
  const target = candidates.length === 1 ? candidates[0] : ''
  const claims = measurements(d.text, profile.metrics, target)
  return { targets, claims }
}
export function parseCSV(raw: string) {
  const delim = raw.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : ','
  const rows: string[][] = []
  let row: string[] = [],
    word = '',
    quoted = false
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]
    if (c === '"') {
      if (quoted && raw[i + 1] === '"') {
        word += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && c === delim) {
      row.push(word)
      word = ''
    } else if (!quoted && c === '\n') {
      row.push(word.replace(/\r$/, ''))
      rows.push(row)
      row = []
      word = ''
    } else word += c
  }
  if (quoted) throw Error('CSV 引号未闭合')
  if (word || row.length) {
    row.push(word)
    rows.push(row)
  }
  return rows.filter(r => r.some(s => s.trim()))
}
export type DataRow = Record<string, unknown>
export function tabulate(rows: string[][]) {
  const [names, ...body] = rows
  if (!names || !body.length) return []
  const keys = names.map(k =>
    String(k || '')
      .replace(/^\uFEFF/, '')
      .trim(),
  )
  if (keys.length !== unique(keys).length) throw Error('表头有重复列，请保留唯一名称')
  return body.map(r => Object.fromEntries(keys.flatMap((k, i) => (k ? [[k, r[i] ?? '']] : []))))
}
export function parseRows(raw: string, mode: 'json' | 'csv' | 'lines') {
  const str = raw.replace(/^\uFEFF/, '').trim()
  if (mode === 'csv') return tabulate(parseCSV(str))
  if (mode === 'lines')
    return str
      .split(/\r?\n/)
      .map(x => x.trim())
      .filter(Boolean)
      .map(text => ({ text }))
  const parsed = JSON.parse(str)
  const data = Array.isArray(parsed) ? parsed : parsed.items
  if (!Array.isArray(data) || !data.every(i => i && typeof i === 'object' && !Array.isArray(i)))
    throw Error('JSON 需要是资料对象数组或包含 items 数组')
  return data as DataRow[]
}
const skipCols = new Set([
  '城市',
  'city',
  '对象',
  '名称',
  '对象名称',
  'target',
  '层级',
  '类型',
  'kind',
  '板块',
  '小区',
  '楼栋',
  '房源',
  '日期',
  'date',
  '标题',
  'title',
  '来源',
  'source',
  '标签',
  'tags',
  '链接',
  'url',
  '内容',
  'text',
  '正文',
  'note',
  '来源链',
  'origin',
  'parent',
  'ref',
  'seq',
  'batch',
  '性质',
  'nature',
  '状态',
  '真实性',
  '核实',
  '经度',
  '纬度',
  '有效至',
  'claims',
  'key',
  'id',
  'channel',
  'year',
])
const rawCell = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '')
const take = (r: DataRow, ...keys: string[]) => keys.map(k => rawCell(r[k])).find(Boolean) || ''
export function importRows(
  rows: DataRow[],
  s: State,
  defaultDate = '',
  defaultTag = '',
  defaultTarget = '',
  structured = false,
) {
  if (!rows.length) throw Error('没有可导入的数据行')
  if (rows.length > 5000) throw Error('单批最多 5,000 条，请分批导入')
  const composite = structured ? compositeColumns(rows) : new Set<string>()
  const ents = [...s.entities],
    created: Entity[] = [],
    docs: Evidence[] = []
  const alias = aliasIndex(ents)
  const cityBase = (name: string) => name.trim().replace(/市$/, '')
  const inferred = new Map<string, Entity>()
  for (const e of ents) inferred.set([e.parent, e.kind, mini(e.name)].join('\n'), e)
  let skipped = 0,
    ambiguous = 0,
    foreign = 0
  const create = (name: string, kind: Level, parent = '') => {
    const key = [parent, kind, mini(name)].join('\n')
    const hit = inferred.get(key)
    if (hit) return hit.id
    const obj = newEntity(name.slice(0, 200), kind, parent)
    inferred.set(key, obj)
    ents.push(obj)
    created.push(obj)
    return obj.id
  }
  for (const r of rows) {
    if (take(r, '城市', 'city') && cityBase(take(r, '城市', 'city')) !== cityBase(s.profile.city)) {
      foreign++
      continue
    }
    const subject = take(r, '对象', '名称', '对象名称', 'target')
    let target = ''
    for (const kind of levels) {
      const name = take(r, kind)
      if (name) target = create(name, kind, target)
    }
    if (subject && !target) {
      const kind = take(r, '层级', '类型', 'kind') as Level
      const known = ents.filter(
        e => (!kind || kind === e.kind) && [e.name, ...e.aliases].map(mini).includes(mini(subject)),
      )
      if (known.length > 1) {
        ambiguous++
      } else target = known[0]?.id || create(subject, levels.includes(kind) ? kind : '小区')
    }
    if (!target && !subject) target = defaultTarget
    const fields = Object.entries(r).filter(([k, v]) => !skipCols.has(k) && !!rawCell(v))
    const text =
      take(r, '内容', 'text', '正文', 'note') ||
      fields.map(([k, v]) => k + '：' + rawCell(v)).join('，') ||
      take(r, '标题', 'title', 'url', '链接')
    if (!text && !target) {
      skipped++
      continue
    }
    const source = take(r, '来源', 'source') || '批量导入'
    const rawDate = take(r, '日期', 'date')
    const dateParts = rawDate.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/)
    const stamp = dateParts
      ? [dateParts[1], dateParts[2].padStart(2, '0'), dateParts[3].padStart(2, '0')].join('-')
      : /^\d{5}(?:\.\d+)?$/.test(rawDate)
        ? new Date((Math.floor(+rawDate) - 25569) * 86400000).toISOString().slice(0, 10)
        : ''
    const nat = take(r, '性质', 'nature') as Evidence['nature']
    const d = newDoc({
      title: (
        take(r, '标题', 'title') ||
        [subject || ents.find(e => e.id === target)?.name, text.slice(0, 42)].filter(Boolean).join(' · ') ||
        '导入资料'
      ).slice(0, 220),
      source: source.slice(0, 200),
      origin: take(r, '来源链', 'origin', 'parent', 'ref').slice(0, 230),
      url: take(r, '链接', 'url'),
      nature: types.includes(nat) ? nat : '事实',
      channel: sources.includes(source as any) ? (source as Evidence['channel']) : '导入资料',
      date: /^\d{4}-\d\d-\d\d$/.test(stamp) ? stamp : defaultDate,
      text: text || subject || '对象资料',
      tags: unique(
        [
          defaultTag,
          ...(Array.isArray(r.tags) ? r.tags.map(rawCell) : take(r, '标签', 'tags').split(/[|,，、]/)),
        ]
          .map(t => t.trim())
          .filter(Boolean),
      ),
      targets: target ? [target] : [],
      memo: [
        take(r, 'ref') ? '原始编号 ' + take(r, 'ref') : '',
        fields.length && take(r, '内容', 'text', '正文', 'note')
          ? '原表字段\n' + fields.map(([k, v]) => k + ' = ' + rawCell(v)).join('\n')
          : '',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 12000),
    })
    const auto = structured ? { targets: d.targets, claims: [] } : identify(d, ents, s.profile, alias)
    if (!target) d.targets = auto.targets
    if (hasLocationConflict(text, s.profile.city)) d.tags = unique([...d.tags, '需核对城市'])
    d.claims = auto.claims
    if (target) {
      const add = (label: string, value: string, quote = '') => {
        const parsed = label.match(/^(.*?)[（(]([^()（）]+)[)）]$/)
        const n = value.match(/^(-?\d+(?:\.\d+)?)\s*([^\d\s]+)?$/)
        if (!n) return
        const u = normUnit(n[2] || parsed?.[2] || '')
        const field = fieldFor(parsed?.[1] || label, u, s.profile.metrics)
        if (
          structured &&
          !quote &&
          (composite.has(label) ||
            categoricalLabel(parsed?.[1] || label) ||
            !possibleUnit(u) ||
            (parsed && n[2] && fieldUnit(field.key, parsed[2]) !== fieldUnit(field.key, n[2])))
        )
          return
        if (
          !field.label ||
          field.label.length > 100 ||
          !Number.isFinite(+n[1]) ||
          Math.abs(+n[1]) > 1e10 ||
          (u && fieldUnit(field.key, u) !== field.unit)
        )
          return
        const cell = label + '：' + value
        const source = !quote && d.text.includes(cell) && cell.length <= 450
        if (!d.claims.some(c => c.key === field.key && c.value === +n[1]))
          d.claims.push(
            makeClaim(target, field, +n[1], {
              quote: quote.slice(0, 450) || (source ? cell : label + ' = ' + value).slice(0, 450),
              extraction: structured && source && u && +n[1] >= 0 ? '原句' : undefined,
            }),
          )
      }
      for (const [k, v] of fields) add(k, rawCell(v))
      if (Array.isArray(r.claims))
        for (const c of r.claims.slice(0, 100)) {
          if (
            !c ||
            typeof c !== 'object' ||
            !c.quote ||
            !text.includes(rawCell(c.quote)) ||
            !rawCell(c.quote)
          )
            continue
          add(rawCell(c.label), rawCell(c.value) + rawCell(c.unit), rawCell(c.quote))
        }
    }
    docs.push(d)
  }
  return { docs, created, skipped, ambiguous, foreign }
}
export type Discovery = {
  key: string
  label: string
  unit: string
  docs: Evidence[]
  sources: number
  objects: number
  range: string
  why: string
  suggestion: Metric
  quant: boolean
}
export function discover(s: State, asOf = day()) {
  const { group } = groupSources(s.docs)
  const groups = new Map<
    string,
    { name: string; unit: string; docs: Evidence[]; values: number[]; targets: Set<string> }
  >()
  const enabled = new Set(
    s.profile.metrics.filter(m => m.enabled && (m.weight > 0 || m.limit !== null)).map(m => m.key),
  )
  const byObj = new Map(s.entities.map(e => [e.id, e]))
  const seen = new Set<string>()
  const add = (name: string, unit: string, key: string, d: Evidence, target = '', v?: number) => {
    if (s.profile.ignored.includes(key) || enabled.has(key)) return
    if (!groups.has(key)) groups.set(key, { name, unit, docs: [], values: [], targets: new Set() })
    const g = groups.get(key)!
    if (!seen.has(key + d.id)) {
      g.docs.push(d)
      seen.add(key + d.id)
    }
    if (v !== undefined) g.values.push(v)
    if (target) g.targets.add(target)
  }
  // Extract repeated phrases, including domains not covered by the built-in metrics.
  const patterns = new Map<string, Map<string, Evidence>>()
  const names = new Set(s.entities.map(e => e.name))
  for (const d of s.docs) {
    for (const c of d.claims)
      if (!reasonInactive(d, asOf, c) && !c.condition) add(c.label, c.unit, c.key, d, c.target, c.value)
    if (reasonInactive(d, asOf)) continue
    const line = group.get(d.id)!
    for (const token of d.text.slice(0, 800).match(/[\u4e00-\u9fa5]{2,24}/g) || []) {
      const x = token
        .replace(
          /^(小区|有人说|昨天|今天|关于|这个|我们|感觉|听说|据说|这里|还有|有个|附近|社区|晚上|发现|这边的|目前|最近|经常|那个)+/,
          '',
        )
        .replace(
          /(严重|情况|问题|特别|经常|很多|较多|不足|较差|很好|很差|比较|一般|挺好|有点|实测|正常|太多|麻烦|明显|不便|困难|影响|较大|噪音很大|更新|有变化|很久)$/,
          '',
        )
      if (
        x.length < 2 ||
        x.length > 9 ||
        names.has(x) ||
        /^(还有|挂牌|在售速报|目前|房东|摘录点|资料|聊天记录|房号未公开|截图片段|一套|转发|三室|均价|一楼|未公开|建筑面积|面积|两室|购置总成本|总成本|小区|实测|房源|来源|价格|工作日|分钟|有人|明天|不清楚|有点)$/.test(
          x,
        )
      )
        continue
      if (
        /^(?:[一二三四五六七八九十]次|栋门厅|晚班|普通工作日|取中位数|.+(?:出发|工作室|实验室|位数|单程|房间|入口|分钟|时长|口径|现状|路线|测得|关窗|开放入口)|从.+|另计.+|含步行.+|按.+|到.+|若.+|预计.+|仅假设.+|经.+|只用于.+|晚班实测|房款|约为|服务费|工作日|中间值)$/.test(
          x,
        )
      )
        continue
      if (
        /公共区域|回收箱|摘录|房讯|收藏|附件|公告栏|截屏|编号|没有截|截图|看着|页面|来源|原文|快看|没截|便签|小区名|标注|房东|第.{1,3}期/.test(
          x,
        )
      )
        continue
      if (!patterns.has(x)) {
        if (patterns.size > 30000) break
        patterns.set(x, new Map())
      }
      patterns.get(x)!.set(line, d)
    }
  }
  for (const [term, ds] of patterns) {
    if (
      ds.size < 2 ||
      s.profile.metrics.some(m => m.label.includes(term) || term.includes(m.label)) ||
      [...groups.values()].some(g => g.name === term)
    )
      continue
    const key = derivedKey(term, '分')
    for (const d of ds.values())
      for (const target of referenced(d)
        .filter(k => byObj.has(k))
        .concat(''))
        add(term, '分', key, d, target)
  }
  const list: Discovery[] = []
  for (const [key, g] of groups) {
    const sources = unique(g.docs.map(d => group.get(d.id))).length
    const quant = !!g.values.length,
      objects = g.targets.size
    if (!quant && (sources < 2 || objects < 1 || g.docs.every(d => d.claims.length > 0))) continue
    const min = quant ? g.values.reduce((a, b) => Math.min(a, b), Infinity) : 1,
      max = quant ? g.values.reduce((a, b) => Math.max(a, b), -Infinity) : 5
    const more =
      /日照|采光|开放时长|服务时长|通风|绿化|照明|安静|可用面积|净高|满意|舒适|便捷|便利|覆盖率/.test(
        g.name,
      )
    const less =
      !more &&
      /费|等待|等候|等梯|候梯|距离|用时|拥堵|排队|成本|价格|延时|时长|步行|时间|耗时|噪|分钟|秒|房龄|积水|污染|风险|负担/.test(
        g.name + g.unit,
      )
    const high = max === min ? max + Math.max(Math.abs(max) * 0.2, 1) : max
    const existing = s.profile.metrics.find(m => m.key === key)
    const refs = unique(
      Array.from(g.targets).flatMap(k => {
        const kind = byObj.get(k)?.kind
        return kind && isLevel(kind) ? [kind] : []
      }),
    )
    const suggest =
      existing ||
      makeMetric(key, g.name, g.unit, less ? min : high, less ? high : min, 10, {
        personal: !quant,
        levels: refs.length ? refs : [...levels],
        desc: quant
          ? '初始锚点取自样本范围，请确认方向和实际可接受值。'
          : '需先约定 1–5 分的观察标准和适用对象。原文提及次数不计分。',
      })
    list.push({
      key,
      label: g.name,
      unit: g.unit,
      docs: g.docs,
      sources,
      objects,
      range: quant ? min + (min !== max ? '–' + max : '') + g.unit : '待定义量表',
      quant,
      why:
        ['quote', 'sold'].includes(key) && enabled.has('cost')
          ? '与购置总成本可能重复计权。适合作为历史价格线索，除非另有独立用途。'
          : quant
            ? max !== min && objects > 1
              ? '不同对象存在数值差异，值得检查是否能改变选择。'
              : '已有独立观测，可进一步收集同口径对照。'
            : '多个来源反复提及。先判断是否与家庭生活相关，再约定怎样测量。',
      suggestion: { ...suggest, weight: suggest.weight || 10, enabled: true },
    })
  }
  return list
    .sort(
      (a, b) =>
        Number(b.quant) - Number(a.quant) ||
        Number(['quote', 'sold'].includes(a.key)) - Number(['quote', 'sold'].includes(b.key)) ||
        b.objects - a.objects ||
        b.sources - a.sources,
    )
    .slice(0, 60)
}
