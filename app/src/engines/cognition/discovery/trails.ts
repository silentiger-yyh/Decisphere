import { setImmediate as release } from 'node:timers/promises'
import { unique, referenced } from '../../../core/model.ts'
import { cite } from '../relations.ts'
import type { Finding } from '../relations.ts'
import {
  critical,
  dependent,
  uncertain,
  overlap,
  scheduled,
  inconsistentScope,
  correction,
} from './conditions.ts'
import { edgeKey, comparable } from './corpus.ts'
import type { Corpus, Pair, Segment } from './corpus.ts'

export type Trail = {
  ids: number[]
  via: string[]
  kind: '时间相交' | '条件错开' | '跨资料路径' | '语义呼应' | '共同线索' | '同一对象'
  weight: number
  note: string
  scope: string
  exceptions?: number[]
  uncertain: boolean
}
const other = (e: Pair, id: number) => (e.a === id ? e.b : e.a)
const conflict = (a: string, b: string) => a.includes(b) || b.includes(a)
const rank = (edges: Pair[]) =>
  edges.sort((a, b) => b.strength - a.strength || a.via.localeCompare(b.via) || a.a - b.a || a.b - b.b)
function focus(segment: Segment, terms: string[]) {
  const text = segment.text
  let lo = text.length,
    hi = 0
  for (const term of terms) {
    if (!term || term === '语义近邻') continue
    const i = text.toUpperCase().indexOf(term)
    if (i >= 0) {
      lo = Math.min(lo, i)
      hi = Math.max(hi, i + term.length)
    }
  }
  if (lo > hi) return text
  return text.slice(Math.max(0, lo - 94), Math.min(text.length, hi + 94))
}
function describe(segments: Segment[], links: Pair[]): Trail {
  const via = links.map(p => p.via)
  const parts = segments.map((u, i) => focus(u, [via[i - 1], via[i]]))
  const scope = inconsistentScope(parts)
  const uncertainSource =
    !!scope || parts.some(uncertain) || segments.some(x => ['传闻', '推断'].includes(x.doc.nature))
  const hasNeed = parts.some(dependent),
    hasChange = parts.some(critical)
  const time = overlap(scheduled(parts).map(p => p.text))
  const hasSemantics = links.some(p => p.kind === '语义')
  const bridge = segments.length > 2
  const clear = !uncertainSource && !hasSemantics
  const kind =
    links[0].kind === '对象'
      ? '同一对象'
      : clear && time.classification === '错开'
        ? '条件错开'
        : clear && time.classification === '重叠'
          ? '时间相交'
          : bridge
            ? '跨资料路径'
            : hasSemantics
              ? '语义呼应'
              : '共同线索'
  const extra = hasNeed && hasChange ? 16 : hasNeed || hasChange ? 6 : 0
  const weight =
    (bridge ? 45 : 0) +
    (kind === '时间相交' ? 32 : kind === '条件错开' ? 18 : 0) +
    extra +
    Math.round(links.reduce((n, p) => n + p.strength, 0) / links.length) +
    (hasSemantics && bridge ? -10 : 0) -
    (uncertainSource ? 13 : 0) -
    (segments.length - 3 > 0 ? 8 : 0)
  return {
    kind,
    scope,
    ids: segments.map(s => s.id),
    via,
    weight,
    uncertain: uncertainSource,
    note: time.explanation,
  }
}
export function explainTrail(corpus: Corpus, trail: Trail): Finding {
  const { kind, ids, via, uncertain: unclear, note } = trail
  const segments = ids.map(id => corpus.all[id])
  const long = ids.length > 2,
    sameMeaning = via.includes('语义近邻')
  const names = via.map(term => (term === '语义近邻' ? term : '「' + term + '」')).join(' → ')
  const header =
    kind === '时间相交'
      ? '时段有交集'
      : kind === '条件错开'
        ? '时段错开'
        : kind === '语义呼应'
          ? '两种说法可能描述了同一类问题'
          : names
  const detail =
    kind === '同一对象'
      ? '归属信息或别名同时指向 ' + names + '。'
      : long
        ? '中间原文同时连接 ' + names + '，两端无需出现同一个词。'
        : sameMeaning
          ? '两段原文互为突出的语义近邻。'
          : '两处原文出现了 ' + names + '。'
  const caution =
    trail.scope ||
    (unclear ? '含计划、否定或未证实说法，先核对现状。' : sameMeaning ? '语义相近不能证明所指相同。' : note)
  const action =
    kind === '同一对象'
      ? '检查原文指向的楼栋、房号和日期，确认归属是否正确。'
      : kind === '条件错开'
        ? '保留这条反例。仅当适用日期或时段发生变化才重新核对。'
        : kind === '时间相交'
          ? '先问清同一日期是否适用，再按交集时段实测，记录可替代路线或额外耗时。'
          : sameMeaning
            ? '逐条确认对象、发生条件和时间。分别记录可比较的观察值。'
            : '对照原件核实是否为同一地点或设施，查找变更通知及例外条件。'
  return {
    type: kind,
    title: header === names || !via.length ? header : kind === '语义呼应' ? header : header + ' · ' + names,
    body:
      detail +
      caution +
      (trail.exceptions?.length
        ? ' 另有 ' + trail.exceptions.length + ' 份可能改变判断的材料，先看后续变更。'
        : ''),
    action,
    anchors: [
      ...segments.map((s, i) =>
        cite(
          s.doc,
          long ? (i === 0 ? '起点' : i === segments.length - 1 ? '另一端' : '连接两端') : '原文 ' + (i + 1),
          focus(s, [via[i - 1], via[i]]),
        ),
      ),
      ...(trail.exceptions ?? []).map(id =>
        cite(corpus.all[id].doc, '核对变更', focus(corpus.all[id], via)),
      ),
    ],
    subjects: unique(segments.flatMap(s => referenced(s.doc))),
    priority: kind === '时间相交' ? 89 : long ? 76 : kind === '语义呼应' ? 68 : 53,
  }
}
// Build two- and three-hop paths from every center. Caps are per adjacent
// passage, never a corpus-level cut. All direct edges remain inspectable.
export async function paths(corpus: Corpus, pairs: Map<string, Pair>, current: () => boolean) {
  const all = corpus.all
  const adjacency = new Map<number, Pair[]>()
  const direct: Trail[] = [],
    routes: Trail[] = []
  const add = (id: number, edge: Pair) => {
    const list = adjacency.get(id) ?? []
    list.push(edge)
    adjacency.set(id, list)
  }
  let clock = performance.now()
  async function checkpoint() {
    if (performance.now() - clock < 22) return
    await release()
    if (!current()) throw Error('已停止')
    clock = performance.now()
  }
  for (const p of pairs.values()) {
    add(p.a, p)
    add(p.b, p)
    direct.push(describe([all[p.a], all[p.b]], [p]))
    if (!(direct.length % 500)) await checkpoint()
  }
  const neighbors = new Map<number, Pair[]>()
  let limited = 0,
    dropped = 0
  for (const [key, entries] of adjacency) {
    const seen = new Set<string>()
    const sorted = rank(entries)
    const diverse = sorted.filter(e => !seen.has(e.via) && seen.add(e.via))
    const rest = sorted.filter(e => !diverse.includes(e))
    const chosen = diverse.concat(rest).slice(0, 12)
    limited += entries.length - chosen.length
    neighbors.set(key, chosen)
  }
  const known = new Set<string>()
  const seenRoute = (t: Trail) => {
    const v = t.ids.map(id => all[id].chain)
    return [v.join('~'), v.reverse().join('~')].sort()[0]
  }
  const persist = (candidates: Trail[]) => {
    const uniqueTerms = new Set<string>()
    let taken = 0
    for (const t of candidates.sort((a, b) => b.weight - a.weight)) {
      const key = seenRoute(t)
      if (known.has(key)) continue
      const names = [...t.via].sort().join('/')
      if (taken >= 6 || uniqueTerms.has(names)) {
        dropped++
        continue
      }
      known.add(key)
      uniqueTerms.add(names)
      routes.push(t)
      taken++
    }
  }
  let visits = 0
  for (const [center, edges] of neighbors) {
    const candidates: Trail[] = []
    for (let i = 0; i < edges.length; i++)
      for (let j = i + 1; j < edges.length; j++) {
        const first = edges[i],
          second = edges[j]
        if (conflict(first.via, second.via)) continue
        const a = other(first, center),
          b = other(second, center)
        if (!comparable(all[a], all[b]) || pairs.get(edgeKey(a, b))?.kind === '标识') continue
        if (first.kind !== '语义' && second.kind !== '语义') {
          // A middle document should introduce a genuinely new connection.
          if (all[a].text.includes(second.via) || all[b].text.includes(first.via)) continue
          const text = all[center].text.toUpperCase()
          const ia = text.indexOf(first.via),
            ib = text.indexOf(second.via)
          if (ia < 0 || ib < 0 || Math.abs(ia - ib) > 125) continue
          if (
            text
              .slice(Math.min(ia, ib), Math.max(ia, ib))
              .split(/[。；！\n]/)
              .filter(Boolean).length > 2
          )
            continue
        }
        // A weak semantic match can extend an anchored path once, never on both sides.
        if (first.strength < 18 || second.strength < 18) continue
        if (!dependent(all[b].text) || dependent(all[a].text))
          candidates.push(describe([all[a], all[center], all[b]], [first, second]))
        else candidates.push(describe([all[b], all[center], all[a]], [second, first]))
      }
    persist(candidates)
    if (!(++visits % 90)) await checkpoint()
  }
  // Extend unambiguous chains by one more hop; require three different pivots.
  const simple = routes.slice()
  for (const route of simple) {
    if (route.via.includes('语义近邻') || route.scope) continue
    const candidates: Trail[] = []
    for (const nodes of [route.ids, [...route.ids].reverse()]) {
      const [a, b, c] = nodes
      for (const last of neighbors.get(c) ?? []) {
        if (last.kind === '语义' || last.strength < 22 || route.via.some(v => conflict(last.via, v)))
          continue
        const d = other(last, c)
        if (
          nodes.some(n => !comparable(all[n], all[d])) ||
          pairs.has(edgeKey(a, d)) ||
          pairs.has(edgeKey(b, d))
        )
          continue
        candidates.push(
          describe(
            [all[a], all[b], all[c], all[d]],
            [pairs.get(edgeKey(a, b))!, pairs.get(edgeKey(b, c))!, last],
          ),
        )
      }
    }
    persist(candidates)
    if (!(++visits % 50)) await checkpoint()
  }
  // Keep counter-evidence separate from the positive path. A new notice
  // can challenge an earlier one without being overwritten or averaged.
  for (const t of routes) {
    const context = new Set(t.ids.map(id => all[id].chain))
    const others = new Set<number>()
    for (const id of t.ids)
      for (const edge of adjacency.get(id) ?? []) {
        if (!t.via.includes(edge.via) || edge.kind === '语义' || edge.kind === '对象') continue
        const z = other(edge, id)
        const item = all[z]
        if (context.has(item.chain) || !correction(focus(item, [edge.via]))) continue
        context.add(item.chain)
        others.add(z)
      }
    if (others.size)
      t.exceptions = [...others].sort((a, b) => all[b].doc.date.localeCompare(all[a].doc.date)).slice(0, 3)
  }
  const order = (a: Trail, b: Trail) =>
    b.weight - a.weight || a.via.join('').localeCompare(b.via.join('')) || a.ids[0] - b.ids[0]
  return { routes: routes.sort(order), direct: direct.sort(order), adjacency, limited, dropped }
}
