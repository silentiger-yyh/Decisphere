import { dot, normalize } from '../memory/contract.ts'
import type { VectorPoint } from '../memory/contract.ts'
import { groupSources, reasonInactive } from '../../core/engine.ts'
import type { Evidence, State } from '../../core/model.ts'
import { unique, referenced } from '../../core/model.ts'

type Cluster = {
  center: Float32Array
  sum: Float32Array
  items: { hash: string; doc: Evidence; text: string }[]
  last: number
  chains: Set<string>
}
export type Theme = {
  label: string
  docs: string[]
  origins: number
  subjects: string[]
  examples: { doc: string; quote: string }[]
  score: number
}
const stop =
  /^(?:这个|他们|可能|最近|目前|已知|现在|我们|工作|不同|现场|这里|一样|普通|最近|原来|今天|一个|还是|昨天|各自|那里|需要|是否|刚才|开了|这个|不是|已经|没有|一个|第一|那个|还有|几次|一次|三次|两次|以前|时候|分钟|一下|最后|一般|时候|这么|应该|全部|由此|资料|证据|截图|摘录|今日|笔记|转发|根据|那些|其他|都有|这个|的话|看到|自己|什么|哪里|怎么|完成|事情|真的|说的|目前|是从|三回|公开|可能|希望|出来|一共|通过|内容|信息|中间|几个|武汉市?)$/
const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' })
export function words(s: string) {
  const out: string[] = []
  for (const t of segmenter.segment(s.slice(0, 1000))) {
    const w = t.segment
    if (t.isWordLike && w.length >= 2 && w.length < 14 && !stop.test(w) && /\p{Script=Han}/u.test(w))
      out.push(w)
  }
  return unique(out)
}

