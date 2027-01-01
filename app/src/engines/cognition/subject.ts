import type { Entity, Evidence } from '../../core/model.ts'

export const localListingToken = '本条房源'

// A reserved token can be qualified by its declared parent. It is local
// to a single reading and never supplies evidence that the parent exists.
export function localReference(label: string, parent: string, token: string) {
  if (!token) return false
  const value = label.trim(),
    prefix = parent.trim()
  if (value === token) return true
  if (!prefix || !value.startsWith(prefix)) return false
  const tail = value.slice(prefix.length)
  return /^[\s·|｜/]/.test(tail) && tail.replace(/^[\s·|｜/]+/, '') === token
}

// A proposal is scoped to one record. Attribute agreement is evidence for
// creating a provisional subject, never a cross-record identity key.
type Feature = { group: string; value: string; start: number; end: number }
type Proposal = {
  parent: boolean
  competing: boolean
  excluded: boolean
  signals: Feature[]
  required: string[]
  excerpt: [number, number]
}

export function subjectProblem(p: Proposal) {
  if (!p.parent) return '缺少可定位的上级对象'
  if (p.competing) return '原文有多个可能对象，需拆分或指定归属'
  if (p.excluded) return '原文是否定、汇总或假设，需确认单个对象'
  const [start, end] = p.excerpt
  for (const group of p.required) {
    const matches = p.signals.filter(x => x.group === group)
    if (!matches.some(x => x.start >= start && x.end <= end)) return '同一段引文内缺少完整的对象特征'
    if (new Set(matches.map(x => x.value)).size > 1) return '同一属性出现多个值，需确认是否同一个对象'
  }
  return ''
}

const compact = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s/g, '')
const price =
  /(?:挂牌(?:总价|价格|价)?|开价|要价|报价|叫价|购置总成本|售价|总价)(?:为|是|达|:|=)?(\d+(?:\.\d+)?)(万元?|元)(?!元|[/每]|一平|起|左右|以上|以下|至|到|[~—–-])/g
const area =
  /(?:建筑面积|建面|套内面积|面积)?(?:为|是|:|=)?(?<![\d.])(\d+(?:\.\d+)?)(平方米|平米|平|m2)(?![/每]|起|左右|以上|以下|至|到|[~—–-])/g
const rooms = /(?<![\d.])([一二两三四五六七八九\d])(?:室|房(?!价|源|号|东|龄)|居|卧)/g
const collective =
  /均价|平均(?:面积|总价)|每平米|主力户型|一批|多套|批量|各户|总套数|历史成交|面积段|起售价|区间价|户型示意|仅供示意|样板间|求购|预算上限/
const alternative =
  /(?:第[二三四五六七八九十2-9]|另(?:外)?一|另一|(?:另有|还有|另售|又有|也有|再看)(?:一|1)?|多|[两二三四五六七八九十]|[2-9]|\d{2,})套|(?:另有|还有|另一|另推|另售)(?:[甲乙丙a-z]|\d+)?(?:房源|户型|房子|挂牌|出售)|(?:房源|对象)[甲乙丙ab](?![a-z])|[0-9]{3,5}室/
const denied =
  /(?:并非|不是|不指|无关|不含|不代表|非|未曾|没有)(?:指|出售|在售|针对|对应|该)?(?:本套|这套|这一套|该套|一套|本房源|此房源|单套|在售|出售|挂牌|具体房源)|假(?:如|设)|如果|预计(?:挂牌|售价)|虚构示例/
// A locally invented display token may consist of literal observations
// plus a generic type suffix. Reject bare identifiers, street numbers and
// specific units. The token is never allowed to escape this reading.
export function localDescription(label: string, owner: string, text: string) {
  if (!label.startsWith(owner)) return false
  const desc = label
    .slice(owner.length)
    .trim()
    .replace(/(?:的)?房源$/, '')
    .trim()
  if (!desc || /门牌|房号|单元|号楼|栋|幢|街道|\d+\s*(?:号|室)/.test(desc)) return false
  const bare = compact(desc).replace(/\d+(?:\.\d+)?(?:万元?|元|平方米|平米|平|m2|层)/g, '')
  if (/\d/.test(bare)) return false
  // Unit spelling can vary in an ephemeral target token only. Evidence
  // remains a literal span and still has to pass the value checker.
  const canonical = (s: string) => compact(s).replace(/平方米|平米|m2/g, '㎡')
  const doc = canonical(text)
  const parts = desc.split(/[\s·|｜]+/).filter(Boolean)
  return parts.length > 0 && parts.every(part => doc.includes(canonical(part)))
}

export function hasListingMeasures(raw: string) {
  const body = compact(raw)
  return body.search(price) >= 0 && (body.search(area) >= 0 || body.search(rooms) >= 0)
}
const inactive = /已下架|已售(?:出|罄)|已撤(?:销|牌)|停止出售|不再出售|暂停出售|已成交/
const availability =
  /(?:在售|可售|剩余房源)(?:数|房源|套数)?(?:为|是|:|=)?(?:0(?![\d.])|零|无)|暂无在售|无在售/

