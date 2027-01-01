import { isLevel, newEntity, unique } from './model.ts'
import type { Level, Entity, State, Kind, Evidence } from './model.ts'
import { groupSources } from './engine.ts'
import { suggestNames, measurements } from './extract.ts'
import { mine } from './mining.ts'
import type { Pattern, PatternHit } from './mining.ts'

import { hasLocationConflict } from './model.ts'
const normalized = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase()
export type Guess = { chain: Entity[]; target?: Entity; reason: string }
type Term = { name: string; kind: Kind }
interface Box {
  next: Map<string, Box>
  terms: Term[]
  subjects: Entity[]
}
const box = (): Box => ({ next: new Map(), terms: [], subjects: [] })

// Fixed vocabulary for each pass. Prefix lookups keep matching proportional
// to input length and avoid attributing room 7012 to an already known 701.
function vocabulary(terms: Term[], entities: Entity[]) {
  const root = box()
  function insert(name: string) {
    let b = root
    const input = normalized(name)
    for (let i = 0; i < input.length; i++) {
      if (!b.next.has(input[i])) b.next.set(input[i], box())
      b = b.next.get(input[i])!
    }
    return b
  }
  for (const term of terms) insert(term.name).terms.push(term)
  for (const e of entities)
    if (isLevel(e.kind))
      for (const name of [e.name, ...e.aliases]) {
        if (normalized(name).length >= 2) insert(name).subjects.push(e)
      }
  return (text: string) => {
    const matches = new Map<string, Term>(),
      typed = new Set<Entity>(),
      complete = new Set<Entity>()
    for (let i = 0; i < text.length; i++) {
      let b: Box | undefined = root
      if (i && /\d/.test(text[i - 1]) && /\d/.test(text[i])) continue
      for (let j = i; j < text.length && (b = b.next.get(text[j])); j++) {
        if (!b.terms.length && !b.subjects.length) continue
        if (/\d/.test(text[j]) && /\d/.test(text[j + 1])) continue
        for (const t of b.terms) matches.set(t.name, t)
        for (const e of b.subjects) {
          typed.add(e)
          if (
            e.kind === '房源' &&
            /\D/.test(text.slice(i, j + 1)) &&
            !(
              /^\d$/.test(text[j]) &&
              /^(?:万元?|元|平方|平米|平|m2|m²|分钟|米|层|秒|分贝|年|月|天|户|套|个)/.test(
                text.slice(j + 1),
              )
            )
          )
            complete.add(e)
        }
      }
    }
    const keys = [...matches.keys()]
    const names = keys.filter(name => !keys.some(other => other !== name && other.includes(name)))
    return { typed: [...typed], names, complete: [...complete], chosen: matches.get(names[0]) }
  }
}
export function resolver(s: State, candidates: { name: string; kind: Kind }[]) {
  const proposals: Entity[] = []
  const existing = new Map(s.entities.map(n => [n.id, n]))
  const compounds = s.entities
    .filter(e => e.kind === '小区' || e.kind === '板块')
    .flatMap(e => [e.name, ...e.aliases].map(name => ({ name, kind: e.kind })))
  const match = vocabulary([...candidates, ...compounds], s.entities)
  const addresses = new Map<string, Set<Entity>>()
  const children = new Map<string, Entity[]>()
  const key = (kind: Kind, name: string, parent = '') => kind + '\n' + parent + '\n' + normalized(name)
  const store = (e: Entity) => {
    for (const alias of [e.name, ...e.aliases]) {
      for (const p of unique(['', e.parent])) {
        const at = key(e.kind, alias, p)
        if (!addresses.has(at)) addresses.set(at, new Set())
        addresses.get(at)!.add(e)
      }
    }
    if (e.kind === '房源') {
      if (!children.has(e.parent)) children.set(e.parent, [])
      children.get(e.parent)!.push(e)
    }
  }
  s.entities.forEach(store)
  const lookup = (name: string, kind: Level, parent = '') => {
    const found = addresses.get(key(kind, name, parent))
    if (found && found.size > 1) return null
    if (found) return [...found][0]
    const e = newEntity(name, kind, parent)
    proposals.push(e)
    store(e)
    return e
  }
  function guess(hit: Pick<PatternHit, 'doc' | 'label'>): Guess {
    const text = normalized(hit.doc.text)
    const empty = (reason: string) => ({ chain: [], reason })
    if (hasLocationConflict(hit.doc.text, s.profile.city)) return empty('可能跨城市或地址不明')
    const { typed, names, complete: explicit, chosen } = match(text)
    if (names.length > 1) return empty('同一段提及多个范围')
    const direct = hit.doc.targets
      .map(id => existing.get(id))
      .filter((e): e is Entity => !!e && isLevel(e.kind))
    if ((text.match(/\d{1,3}(?:栋|幢|号楼)/g)?.length || 0) > 1) return empty('同一段包含多栋')
    if (/(?:房号|门牌|室号)(?:未公开|待定|不详|未知|没给|未披露|不明)/.test(text))
      return empty('原文未提供房号')
    if (
      /(?:栋|幢|号楼)(?:\d{1,2}单元)?\d{3,5}(?:室|房)?(?:和|及|,|、|\/|与|还有)\d{3,5}(?:室|房|,|、|\s|$)/.test(
        text,
      )
    )
      return empty('原文可能涉及多个门牌')

    if (explicit.length === 1 && !direct.some(e => e.kind === '房源' && e.id !== explicit[0].id))
      return { target: explicit[0], chain: [], reason: '完整名称命中' }
    if (explicit.length > 1 || direct.length > 1) return empty('有多个候选对象')
    if (!names.length) {
      if (direct.length === 1) return { chain: [], target: direct[0], reason: '资料已明确关联' }
      if (typed.length === 1) return { chain: [], target: typed[0], reason: '原文命中已有对象' }
      return empty('没有唯一名称')
    }
    if (!chosen) return empty('没有唯一名称')
    const loc = text.indexOf(normalized(chosen.name))
    const after = text.slice(loc + normalized(chosen.name).length)
    const phase = after.match(/^([一二三四五六七八九十0-9]{1,3}期)/)?.[1] || ''
    const buildings = Array.from(
      after.matchAll(
        /(?:[一二三四五六七八九十0-9]{1,3}期)?(?:第)?(\d{1,3})(?:栋|幢|号楼)(?:(\d{1,2})单元)?(?:(\d{3,5})(?!\d|\.\d|平方米|平米|平|m2|m²|万|元|分钟|米|层|秒|分贝|年|月|天|户|套|个)(?:室|房)?)?/g,
      ),
    )
    if (buildings.length > 1) return empty('同一段包含多栋')
    if (chosen.kind === '板块' && /成本|成交|挂牌|户型|面积|卧室/.test(hit.label))
      return empty('只有板块信息，不能判断具体房源')
    const phase2 = phase || buildings[0]?.[0].match(/^([一二三四五六七八九十0-9]{1,3}期)/)?.[1] || ''
    const baseName = chosen.name + phase2
    const compound = lookup(baseName, chosen.kind === '板块' ? '板块' : '小区')
    if (!compound) return empty('存在同名对象')
    const chain = [compound]
    let target = compound
    if (chosen.kind === '小区' && buildings.length === 1) {
      const b = buildings[0]
      const title = baseName + ' ' + b[1] + ' 栋'
      const building = lookup(title, '楼栋', compound.id)
      if (!building) return empty('楼栋不唯一')
      chain.push(building)
      target = building
      if (b[3]) {
        const unit = b[2] ? b[2] + ' 单元 ' : ''
        const existingHome = (children.get(building.id) || []).filter(e => {
          const name = normalized(e.name)
          const suffix = normalized(unit + b[3])
          return name.endsWith(suffix) && !/\d/.test(name[name.length - suffix.length - 1])
        })
        const home =
          existingHome.length === 1
            ? existingHome[0]
            : lookup(title + ' ' + unit + b[3], '房源', building.id)
        if (!home || existingHome.length > 1) return empty('房号不唯一')
        chain.push(home)
        target = home
      }
    }
    if (direct.length === 1 && direct[0].id !== target.id && !chain.some(n => n.id === direct[0].id))
      return empty('与资料已有归属不同')
    if (
      /成本|成交|挂牌|卧室|户型|建筑面积|套内面积|面积（口径待核）/.test(hit.label) &&
      target.kind !== '房源'
    )
      return empty('没有明确到房号')
    return { chain: chain.filter(e => !existing.has(e.id)), target, reason: target.kind + '名称与原文相符' }
  }
  return { guess, proposals }
}
export function draftHierarchy(s: State, doc: Evidence) {
  if (doc.text.length > 3000 || doc.claims.length || !/(栋|幢|号楼)/.test(doc.text)) return null
  const candidates = suggestNames(doc.text).filter(t => t.kind === '小区' || t.kind === '板块')
  const { guess } = resolver(s, candidates)
  const proposal = guess({ doc, label: '购置总成本' })
  const { chain, target } = proposal
  if (!target || target.kind !== '房源' || !chain.length || !chain.some(n => n.kind === '房源')) return null
  const claims = measurements(doc.text, s.profile.metrics, target.id)
  return { target, chain, claims }
}
export function proposeSubjects(s: State, p: Pattern) {
  const { group } = groupSources(s.docs)
  const candidates = mine(s).mentions.filter(m => m.kind === '小区' || m.kind === '板块')
  const { guess, proposals } = resolver(s, candidates)
  const guesses = p.hits.map(guess)
  const groups = new Map<string, number[]>()
  p.hits.forEach((v, i) => {
    const key = group.get(v.doc.id) + '|' + v.value + '|' + (guesses[i].target?.id || '')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(i)
  })
  const first = Array.from(groups.values()).map(ns => ns[0])
  return { guesses, proposals, first }
}
