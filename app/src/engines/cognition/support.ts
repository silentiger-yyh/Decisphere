import { normUnit } from '../../core/fields.ts'
import { claimDate } from '../../core/engine.ts'
import { hasLocationConflict, unique } from '../../core/model.ts'
import type { Claim, Evidence, State } from '../../core/model.ts'
import { hypothetical, indirect } from '../../core/meaning.ts'
import { inconsistentScope, overlap, uncertain, windowOf } from './discovery/conditions.ts'
import type { Anchor } from './indicators.ts'

export type Witness = { anchor: Anchor; source: string; chain: string; doc: Evidence; claim?: Claim }
type Proposition = { title: string; explanation: string }
export type Comparison = {
  label: string
  unit: string
  left: string
  right: string
  a: number
  b: number
  delta: number
}
export type Support = {
  status: '待核假设' | '有反证或前提' | '引文可对照'
  origins: number
  hold: string
  comparisons: Comparison[]
}

const chars = (s: string) => s.normalize('NFKC').replace(/\s/g, '')
const numbers = (s: string) =>
  Array.from(
    chars(s)
      .replace(/(?:m2|m3)(?!\d)/gi, '')
      .replace(/(?<![a-z0-9])s\d+(?![a-z0-9])/gi, '')
      .matchAll(/[-+]?\d+(?:\.\d+)?/g),
    m => +m[0],
  )
const counterclaim = /反例|变化/
const explicit =
  /已证实|已经核实|已确认|必然|足以证明|可以确认|一定|无需核实|确定无疑|肯定是|直接证明|证明确为|必定/
const identity = /同一(?:个)?(?:对象|房源|主体|楼栋|门牌|套房|批次|商品|学校)|就是同一套|确为同套/
const mismatch = /(?:同名|同一楼盘|同一小区|同一项目|同一主体)/
const differs = /不同(?:小区|项目|楼盘|名称|主体)|名称不同|并非同名/
const caveat = /不能|不能据此|未必|不是|并非|不等于|不足以|无法|不一定|是否|仍需|尚未|不代表|不应/
const terms = (s: string) => chars(s).match(/[\p{L}]{2,}/gu) ?? []
function sharesWords(statement: string, excerpt: string) {
  const t = chars(excerpt)
  return terms(statement).some(w => {
    for (let i = 1; i < w.length; i++) if (t.includes(w.slice(i - 1, i + 1))) return true
    return false
  })
}

// Compare exact, directly readable literals only. Even without a structured
// measurement id, two labelled excerpts can be juxtaposed. This describes
// their contents; it never writes claims, establishes identity or sets weights.
function comparisons(refs: Witness[]) {
  type Series = { label: string; unit: string; by: Map<string, Set<number>> }
  const rows = new Map<string, Series>()
  for (const { anchor, source, claim } of refs) {
    const add = (label: string, unit: string, n: number) => {
      if (!Number.isFinite(n) || Math.abs(n) > 1e10 || !unit || !label) return
      unit = normUnit(unit)
      const k = label + '|' + unit
      const row = rows.get(k) ?? { label, unit, by: new Map<string, Set<number>>() }
      rows.set(k, row)
      if (!row.by.has(source)) row.by.set(source, new Set())
      row.by.get(source)!.add(n)
    }
    if (claim) add(claim.label, claim.unit, claim.value)
    for (const part of anchor.quote.split(/[，,。！？；;|\n｜]/)) {
      const m = part
        .trim()
        .match(/^([\p{L}]{2,24})\s*[：:=]\s*([-+]?\d+(?:\.\d+)?)\s*([\p{L}㎡²³%‰°℃/]{1,12})$/u)
      if (
        !m ||
        hypothetical.test(part) ||
        indirect.test(part) ||
        /不含|不少|左右|估计|至少|至多|约|以上|以下|起售/.test(part)
      )
        continue
      add(m[1], m[3], Number(m[2]))
    }
  }
  const out: Comparison[] = []
  for (const { label, unit, by } of rows.values()) {
    const entries = [...by].filter(([, v]) => v.size === 1)
    for (const [i, [left, x]] of entries.entries())
      for (const [right, y] of entries.slice(i + 1)) {
        const a = [...x][0],
          b = [...y][0]
        out.push({ label, unit, left, right, a, b, delta: Number((a - b).toPrecision(12)) })
      }
  }
  return out
}