// Resolve only the reach of a statement. Admission still requires an
// identified subject and a grounded value. A parent is not the default
// target of a scalar found on a child record, nor is the converse true.
export function measurementOwner(local: string, sentence: string) {
  const part = compact(local)
  if (
    /(?:邻近|相邻|旁边|另一个|对面|别的|其他|隔壁)(?:的)?(?:楼栋|楼盘|小区|项目|房源|户型|一?套)|样板间|户型示意/.test(
      part,
    )
  )
    return 'other'
  const child = /(?:本|这|此|该)(?:一?套|房源)/.test(part)
  const parent = /小区|楼盘|项目|整栋|整幢|全区|该楼栋|本楼栋/.test(part)
  if (parent && child) return 'other'
  if (parent) return 'parent'
  if (child || hasListingMeasures(sentence)) return 'record'
  return 'unknown'
}

// The vocabulary is domain-specific. Cardinality, containment and ownership
// are checked separately so descriptive attributes cannot grant identity.
export function listingScope(
  d: Evidence,
  quote: string,
  parent: Entity | undefined,
  known: Entity[],
  pieces: number,
) {
  if (!parent || !['小区', '楼栋'].includes(parent.kind)) return '需先定位唯一小区或楼栋'
  if (pieces !== 1) return '资料分成多段，需核对不同段落是否为同一对象'
  const text = compact(d.text),
    q = compact(quote),
    pos = text.indexOf(q)
  if (!q || pos < 0 || text.indexOf(q, pos + 1) >= 0) return '单条引文未能唯一定位'
  const owner =
    [parent.name, ...parent.aliases].some(n => text.includes(compact(n))) || d.targets.includes(parent.id)
  const competing = known.some(
    e =>
      e.kind === '房源' ||
      (e.kind === '小区' && e.id !== (parent.kind === '楼栋' ? parent.parent : parent.id)) ||
      (e.kind === '楼栋' && e.id !== parent.id && (parent.kind === '楼栋' || e.parent !== parent.id)),
  )
  const signals: Feature[] = []
  for (const [group, pattern] of [
    ['amount', price],
    ['area', area],
    ['rooms', rooms],
  ] as const) {
    for (const m of text.matchAll(pattern)) {
      if (group !== 'rooms' && !(Number(m[1]) > 0)) continue
      const prefix = text.slice(Math.max(0, m.index - 10), m.index)
      if (group === 'area') {
        // A component measurement or the tail of a numeric series does not
        // describe the parent. Only an area label or a standalone size can.
        const field = prefix + m[0].split(m[1])[0]
        if (
          /(?:卧室|主卧|次卧|厨房|客厅|阳台|花园|露台|赠送|公摊|占地|公共|车位|最小|最大|套内)(?:建筑)?(?:面积)?[:=]?$/.test(
            field,
          )
        )
          continue
        if (!/面积|建面/.test(m[0]) && prefix && !/[，,。;；|、](?:约)?$/.test(prefix)) continue
      }
      if (
        group === 'amount' &&
        /(?:曾经|去年|过去|原来|拟|预计|计划|可能|未|否认|不是|并非|非)$/.test(prefix)
      )
        continue
      if (group === 'rooms' && /(?:改为|可改|计划|预计|拟改|可变|希望|目标|需|至少)$/.test(prefix)) continue
      const value = group === 'amount' ? String(Number(m[1]) * (m[2] === '元' ? 1 : 10000)) : m[1]
      signals.push({ group, value, start: m.index, end: m.index + m[0].length })
    }
  }
  const required = [
    'amount',
    signals.some(x => x.group === 'area' && x.start >= pos && x.end <= pos + q.length) ? 'area' : 'rooms',
  ]
  const issue = subjectProblem({
    parent: owner,
    // Keep field boundaries when detecting a second item. Collapsing
    // newlines can turn the squared-unit suffix into a count in the next cell.
    competing:
      competing ||
      alternative.test(
        d.text
          .split(/[\r\n]+/)
          .map(compact)
          .join('|'),
      ),
    excluded: collective.test(text) || denied.test(text) || inactive.test(text),
    signals,
    required,
    excerpt: [pos, pos + q.length],
  })
  if (issue) return issue
  // Do not combine an amount at the end of one entry with the dimensions
  // of an unrelated entry just because both occur in a large model quote.
  const attributes = signals.filter(x => x.start >= pos && x.end <= pos + q.length)
  const sameRecord = attributes.some(
    x =>
      x.group === 'amount' &&
      attributes.some(
        y =>
          y.group === required[1] &&
          Math.abs(y.start - x.start) <= 180 &&
          !/[。！？!?]{2}|(?:另一个|其他房源|换一套|另看|对比对象|相邻项目)/.test(
            text.slice(Math.min(x.end, y.end), Math.max(x.start, y.start)),
          ),
      ),
  )
  if (!sameRecord) return '报价和户型或面积不在同一条记录内'
  return ''
}

export const availabilityConcern = (text: string) =>
  availability.test(compact(text)) ? '原文出现无在售记录，需核实是否仍可交易' : ''
