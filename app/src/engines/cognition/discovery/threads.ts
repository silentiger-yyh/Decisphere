import { setImmediate as pause } from 'node:timers/promises'
import { dependent, critical, correction, mismatched, inconsistentScope } from './conditions.ts'
import { comparable, edgeKey } from './corpus.ts'
import type { Corpus, Pair, Segment } from './corpus.ts'
import { cite } from '../relations.ts'
import type { Finding } from '../relations.ts'

// A frequent name is a single many-to-one entry, not a quadratic clique.
// Expand only combinations that carry different evidence about the same place.
// Nothing about a theme is sufficient to pass a decision threshold.
export type Thread = {
  label: string
  ids: number[]
  examples: number[]
  chains: number
  roles: number
  joined: number
}
const char = /[\u3400-\u9fff]/
const boiler =
  /(?:需要|确认|居住在|看了|记下|参考|现场|收到|准备|还有|不确定|待实测|待补充|走访|照片|下一次|下次|最近|是否|回来|物业答复|暂时|有调整|现场|已咨询|邻居|一致|复查|次再来|可能|关于|记录|街坊|不详|查询|听说|原件|未确定|没有|本次|已到|报告|咨询|日期|附件|代号|分钟|说明|回复|今天|以下|待核|意见|公示|抽样|随后|作为|放在|我家|笔记|门户|介绍|补充|转发|这边|周[日一二三四五六天末]|业主群|通知|这里|说的|交付后|来自|计划中|工作日|内容|来源|宣传|广告|待核对|候选|考察|必须|唯一|家人|每周|星期|楼梯照常|正常开放|设备编号)/
const genericPlace =
  /^(?:楼顶|单元|地下|公共|小区|楼道|西侧|东侧|南侧|北侧|地面|低层|中层|高层|换乘|商铺|街角|门外|室内|室外|楼下|大楼|大厅|家里|入户|站台|街区|车库|地铁|路边|小区内|楼上|沿街|临街|商业|步行|步行街|快递|停电|小区旁)/
const nounEnd =
  /(?:桥|街|路|廊|城|苑|湾|站|园|号线|中心|梯|馆|楼|门|校|小学|中学|院|巷|台|镇|港|厅|计划|项目|剧场|小区|渡口|码头|公司|学校|广场|车库|车位|停车场|南区|北区|隧道|出入口|服务点|地块|大道|社区|公寓)$/
