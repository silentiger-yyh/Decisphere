import { categoricalLabel, possibleUnit } from '../../../core/measurement.ts'
import { makeMetric } from '../../../core/model.ts'
import type { Evidence, State } from '../../../core/model.ts'
import { derivedKey, fieldFor } from '../../../core/fields.ts'
import type { Partition, Unit } from './partition.ts'
import { repeatedFrames } from './structure.ts'
import type { Axis, Point } from './observations.ts'
import { cmp, policy } from './calibration.ts'

// Repeated literal label + value + unit expressions in unassigned records.
// This is an analysis of *documents*. No pseudo entity, inferred ownership,
// currency conversion, guessed unit, implicit direction or claim is saved.
const tagged =
  /(?:^|[，。!！?？、；;|\n,\t])\s*([\p{Script=Han}A-Za-z][\p{Script=Han}A-Za-z _-]{1,19}?)\s*(?:[：:=]|为|是|实测为|测得|[ \t]+)\s*(-?(?:0|[1-9]\d{0,8})(?:\.\d{1,7})?)\s*([a-zA-Z\u3400-\u9fff㎡²³%℃°μµ/\u00b7]{1,10})(?=\s*(?:$|[，。!！?？、；;|\n,\t]))/gu
// Unlabelled scalar slots have an even narrower scope. Two different
// literal units in a record may be compared at document level only. No
// interpretation of what was measured is imported from a domain dictionary.
const slot =
  /(?:^|[\n\t|｜;；，,])([ \t]*)((-?(?:0|[1-9]\d{0,8})(?:\.\d{1,7})?)[ \t]*([a-zA-Z\u3400-\u9fff㎡²³%℃°μµ/·]{1,8}))(?=[ \t]*(?:$|[\n\t|｜;；，,]))/gu
const unnamed = '未注明含义·'
const forbidden =
  /日期|时间戳|编号|序号|电话|号码|设备号|身份证|账号|密钥|密码|手机|邮编|网址|未|没有|是否|预计|假设|计划|听说|推测|据说|大概|约为|可能|至少|小于|大于|上限|下限|目标|最低|最高|原来|过去|历史|曾经|如果|将来|(?:^|[ _-])(?:id|code|key|number|token|phone|password)(?:$|[ _-])/i
function read(d: Evidence, s: State, origin: string) {
  const hits = new Map<string, Point | null>()
  if (
    d.nature !== '事实' ||
    d.claims.some(c => c.personal || c.condition || c.outdated || (c.nature && c.nature !== '事实'))
  )
    return hits
  // A higher-level mention does not establish the owner of a value in a
  // cell. Unbound literal slots are never promoted to that mentioned entity.
  if (!d.targets.length && !d.claims.length && !d.edges.length)
    for (const t of d.text.matchAll(tagged)) {
      const label = t[1].trim(),
        unit = t[3],
        value = Number(t[2])
      if (
        forbidden.test(label) ||
        categoricalLabel(label) ||
        !possibleUnit(unit) ||
        /^(?:年|月|日|号|届|期|栋|幢|楼|版|人名)$/.test(unit) ||
        Math.abs(value) > 1e10
      )
        continue
      const mapped = fieldFor(label, unit, s.profile.metrics)
      if (
        s.profile.ignored.includes(mapped.key) ||
        s.profile.metrics.some(m => m.key === mapped.key && !m.enabled)
      )
        continue
      const key = JSON.stringify([label, unit])
      const quote = t[0].replace(/^[，。!！?？、；;|\n,\t]\s*/, '').trim()
      const start = t.index! + t[0].indexOf(quote)
      const before =
        d.text
          .slice(Math.max(0, start - 60), start)
          .split(/[。\n！？]/)
          .at(-1) ?? ''
      if (forbidden.test(before) || hits.has(key)) {
        hits.set(key, null)
        continue
      }
      hits.set(key, { ref: { doc: d, origin, claim: { label, unit } }, date: d.date, quote, start, value })
    }
  const unknown = new Map<string, Point | null>()
  if (!s.profile.ignored.length && !s.profile.metrics.some(m => !m.enabled))
    for (const t of d.text.matchAll(slot)) {
      const quote = t[2],
        unit = t[4],
        label = unnamed + unit
      const key = JSON.stringify([label, unit])
      const start = t.index! + t[0].length - quote.length
      const before =
        d.text
          .slice(Math.max(0, start - 60), start)
          .split(/[\n。！？]/)
          .at(-1) ?? ''
      if (
        !possibleUnit(unit) ||
        /[A-Za-z][\p{Script=Han}]{2,}/u.test(unit) ||
        /^(?:年|月|日|号|届|期|栋|幢|楼|版|人名)$/.test(unit) ||
        forbidden.test(unit) ||
        forbidden.test(before) ||
        d.text.indexOf(quote) !== start ||
        d.text.indexOf(quote, start + 1) >= 0 ||
        unknown.has(key)
      ) {
        unknown.set(key, null)
        continue
      }
      unknown.set(key, {
        ref: { doc: d, origin, claim: { label, unit } },
        date: d.date,
        quote,
        start,
        value: Number(t[3]),
      })
    }
  // Never use another fragment of the same unit as an independent axis.
  const taggedUnits = new Set([...hits.values()].flatMap(v => (v ? [v.ref.claim.unit] : [])))
  if ([...unknown.values()].filter(t => t && !taggedUnits.has(t.ref.claim.unit)).length >= 2)
    for (const [key, point] of unknown)
      if (!point || !taggedUnits.has(point.ref.claim.unit)) hits.set(key, point)
  return hits
}
export function documentAxes(s: State, part: Partition) {
  const axes = new Map<string, Axis>()
  const only = part.units.filter(u => !u.subject)
  const enter = (u: Unit) => {
    // Multiple copies with disagreeing readings invalidate the quantity.
    const unique = new Map<string, Point | null>()
    for (const doc of u.docs)
      for (const [key, hit] of read(doc, s, u.id)) {
        if (!hit || (unique.has(key) && unique.get(key)?.value !== hit.value)) unique.set(key, null)
        else if (!unique.has(key)) unique.set(key, hit)
      }
    for (const [key, point] of unique) {
      if (!point) continue
      if (!axes.has(key)) {
        if (u.test) continue
        const { label, unit } = point.ref.claim
        axes.set(key, {
          key: 'raw:' + key,
          metric: makeMetric(derivedKey(label, unit), label, unit, 1, 0, 0),
          document: true,
          unlabeled: label.startsWith(unnamed),
          count: 0,
          via: 0,
          points: new Map(),
        })
      }
      const a = axes.get(key)!
      a.points.set(u.id, point)
      if (!u.test) a.count++
    }
  }
  for (const u of only) if (!u.test) enter(u)
  const sorted = [...axes.values()]
    .filter(v => v.count >= policy.perBand * 2)
    .sort((a, b) => b.count - a.count || cmp(a.key, b.key))
  const held = repeatedFrames(
    sorted.filter(t => !t.unlabeled).map(t => t.metric),
    new Set(s.profile.metrics.map(m => m.key)),
  )
  const active = sorted.filter(a => !held.has(a.metric.key))
  const eligible = active.slice(0, policy.measures)
  for (const [key, val] of axes) if (!eligible.includes(val)) axes.delete(key)
  if (axes.size) for (const u of only) if (u.test) enter(u)
  return {
    axes: eligible,
    unlabeled: eligible.filter(t => t.unlabeled).length,
    rows: eligible.reduce((n, t) => n + t.points.size, 0),
    frames: [...held.values()],
    dropped: active.length - eligible.length,
  }
}
