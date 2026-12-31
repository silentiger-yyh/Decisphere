import { groupSources, reasonInactive } from './engine.ts'
import { derivedKey, measurements } from './extract.ts'
import { day, fmt, makeClaim, referenced, unique } from './model.ts'
import type { Claim, Evidence, Kind, State, Entity } from './model.ts'

type Mention = { name: string; kind: Kind; refs: Evidence[]; origins: number; examples: string[] }
export type PatternHit = {
  doc: Evidence
  label: string
  unit: string
  quote: string
  values: number[]
  value: number
  targets: string[]
}
export type Pattern = {
  label: string
  unit: string
  hits: PatternHit[]
  origins: number
  min: number
  max: number
  key: string
}
export function median(values: number[]) {
  const xs = [...values].sort((a, b) => a - b)
  return (xs[Math.floor((xs.length - 1) / 2)] + xs[Math.floor(xs.length / 2)]) / 2
}
const joiners = /[、,，/\s]+/
function series(d: Evidence): PatternHit[] {
  const hits: PatternHit[] = []
  for (const sentence of d.text.slice(0, 10000).split(/[。\n;；]/)) {
    const match = sentence.match(
      /((?:\d+(?:\.\d+)?[、,，/]\s*){2,9}\d+(?:\.\d+)?)\s*(分钟|秒|分贝|小时|米|天)/,
    )
    if (!match) continue
    const before = sentence.slice(0, match.index)
    const context = before.match(/(?:到|去|至)([\p{L}\d·]{2,13})(?:，|,| |$)/u)?.[1]
    const named = before.match(/[\p{L}]{2,9}(?:耗时|时间|时长|噪声|等候|排队)/u)?.[0]
    const label =
      context && !/^(?:[一二三四五六七八九]期|\d|门厅)/.test(context)
        ? '到' + context
        : named || before.match(/([\p{L}]{2,8}?)(?:三次|实测|依次|分别|记录)+[，, ]*$/u)?.[1] || '重复观测'
    const values = match[1].split(joiners).map(Number)
    if (values.some(v => !Number.isFinite(v) || v > 1e7)) continue
    hits.push({
      doc: d,
      label,
      unit: match[2],
      quote: sentence.slice(0, 450),
      values,
      value: median(values),
      targets: d.targets,
    })
  }
  return hits
}
export function mine(s: State, asOf = day()) {
  const { group } = groupSources(s.docs)
  const counts = new Map<string, Map<string, Evidence>>()
  const kindBy = new Map<string, Kind>()
  const existing = new Set(s.entities.flatMap(e => [e.name, ...e.aliases]))
  const numbers = new Map<string, PatternHit[]>()
  const combos = new Map<string, { from: Entity; to: Entity; refs: Map<string, Evidence> }>()
  const entities = new Map(s.entities.map(e => [e.id, e]))
  function note(word: string, kind: Kind, d: Evidence) {
    const name = word.replace(
      /^(?:武汉市?|我住|我去|走到|从|楼盘|今天去|小区|关于|路过|听说|上次去|距|这个|最近的|考察|探访|正在|刚去|到|去|我在|实测|看看|看了|我家在)+/,
      '',
    )
    if (
      !name ||
      name.length < 3 ||
      name.length > 12 ||
      existing.has(name) ||
      /邻居|夜里|群里|这里|那里|家里|袋里|视频里|资料|楼下|公里|看房|几个|那边|同一|之前|路上|门口|临时|信息|回家|这个|附近|时候|普通|小时|工作人员|^一个|周末|已经|楼上|是不是|来看|小区的|门厅|第[一二三四]/.test(
        name,
      )
    )
      return
    if (!counts.has(name)) {
      counts.set(name, new Map())
      kindBy.set(name, kind)
    }
    counts.get(name)!.set(d.id, d)
  }
  for (const d of s.docs) {
    if (reasonInactive(d, asOf)) continue
    const t = d.text.slice(0, 3000)
    for (const match of t.matchAll(
      /(?:^|[「【“\s，、。：:；｜/（·,])([\u4e00-\u9fa5A-Za-z0-9]{1,10}?(花园|小区|公寓|家园|广场|庭|里|湾|苑|华府|公馆|新城|公园|名邸|郡|府|小镇|雅居|板块|高架|大道|大桥|东片|西片|北片|南片|地铁站|医院|小学|车站|站))(?=[^\u4e00-\u9fa5]|$|[一二三四五]期|靠|旁|北门|西门|南门|东门|公共区域|业主|楼下|门口|的|到|小区|房源|晚上|小区)/g,
    )) {
      const x = match[2]
      const kind: Kind = /站$/.test(x)
        ? '交通'
        : /板块|片$/.test(x)
          ? '板块'
          : /高架|大道|大桥/.test(x)
            ? '道路'
            : /公园|医院|小学/.test(x)
              ? '配套'
              : '小区'
      note(match[1], kind, d)
    }
    const list = referenced(d).sort().slice(0, 12)
    list.forEach((a, i) =>
      list.slice(i + 1).forEach(b => {
        const from = entities.get(a),
          to = entities.get(b)
        if (
          !from ||
          !to ||
          from.parent === to.id ||
          to.parent === from.id ||
          d.edges.some(e => [e.from, e.to].includes(a) && [e.from, e.to].includes(b))
        )
          return
        const key = a + '|' + b
        if (!combos.has(key)) combos.set(key, { from, to, refs: new Map() })
        combos.get(key)!.refs.set(group.get(d.id)!, d)
      }),
    )
    const hits = series(d)
    if (!d.claims.length && t.length < 1800) {
      for (const c of measurements(t, s.profile.metrics, '?')) {
        if (
          c.label.length > 12 ||
          c.label === '重复观测' ||
          /^[一二三四五六七八九]期|到[一二三四五六七八九]期|门厅|第.*期|摘录|截图片段/.test(c.label)
        )
          continue
        hits.push({
          doc: d,
          targets: d.targets,
          label: c.label,
          unit: c.unit,
          quote: c.quote,
          values: [c.value],
          value: c.value,
        })
      }
    }
    for (const hit of hits) {
      const key = hit.label + '|' + hit.unit
      if (!numbers.has(key)) numbers.set(key, [])
      numbers.get(key)!.push(hit)
    }
  }
  const mentions: Mention[] = []
  for (const [name, docs] of counts) {
    const refs = Array.from(docs.values())
    const origins = unique(refs.map(d => group.get(d.id))).length
    if (origins < 2 || s.profile.ignored.includes('name_' + name)) continue
    mentions.push({
      name,
      kind: kindBy.get(name)!,
      refs,
      origins,
      examples: unique(refs.map(d => d.text.slice(0, 70))).slice(0, 3),
    })
  }
  const patterns: Pattern[] = []
  for (const hits of numbers.values()) {
    const { label, unit } = hits[0]
    const origins = unique(hits.map(h => group.get(h.doc.id))).length
    const vals = hits.map(h => h.value)
    if (origins < 2 && !hits.some(h => h.values.length > 1)) continue
    const key = derivedKey(label, unit)
    if (s.profile.ignored.includes(key)) continue
    patterns.push({
      key,
      label,
      unit,
      hits,
      origins,
      min: vals.reduce((n, v) => Math.min(n, v), Infinity),
      max: vals.reduce((n, v) => Math.max(n, v), -Infinity),
    })
  }
  return {
    mentions: mentions.sort((a, b) => b.origins - a.origins).slice(0, 40),
    patterns: patterns
      .sort(
        (a, b) =>
          Number(b.hits[0].values.length > 1) - Number(a.hits[0].values.length > 1) ||
          b.origins - a.origins,
      )
      .slice(0, 40),
    pairs: Array.from(combos.values())
      .filter(c => c.refs.size > 1)
      .sort((a, b) => b.refs.size - a.refs.size)
      .slice(0, 40),
  }
}
export function materialize(hit: PatternHit, target: string, field: Pick<Claim, 'key' | 'label' | 'unit'>) {
  const detail = hit.values.length > 1 ? ' · 中位数 ' + fmt(hit.value, 3) + hit.unit : ''
  return makeClaim(target, field, hit.value, { quote: hit.quote + detail })
}