const grow = (seed: string, items: Segment[]) => {
  if (/^[A-Z]/.test(seed)) return seed
  const offsets = items.map(u => u.text.indexOf(seed))
  let start = 0,
    end = seed.length
  // Keep the common context only. One unrelated use of a trigram cannot set
  // the spelling for a large group. IDs are tested again against the label.
  function character(at: number) {
    const counts = new Map<string, number>()
    for (const [i, e] of items.entries()) {
      const c = e.text[offsets[i] + at]
      if (!c || !char.test(c)) continue
      const n = (counts.get(c) ?? 0) + 1
      if (n * 5 >= items.length * 4) return c
      counts.set(c, n)
    }
    return ''
  }
  let word = seed
  while (end - start < 14) {
    const c = character(start - 1)
    if (!c) break
    word = c + word
    start--
  }
  while (end - start < 14) {
    const c = character(end)
    if (!c) break
    word += c
    end++
  }
  return word.replace(
    /^[在到从经由沿向去与及](?=.{3})|(?<=.{3})[与到的有将和由经在为已了需是后也每还只到]$/g,
    '',
  )
}
export async function threads(
  corpus: Corpus,
  index: Map<string, number[]>,
  maxDf: number,
  codes: Set<string>[],
  edges: Map<string, Pair>,
  current: () => boolean,
) {
  const all = corpus.all
  const linked = new Set<number>()
  for (const p of edges.values())
    if (p.kind !== '对象') {
      linked.add(p.a)
      linked.add(p.b)
    }
  const broad = new Map<string, Set<number>>()
  let clock = performance.now()
  for (const [seed, post] of index) {
    if (post.length <= maxDf) continue
    if (performance.now() - clock > 18) {
      await pause()
      if (!current()) throw Error('关联分析已中止')
      clock = performance.now()
    }
    const word = grow(
      seed,
      post.map(id => all[id]),
    )
    if (word.length < 3 || word.length > 13 || boiler.test(word) || /^[的时与为是有也]|的影响$/.test(word))
      continue
    const exact = /^[A-Z][A-Z0-9_-]*\d/.test(word)
    const entries = broad.get(word) ?? new Set<number>()
    for (const id of post)
      if (exact ? codes[id].has(word) : all[id].text.toUpperCase().includes(word)) entries.add(id)
    if (entries.size > maxDf) broad.set(word, entries)
  }
  const groups: Thread[] = [],
    included = new Set<string>()
  const reverse = new Map<string, Thread[]>()
  const byDate = (a: number, b: number) =>
    all[b].doc.date.localeCompare(all[a].doc.date) || all[a].hash.localeCompare(all[b].hash)
  let relayed = 0
  for (const [label, set] of broad) {
    const ids = [...set].sort(byDate)
    const chains = new Set(ids.map(id => all[id].chain))
    if (chains.size < 2) continue
    const exact = /^[A-Z][A-Z0-9_-]*\d/.test(label)
    const name =
      (nounEnd.test(label) && !genericPlace.test(label)) ||
      exact ||
      ids.some(id => /“|「|名为|改名|称为/.test(all[id].text.split(label)[0].slice(-2)))
    if (
      !name &&
      label.length === 3 &&
      !ids.some(id =>
        new RegExp('(?:^|[^\\u3400-\\u9fff])' + label + '(?:$|[^\\u3400-\\u9fff])').test(all[id].text),
      )
    )
      continue
    const roles = [
      ids.filter(i => dependent(all[i].text)),
      ids.filter(i => critical(all[i].text)),
      ids.filter(i => linked.has(i) || [...codes[i]].some(t => t !== label)),
      ids.filter(i => correction(all[i].text)),
    ]
    const examples = [...new Set([...roles.flatMap(g => g.slice(0, 1)), ids[0], ids.at(-1)!])].slice(0, 5)
    const entry = {
      label,
      ids,
      chains: chains.size,
      examples,
      roles: roles.filter(t => t.length).length,
      joined: 0,
    }
    if (name && entry.roles >= 2) {
      // For each role retain a diverse set of origins, then only connect
      // complementary roles. Broad descriptors alone do not qualify as a place.
      const shortlist = roles.map(group => {
        const origins = new Set<string>()
        const chosen: number[] = []
        for (const id of group) {
          const s = all[id]
          if (origins.has(s.chain)) continue
          origins.add(s.chain)
          chosen.push(id)
          if (chosen.length === 8) break
        }
        return chosen
      })
      for (const [a, b] of [
        [0, 2],
        [0, 1],
        [2, 1],
        [1, 3],
        [2, 3],
      ]) {
        for (const i of shortlist[a])
          for (const j of shortlist[b]) {
            const key = edgeKey(i, j),
              x = all[i],
              y = all[j]
            if (
              edges.has(key) ||
              !comparable(x, y) ||
              mismatched(codes[i], codes[j]) ||
              inconsistentScope([x.text, y.text])
            )
              continue
            if (!exact && x.text.replace(/\d+/g, '#') === y.text.replace(/\d+/g, '#')) continue
            edges.set(key, {
              a: i,
              b: j,
              kind: exact ? '标识' : '词组',
              strength: exact ? 39 : 19,
              via: label,
              df: ids.length,
            })
            relayed++
            entry.joined++
          }
      }
    }
    groups.push(entry)
    const seen = new Set<string>()
    for (const id of ids) {
      const d = all[id].doc.id
      if (seen.has(d)) continue
      seen.add(d)
      included.add(d)
      const memberships = reverse.get(d) ?? []
      memberships.push(entry)
      reverse.set(d, memberships)
    }
    if (performance.now() - clock > 18) {
      await pause()
      if (!current()) throw Error('关联分析已中止')
      clock = performance.now()
    }
  }
  const order = groups.sort(
    (a, b) => b.roles - a.roles || b.chains - a.chains || a.label.localeCompare(b.label, 'zh-CN'),
  )
  return { groups: order, reverse, included, relayed }
}
export function describeThread(corpus: Corpus, group: Thread): Finding {
  const { ids, chains, joined } = group
  const first = corpus.all[ids.at(-1)!].doc.date,
    last = corpus.all[ids[0]].doc.date
  return {
    type: '高频主题',
    title: group.label,
    subjects: [],
    priority: 45,
    body:
      ids.length +
      ' 个不同段落反复出现「' +
      group.label +
      '」，来自 ' +
      chains +
      ' 条来源链，资料日期从 ' +
      first +
      ' 到 ' +
      last +
      '。' +
      (joined
        ? '其中 ' + joined + ' 对原文涉及不同条件，已进一步检查。'
        : '仅按原文归组，共同提及不证明彼此存在影响。'),
    action: '核对不同来源是否指同一处，重点看后续变更和例外。出现次数不代表重要程度。',
    anchors: group.examples.map(i => cite(corpus.all[i].doc, '组内样本', corpus.all[i].text)),
  }
}