// A number being present *somewhere* in a bundle is insufficient. Where
// a statement names a source, test that binding. A new difference can only
// be cited with two explicit operands and compatible units.
function numericIssue(text: string, refs: Witness[], pairs: Comparison[]) {
  const allowed = new Set(numbers(refs.map(r => r.anchor.quote).join('\n')))
  const bySource = new Map(refs.map(r => [r.source, new Set<number>()]))
  for (const r of refs) for (const n of numbers(r.anchor.quote)) bySource.get(r.source)!.add(n)
  for (const sentence of chars(text).split(/[。；\n！？!?;]/)) {
    const originalIds = Array.from(sentence.matchAll(/(?<![a-z0-9])s\d+(?![a-z0-9])/gi), m =>
      m[0].toLowerCase(),
    )
    let error = ''
    const remainder = sentence.replace(
      /(?:相差|差值(?:为|是)|差额(?:为|是))(\d+(?:\.\d+)?)([a-zA-Z%‰²³°℃/\d]+|[\p{L}]{1,8})/gu,
      (word, value, unit) => {
        const match = pairs.filter(
          c =>
            originalIds.includes(c.left) &&
            originalIds.includes(c.right) &&
            sentence.includes(chars(c.label)),
        )
        if (!match.length) return word
        if (
          !match.some(
            c =>
              Math.abs(Math.abs(c.delta) - Number(value)) < 1e-8 && chars(unit).startsWith(chars(c.unit)),
          )
        )
          error = '所述差值或单位与引用的读数不符'
        return ''
      },
    )
    if (error) return error
    for (const clause of remainder.split(/[,，]/)) {
      const ids = Array.from(clause.matchAll(/(?<![a-z0-9])s\d+(?![a-z0-9])/gi), m => m[0].toLowerCase())
      const digits = numbers(clause.replace(/s\d+/gi, ''))
      if (digits.some(n => !allowed.has(n))) return '结论带入了引文没有的数字'
      if (ids.length !== 1) continue
      const source = ids[0]
      if (digits.some(n => !bySource.get(source)?.has(n))) return '数字不属于所述来源'
      for (const p of pairs) {
        if (p.left !== source && p.right !== source) continue
        const label = chars(p.label)
        const at = clause.indexOf(label)
        if (at < 0) continue
        const hit = clause
          .slice(at + label.length)
          .match(/^(?:读数|数值|实测)?(?:为|是|等于|:|=)?([-+]?\d+(?:\.\d+)?)(.*)$/)
        if (!hit) continue
        if (Number(hit[1]) !== (p.left === source ? p.a : p.b)) return '该来源的字段与数值不对应'
        const rest = hit[2].split(/(?:而|且|但|与|和|比|高于|低于|左右|以上|以下|时|的|并|$)/)[0]
        if (rest && normUnit(rest) !== normUnit(p.unit)) return '该来源的数值单位与原文不符'
      }
    }
  }
  return ''
}
function contradicts(text: string, pairs: Comparison[]) {
  for (const m of chars(text).matchAll(
    /(s\d+)(?:的)?([\p{L}]{0,24}?)(比|高于|低于|大于|小于|等于)(s\d+)(?:的)?([\p{L}]{0,24})/giu,
  )) {
    const key = m[2] + m[5].replace(/(?:高|低|大|小|多|少|长|短|贵|便宜)$/, '')
    const dir = m[3] === '比' ? m[5] : m[3]
    if (/未必|不能|并非|可能|不一定|不比/.test(m[0])) continue
    const matches = pairs.filter(
      c =>
        [c.left, c.right].includes(m[1]) &&
        [c.left, c.right].includes(m[4]) &&
        (!key || key.includes(c.label)),
    )
    if (matches.length !== 1 || m[1] === m[4]) continue
    const c = matches[0],
      diff = c.left === m[1] ? c.delta : -c.delta
    if (
      (/高|大|多|长|贵/.test(dir) && diff <= 0) ||
      (/低|小|少|短|便宜/.test(dir) && diff >= 0) ||
      (/等于|相同/.test(dir) && diff !== 0)
    )
      return true
  }
  return false
}

// An unnumbered equality needs an unambiguous pair. Never assume that
// an unnamed comparison picks two particular records out of a larger set.
// Derive short forms from observed labels and discard ambiguous ones.
function equalityConflict(assertion: string, pairs: Comparison[]) {
  const terms = new Map<string, Comparison | null>()
  for (const p of pairs) {
    const label = chars(p.label)
    for (let i = 0; i < label.length; i++) {
      const key = label.slice(i)
      if (key.length < 2 && key !== '价') continue
      terms.set(key, terms.has(key) ? null : p)
    }
  }
  for (const part of chars(assertion).split(/[，,。；;！!]/)) {
    if (
      /[？?]|是否|未必|并非|不是|不能|不一定|不代表|无从|能否|假设|如果|可能|几乎|大致|基本相同|近似|未确认/.test(
        part,
      )
    )
      continue
    for (const [key, p] of terms) {
      if (!p) continue
      const pos = part.indexOf(key)
      if (pos < 0) continue
      const before = part.slice(0, pos),
        after = part.slice(pos + key.length)
      if (key !== chars(p.label) && before && !before.endsWith('同')) continue
      if (/^(?:段|位|区间|范围|档|标准|等级|口径|尺度|带|条件)/.test(after)) continue
      const diff =
        before.endsWith('不同') || /^(?:读数|数值)?(?:不等(?!于)|不相等|不相同|不同|不一样)/.test(after)
      const same =
        !diff && (before.endsWith('同') || /^(?:读数|数值)?(?:完全)?(?:相等|相同|一样)/.test(after))
      if ((diff && p.delta === 0) || (same && p.delta !== 0)) return true
    }
  }
  return false
}

