import { resolver } from '../../core/identity.ts'
import { ordinaryPhrase, suggestNames, aliasIndex, mentions } from '../../core/extract.ts'
import { hasLocationConflict, isLevel } from '../../core/model.ts'
import type { Evidence, Entity, Kind, State } from '../../core/model.ts'
import { hasListingMeasures } from './subject.ts'
import { recordOwners } from './record-owner.ts'
import { observe } from './observe.ts'

type Name = { name: string; kind: Kind }
const locations =
  /([\p{Script=Han}a-zA-Z·]{2,15}?)(?:[零一二三四五六七八九十0-9]{1,3}期)?\s*(?:第)?\d{1,3}\s*(?:栋|幢|号楼)/gu
function proposedNames(text: string, city: string) {
  const names: Name[] = []
  const add = (raw: string, kind: Kind) => {
    let name = raw.replace(
      /^.*(?:我在|我住|看了|实测|说的是|这套是|一套是|镜头里是|写的是|第一段从|刚才拍|改在|走进|经过|门到|走到|进了|位置在|位置是|楼盘是|我去|走到|我们去|小区名称|地处|案名是|位于|楼盘|来自|关于|今天去|小区|考察|刚看完|房源|路过|房号是|去看|又看了|上次去|说下|正在看)/,
      '',
    )
    const prefix = city.trim().replace(/市$/, '')
    if (prefix && name.startsWith(prefix)) name = name.slice(prefix.length).replace(/^市/, '')
    if (!name && raw.endsWith('小区')) name = raw
    if (/^(?:在|去|到|从)/.test(name) && name.length > 3) name = name.slice(1)
    if (
      name.length < 2 ||
      name.length > 14 ||
      /^(?:我是|超过|以前|上次|方便|家里|一期|二期|三期|四期|北门|东门|西门|南门|这套|一共|本期|到了|门口|备选|这里|从这里|那里|到这里|离开|听说|这个|小区|社区|楼下|公司|地铁站|地铁|回家|附近|同一|群里|夜里|公里)$|在哪|有个|出来|之前|不了|听说|时候|调试|旁边|在看|那边|里面|房子|另外|门厅|这个|截图|小区的|工作日|有人|说的|售楼|附近的|上次|小时|大约|昨晚|昨天|实拍|又叫|各自|群文件|贴纸|步行|门到|西门|东门|南门|北门|走进|一期$|二期$|三期$|写的是|边上|换乘|刷卡|单程|过桥|最近在|站口|路到|头里|户型|门口的|路上|回到/.test(
        name,
      )
    )
      return
    if (kind === '小区' && /^(?:从|走|离|到|去)/.test(name) && name.length >= 4) name = name.slice(1)
    if (!names.some(n => n.name === name && n.kind === kind)) names.push({ name, kind })
  }
  for (const m of text.matchAll(locations)) add(m[1], '小区')
  for (const n of suggestNames(text)) add(n.name, n.kind)
  for (const m of text.matchAll(
    /(?:^|[\s，：。；,：:「【])(?:项目名?|小区名?|楼盘名?|板块|社区)\s*[：:]\s*([\p{L}\d·]{2,16})(?=[，。,\s；」】]|$)/gu,
  ))
    add(m[1], m[0].includes('板块') ? '板块' : '小区')
  for (const m of text.matchAll(
    /(?:^|[\s，：。；,：:「【])([\p{L}\d·]{2,8}(?:花园|公馆|家园|雅苑|华府|新城|小区|湾|庭|苑|里|公寓|名邸|水岸))(?=[东西南北]门|[一二三四五六七八九]期|实测|工作日|地库|靠|旁|物业|的|附近|晚上|今天|早上|到|[：:\s，。])/gu,
  ))
    if (!ordinaryPhrase(m[1])) add(m[1], '小区')
  return names
}

function inputLines(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean)
  if (
    lines.length < 2 ||
    (text.length <= 2200 &&
      lines.filter(line => /\d+\s*(?:栋|号楼|幢)|\d+\s*(?:分钟|万元|秒)/.test(line)).length < 2)
  )
    return [text]
  return lines
}

