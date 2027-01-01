import { normUnit } from './fields.ts'

// An identifier, classification or model name is not a ratio-scale
// observation just because the cell starts with a number. Keep the text.
export function categoricalLabel(label: string) {
  return /(?:分类|类别|代号|编号|编码|号码|型号|批次|版本|序号|档次|种类|类型|等级|级别|标识|款式|规格|邮编|名称|品名|色号|电话|代码|(?:^|[ _-])(?:id|code|model|type|class|category|version|serial|sku|variant|name|key))$/i.test(
    label.trim(),
  )
}
export const generalUnits =
  '元/平米|元/平|元/㎡|元/车位|元/月|元/年|元/次|平米|平方米|㎡|m2|分钟|分贝|dB|小时|公里|万元|万|秒|米|kg|km|年|月|天|次|个|户次|户|层|室|房|居|%|分|套|平|台|座|m|元|间|辆|处|盏|分米|毫米|厘米|毫升|千瓦时|千瓦|℃|度|站'
export function possibleUnit(u: string) {
  return (
    u.length <= 18 &&
    !/^[+\-–—~～至到或与和]|[，。、,;；：:。|!?？=<>()（）]|^第|(?:以上|以下|左右|起步|至今)$/.test(u)
  )
}

// A suffix-based place guess must not take a quantity ending in the
// distance unit 里 as a second address. Explicit names are handled separately.
export function distanceSuffix(raw: string) {
  return /\d\s*(?:公|英|海|市|华)?里$/u.test(raw)
}

// In sentences, accept an entire metric expression only at the end of
// the clause. SI prefixes remain part of the unit. No implicit conversion
// (especially for currencies and ambiguous, case-sensitive ASCII units).
const metrical =
  /^(?:[分厘毫微纳皮千兆吉]|公)?(?:米|秒|克|升|瓦(?:时)?|安(?:培)?|伏(?:特)?|帕(?:斯卡)?|焦耳|欧姆|赫兹)(?:[²³]|\/(?:米|秒|升|小时))?$|^(?:英|海|市|华)里$/
export function metricalTail(afterNumber: string) {
  const raw = afterNumber.trim()
  if (raw.length > 14 || !metrical.test(raw)) return ''
  return normUnit(raw)
}

// In a "part / whole" observation the right-hand number is not a
// measurement of the part. Apply the test to the original cell, even if a
// model quoted only the suffix. Ambiguous roles are withheld for review.
export function incompatibleRole(raw: string, label: string, unit: string, value: number) {
  const input = raw.normalize('NFKC').replace(/[ \t]/g, '')
  const total =
    /^(?:总(?:楼层|层数|层高|数|量|计|额|容量|分值|分)|满分|容量上限|楼栋总层数|总楼层数)$/.test(label)
  const norm = normUnit(unit)
  for (const m of input.matchAll(
    /(?:\d+(?:\.\d+)?(m2|[\p{L}²³%]{0,5})|([高中低](?:楼)?层|[-—])|(?:[:=])\p{L}{1,8})\/(?:共|总计?)?(\d+(?:\.\d+)?)(m2|[\p{L}²³%㎡]{0,10})/gu,
  )) {
    // A slash also separates unrelated fields. The left side must be
    // compatible with a part measured on the same scale.
    if (m[1] && normUnit(m[1]) !== norm) continue
    if (m[2]?.endsWith('层') && norm !== '层') continue
    if (Number(m[3]) !== value || (m[4] && normUnit(m[4]) !== norm)) continue
    return !total
  }
  if (norm === '层' && !total) {
    for (const m of input.matchAll(/(?:总(?:计|共|楼层|层数)?|共(?:有)?)[为:=]?(\d+)层/g))
      if (Number(m[1]) === value) return true
  }
  return false
}

// In a single labelled scalar cell the end of the cell delimits the unit.
// Short, familiar units are not valid prefixes for a different dimension.
// Never apply this convention to sentences, layouts, or composite times.
export function literalReading(raw: string) {
  if (raw.length > 180) return
  const part = raw
    .trim()
    .match(
      /^([\p{L}][\p{L} _-]{1,29})\s*[：:=]\s*([+-]?\d+(?:\.\d+)?)\s*((?:[mM][23]|[\p{L}℃°%‰㎡²³μµ/·]){1,18})$/u,
    )
  if (!part) return
  const u = part[3]
  if (
    !possibleUnit(u) ||
    /^(?:[年月日号届期层室栋幢])$|(?:以内|上下|起价|起步|起售|起|左右|以上|以下|不等|出头|之前|以后|多|余|约|前后|之间|大约|即可|不含|待定)$/.test(
      u,
    )
  )
    return
  return { label: part[1].trim(), value: Number(part[2]), unit: normUnit(u), raw: u }
}

// Also check previously extracted cells and the whole statement around a
// model citation. Quoting only the prefix must not evade a unit mismatch.
export function truncatedUnit(raw: string, value: number, unit: string) {
  const cell = literalReading(raw)
  if (!cell || cell.value !== value || cell.unit === normUnit(unit) || !unit) return false
  const whole = cell.raw.normalize('NFKC').toLowerCase()
  for (const prefix of [
    unit,
    ...(unit === 'm' ? ['米'] : []),
    ...(unit === '㎡' ? ['平方米', '平米', '平'] : []),
    ...(unit === 'km' ? ['公里'] : []),
    ...(unit === 'dB' ? ['分贝'] : []),
  ]) {
    if (whole.startsWith(prefix.normalize('NFKC').toLowerCase())) return true
  }
  return false
}

// A column mixing "a units b subunits" with "a units" has no single
// scalar representation until it is explicitly converted. This check
// depends only on cell syntax, not its value or its correlation with Y.
export function compositeColumns(rows: Record<string, unknown>[]) {
  const out = new Set<string>()
  for (const r of rows)
    for (const [header, v] of Object.entries(r)) {
      if (typeof v !== 'string' || out.has(header)) continue
      if (
        /^\s*[+-]?\d+(?:\.\d+)?\s*[\p{L}°%㎡²³μµ/]{1,16}\s*\d+(?:\.\d+)?\s*[\p{L}°%㎡²³μµ/]{1,16}\s*$/u.test(
          v,
        )
      )
        out.add(header)
    }
  return out
}