export function auditSupport(
  f: Proposition,
  refs: Witness[],
  s: State,
  asOf: string,
): { blocked: string; audit: Support } {
  const quotes = refs.map(r => r.anchor.quote),
    raw = quotes.join('\n')
  const assertion = f.title + '。' + f.explanation
  const sourceIds = new Set(refs.map(r => r.source))
  const origins = new Set(refs.map(r => r.chain)).size
  const ids = Array.from(assertion.matchAll(/(?<![a-zA-Z0-9])s\d+(?![a-zA-Z0-9])/gi), m =>
    m[0].toLowerCase(),
  )
  const pairs = comparisons(refs)
  const numeric = numericIssue(assertion, refs, pairs)
  const clauses = assertion.split(/[，。；！？!?;\n]/)
  const common = refs.every(r => r.claim) && unique(refs.map(r => r.claim!.target)).length === 1
  const scope = inconsistentScope(quotes)
  const windows = quotes.filter(q => windowOf(q))
  const time = windows.length >= 2 && overlap(windows).classification === '错开'
  const labels = unique(refs.flatMap(r => (r.claim ? [r.claim.key + '|' + r.claim.unit] : [])))
  const stances = refs.some(x => counterclaim.test(x.anchor.role))
  const partial = quotes.some(uncertain) || refs.some(r => r.doc.nature !== '事实')
  const joined = refs.filter(r => r.claim)
  const dates = unique(joined.map(r => claimDate(r.doc, r.claim!)))
  const lexical = sharesWords(f.explanation, raw)
  const openQuestion =
    /^(?:请|需|待|先)?(?:核对|核实|复核|确认|查验|查证)[^。！？；，,]{1,40}[。？?]?$/.test(
      f.explanation.trim(),
    )
  let blocked = ''
  if (ids.some(id => !sourceIds.has(id))) blocked = '结论引用了未举证的来源编号'
  else if (numeric) blocked = numeric
  else if (mismatch.test(f.title) && differs.test(f.explanation))
    blocked = '标题与解释对主体是否相同的陈述冲突'
  else if (clauses.some(t => explicit.test(t) && !caveat.test(t))) blocked = '引文不能自动证明确定性断言'
  else if (!common && clauses.some(t => identity.test(t) && !caveat.test(t)))
    blocked = '缺少可验证的共同对象，不能按同一主体推断'
  else if (sourceIds.size === 2 && equalityConflict(assertion, pairs))
    blocked = '结论对数值是否相等的描述与两份引文不符'
  else if (contradicts(assertion, pairs)) blocked = '结论中的比较方向与引文读数相反'
  else if (time && /同时发生|时段重合|时间相交/.test(f.title)) blocked = '所引时段并不重合'
  else if (
    /未来年份|尚未到来/.test(f.title) &&
    numbers(f.title).some(n => n >= 1000 && n <= Number(asOf.slice(0, 4)))
  )
    blocked = '年份与研判时点不符'
  else if (!lexical && !openQuestion) blocked = '解释未给出能在引文中核对的共同依据'
  const hold =
    blocked ||
    (!lexical && !sharesWords(f.title, raw) ? '提出了待核问题，尚未指出可核对的共同依据' : '') ||
    (quotes.some(q => hasLocationConflict(q, s.profile.city)) ? '资料的城市与当前范围不一致' : scope) ||
    (time
      ? '时段不重合'
      : labels.length > 1
        ? '观测口径或单位不同'
        : dates.length > 1
          ? '观测日期不同，不能直接解释为同一时点'
          : stances
            ? '有反例或变更，须核对适用范围'
            : partial
              ? '含不确定表达或非事实前提'
              : '')
  return {
    blocked,
    audit: {
      origins,
      hold,
      status: hold ? '有反证或前提' : pairs.length ? '引文可对照' : '待核假设',
      comparisons: pairs.slice(0, 12),
    },
  }
}

export function comparisonText(c: Comparison) {
  const op = c.a === c.b ? '＝' : c.a > c.b ? '＞' : '＜'
  return c.label + ' · ' + c.left + ' ' + c.a + c.unit + ' ' + op + ' ' + c.right + ' ' + c.b + c.unit
}