// Pass 1 constructs an identity vocabulary for the entire batch. Pass 2 links
// measurements only when an address or an explicitly selected subject is unambiguous.
export function ingest(state: State, input: Evidence[]) {
  const items = recordOwners(state)
  const forms = new Map<string, Evidence>()
  const vocabulary = new Map<string, Name>()
  const lines = new Map<string, string[]>()
  const excluded = new Set<string>()
  for (const d of input) {
    if (d.inactiveAt || d.check === '已否定' || hasLocationConflict(d.text, state.profile.city)) {
      excluded.add(d.id)
      continue
    }
    const form = items.read(d)
    if (form) {
      forms.set(d.id, form)
      continue
    }
    const parts = inputLines(d.text)
    lines.set(d.id, parts)
    for (const line of parts) {
      for (const n of proposedNames(line.slice(0, 14000), state.profile.city)) {
        if (n.kind !== '小区' && n.kind !== '板块') continue
        vocabulary.set(n.name, n)
      }
    }
  }
  const expanded = items.created.length
    ? { ...state, entities: [...state.entities, ...items.created.filter(e => e.kind === '小区')] }
    : state
  for (const e of expanded.entities)
    if (e.kind === '小区' || e.kind === '板块') vocabulary.set(e.name, { name: e.name, kind: e.kind })
  const present = new Set(expanded.entities.map(e => e.name))
  const names = Array.from(vocabulary.values()).filter(({ name }) => {
    if (present.has(name) || name.endsWith('小区') || name.endsWith('花园')) return true
    for (let i = 1; i < name.length - 2; i++) if (vocabulary.has(name.slice(i))) return false
    return true
  })
  const { guess, proposals } = resolver(expanded, names)
  const existing = aliasIndex(expanded.entities)
  const known = new Map(expanded.entities.map(e => [e.id, e]))
  const accepted = new Set<string>()
  const docs = input.map(d => {
    if (excluded.has(d.id) || !d.text.trim()) return d
    if (forms.has(d.id)) return forms.get(d.id)!
    const targets = new Set(d.targets),
      claims = [...d.claims]
    const explicit = d.targets.map(id => known.get(id)).filter((v): v is Entity => !!v && isLevel(v.kind))
    for (const line of lines.get(d.id) ?? []) {
      if (line.length > 20000 || claims.length >= 295 || targets.size >= 180) continue
      const found = guess({ doc: { ...d, text: line }, label: '观测' })
      const primary =
        found.target ?? (explicit.length === 1 && found.reason === '没有唯一名称' ? explicit[0] : undefined)
      if (!primary) {
        if (!/多栋|多个|不同|异地|同名|可能跨|不唯一/.test(found.reason)) continue
        const ids = mentions(line, existing)
        for (const id of ids)
          if (!known.get(id)?.generated && !/异地|同名|跨/.test(found.reason)) targets.add(id)
        continue
      }
      // A lower-level offer cannot donate its measurements (or an inferred
      // location as its identity) to a neighbourhood guessed from another column.
      if (primary.kind !== '房源' && hasListingMeasures(line)) continue
      accepted.add(primary.id)
      for (const e of found.chain) accepted.add(e.id)
      targets.add(primary.id)
      for (const c of observe(line, primary, state.profile.metrics, d.source)) {
        if (claims.length >= 295) break
        // Identical readings on different days are separate observations. In
        // particular a later return to a previous value must not be discarded.
        if (
          claims.some(
            t =>
              t.key === c.key &&
              t.target === c.target &&
              t.value === c.value &&
              (t.observedOn ?? d.date) === (c.observedOn ?? d.date) &&
              t.condition === c.condition &&
              (t.nature ?? d.nature) === (c.nature ?? d.nature) &&
              !t.outdated,
          )
        )
          continue
        claims.push(c)
      }
    }
    return { ...d, targets: [...targets], claims }
  })
  const entities = proposals.filter(n => accepted.has(n.id)).map(e => ({ ...e, generated: true }))
  return { docs, entities: [...items.created, ...entities], excluded: [...excluded] }
}