// Online spherical clustering over distinct active source chains. Memory is bounded
// by the number of centers plus document identifiers. Similarity only proposes topics.
export function discoverThemes(
  s: State,
  date: string,
  points: Iterable<VectorPoint>,
  threshold = 0.775,
  maxCenters = 144,
) {
  const { group } = groupSources(s.docs)
  const active = new Map(s.docs.filter(d => !reasonInactive(d, date)).map(d => [d.id, d]))
  const centers: Cluster[] = []
  const retained: Cluster['items'][] = []
  let exchanges = 0
  const seen = new Set<string>()
  const lookup = new Map<string, string[]>()
  const df = new Map<string, number>()
  const related = new Set(s.entities.flatMap(e => [e.name, ...e.aliases]))
  const byId = new Map(s.entities.map(e => [e.id, e]))
  const decided = new Set(
    s.entities
      .filter(t => t.kind === s.profile.level && t.status !== '背景' && t.status !== '暂放')
      .map(t => t.id),
  )
  const personal = words(
    s.profile.goals +
      ' ' +
      s.profile.metrics
        .filter(m => m.enabled && (m.weight || m.limit !== null))
        .map(m => m.label)
        .join(' '),
  )
  const cohort = unique(
    [...decided].flatMap(id => {
      const e = byId.get(id)
      return [id, e?.parent, byId.get(e?.parent || '')?.parent].filter(Boolean)
    }),
  )
  const family = new Set(cohort)
  for (const p of points) {
    const d = active.get(p.doc)
    if (!d?.text.trim() || seen.has(p.hash)) continue
    const text = p.text ?? d.text
    if (p.start !== undefined && !d.text.startsWith(text, p.start)) continue
    seen.add(p.hash)
    const origin = group.get(d.id)!
    let best: Cluster | undefined,
      sim = threshold
    for (const c of centers) {
      const score = dot(p.vector, c.center)
      if (score >= sim) {
        best = c
        sim = score
      }
    }
    if (best?.chains.has(origin)) continue
    if (!best) {
      // Rotate out the least supported, oldest center. Keep already corroborated
      // groups for final ranking so that late evidence can still start a topic.
      if (centers.length >= Math.max(1, maxCenters)) {
        let victim = 0
        for (let k = 1; k < centers.length; k++) {
          const a = centers[k],
            b = centers[victim]
          if (a.items.length < b.items.length || (a.items.length === b.items.length && a.last < b.last))
            victim = k
        }
        const [old] = centers.splice(victim, 1)
        if (old.items.length >= 2) retained.push(old.items)
        exchanges++
      }
      best = { center: p.vector, sum: p.vector.slice(), items: [], chains: new Set(), last: 0 }
      centers.push(best)
    } else {
      for (let i = 0; i < p.vector.length; i++) best.sum[i] += p.vector[i]
      best.center = normalize(best.sum.slice())
    }
    best.chains.add(origin)
    best.last = seen.size
    best.items.push({ doc: d, hash: p.hash, text })
  }
  retained.push(...centers.filter(c => c.items.length >= 2).map(c => c.items))
  // A long file can concern multiple unrelated questions. Name, rank and cite
  // a cluster from the passages that matched, never from the file's preface.
  for (const items of retained) {
    for (const { hash, text } of items) {
      const w = words(text)
      lookup.set(hash, w)
      for (const token of w) df.set(token, (df.get(token) || 0) + 1)
    }
  }
  const results: Theme[] = []
  for (const items of retained) {
    const members = items.map(i => i.doc)
    const tf = new Map<string, number>()
    const subjects = unique(members.flatMap(d => referenced(d)))
    for (const { hash } of items)
      for (const term of lookup.get(hash) ?? []) tf.set(term, (tf.get(term) || 0) + 1)
    const rank = (t: string) =>
      (tf.get(t) || 0) *
      (1 + Math.log((lookup.size + 1) / ((df.get(t) || 0) + 1))) *
      (related.has(t) ? 0.42 : 1)
    const labels = [...tf.keys()]
      .filter(t => tf.get(t)! >= 2)
      .sort((a, b) => rank(b) - rank(a) || b.length - a.length)
    if (!labels.length && items.length < 3) continue
    const label = (labels.length ? labels : [...tf.keys()].slice(0, 2)).slice(0, 3).join(' · ')
    if (!label) continue
    const examples = items
      .slice()
      .sort(
        (x, y) =>
          Number(/不能|仍未|只是|缺少|但是|尚未|不再|争议|否定/.test(y.text)) -
            Number(/不能|仍未|只是|缺少|但是|尚未|不再|争议|否定/.test(x.text)) ||
          y.doc.date.localeCompare(x.doc.date),
      )
      .slice(0, 5)
    const goal = labels.some(t => personal.includes(t))
    const observed = members.filter(d => d.claims.some(c => !reasonInactive(d, date, c)))
    const high = subjects.some(id => decided.has(id))
    const supported = subjects.some(id => family.has(id))
    const containsChange = items.some(d =>
      /仅限|前提|暂停|临时|不能|不再|已变更|仍未|过期|待定|仅为|启用后|仅在|需绕|中断|尚未|不含/.test(
        d.text,
      ),
    )
    // Lots of numbered copies of one newsletter should not silence a rare veto.
    const templates = new Set(
      items.map(({ doc: d, text }) => {
        let t = text.slice(0, 170).replace(/[0-9\s。，、\.·｜]+/g, '')
        const names = referenced(d).flatMap(id => {
          const e = byId.get(id)
          return e ? [e.name, ...e.aliases] : []
        })
        for (const name of names) if (name.length > 1) t = t.replaceAll(name, '')
        return t
      }),
    )
    const diversity = Math.min(1, templates.size / members.length)
    const signal = goal || observed.length || containsChange
    const score =
      (goal ? 11 : 0) +
      (observed.length ? 10 : 0) +
      (high ? 7 : supported ? 3 : 0) +
      (containsChange ? 6 : 0) +
      Math.min(subjects.length, 3) +
      Math.log2(Math.min(10, members.length) + 1) +
      (signal ? 0 : 7 * (diversity - 1))
    results.push({
      label,
      docs: members.map(d => d.id),
      subjects,
      origins: items.length,
      score,
      examples: examples.map(({ doc, text }) => ({ doc: doc.id, quote: text })),
    })
  }
  const topics = results
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label, 'zh-CN'))
    .slice(0, 40)
  return {
    topics,
    scanned: seen.size,
    inTopics: topics.reduce((n, t) => n + t.origins, 0),
    proposed: results.length,
    exchanges,
  }
}
