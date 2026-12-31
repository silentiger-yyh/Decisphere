import { setImmediate as pause } from 'node:timers/promises'
import { threads } from './threads.ts'
import { explicitEdges } from './entities.ts'
import { codes, mismatched } from './conditions.ts'
import { comparable, edgeKey } from './corpus.ts'
import type { Corpus, Pair } from './corpus.ts'

// Find common sequences from the corpus itself. A phrase need not be in a
// real-estate dictionary, in a model's topic list or in the family profile.
const han = /[\u3400-\u9fff]{3,}/g
const trims =
  /^(?:[及从在由去到对与通过经至的于沿离看入是有了或但和为将称其与原把需按更着到走向往和])+(?=.{3})|(?<=.{3})[与的在有到为已是从将改也需于及和要或与后请能就又只]+$/g
const boilerplate =
  /^(?:[每上本下个这]?(?:周|星期|礼拜)[一二三四五六日天末]|[一二三四五六七八九十零百号年月日时分秒]+|工作日|节假日|据了解|业主群|不确定|交付后|小区内|一楼的|有点儿|小区的|发过来|不能用|可以用|不方便|房地产|联系人|开发商|中介说|有人说|物业说|需要确认|记录编号|需要核实|等电梯|住户说|个人笔记|实地看房|营业时间|现场记录|情况说明|通知如下|日常巡查|检修通知|注意事项|照常开放|楼梯照常开放|周边配套|项目介绍|官方公告|施工期间|资料来源|参考资料)$/
function seeds(text: string, identifiers: Set<string>) {
  const out = new Set<string>(identifiers)
  for (const m of text.matchAll(han)) {
    const token = m[0]
    for (let i = 0; i <= token.length - 3; i++) {
      const v = token.slice(i, i + 3)
      if (!boilerplate.test(v)) out.add(v)
    }
  }
  for (const m of text.matchAll(/(?<![A-Za-z0-9_-])[A-Za-z]{4,24}(?![A-Za-z0-9_-])/g)) {
    if (!/^(?:HTTPS?|WWW|HTML|PAGE|FILE|EMAIL|FROM|THIS|THAT|IMAGE|ATTACHMENT)$/i.test(m[0]))
      out.add(m[0].toUpperCase())
  }
  return out
}
// Distinguish descriptions of measurement protocols and sentence fragments
// from referents. Open names can qualify by explicit naming, distribution
// (different contexts on both sides), or an ordinary proper-noun ending.
const protocol =
  /(?:常规|口径|单程|测得|代表点|按假设|书面|报价|标价|总支出|一次性|工作日|晚班|上班|下班|次$|样本|挂牌|月供|总成本|税费|服务费|未公开|按普通|普通住户|住户卡|最下面|右下角|全天|每周|日常|栏里|样板间|入口$|地下车|群里|出发|正常|统一|转发|本次|原文|截图|照片|小字|图例|核价|营业|开放|照旧|继续|本年|开通|已于|可用|最近|记录|附近|分钟|时间|一楼|小时|到达|未见|维修|商铺|租车|门厅|过桥|登记|位置|门到|步行|通勤|载明|不受|适用|用于|测量|原来|楼盘|现场|挂牌|工作地点|卧室|售速报|次日)/
const generic =
  /^(?:工作室|实验室|居委会|写字楼|小区|社区|公共|住户|一楼|楼栋|栋|商场|物业|业主|地铁站|停车场|公交站|施工方|菜场|车库|房源|普通|单元|楼下|售楼|楼盘|住宅|照片|设备|周末|楼层|早上|晚上|楼梯|公园|说|各自|按|都是|有[一二两三四五六七八九十几]|写的|但是|如果|项目|这个|也是|很少|一直|期[东西南北]门|去|一共|这是|还是|中介|因此|这里|最近|今天|听说|其中|从这里|^(?:[一二三四五六七八九十]期)?[东西南北]门$)/
const suffix =
  /(?:[桥街巷路场苑村里湾区站城所楼台梯馆厦舍坊岛镇店门院校部厅山庭园厂室廊河湖座港线码证坝库片塘居阁集谷]$|社区|中心|通道|服务点|商圈|码头|渡口|公司|集团|大道|学校|小学|中学|大学|高中|泊位|一期|二期|项目|公寓|公馆|会所|通行证|计划|办事处|小市)$/
const verb = /[到去想给写的着有能用在开为要到按去上下那里这其和才会可]$/
function specific(a: string, b: string, term: string) {
  const quoted = (s: string) =>
    [
      '“',
      '「',
      '《',
      '名为',
      '称为',
      '俗称',
      '编号',
      '原名',
      '更名为',
      '改称',
      '又叫',
      '改名',
      '代号',
      '项目名',
      '改由',
    ].some(v => s.includes(v + term))
  if (quoted(a) || quoted(b)) return true
  if (protocol.test(term) || generic.test(term)) return false
  if (suffix.test(term) && term.length <= 12) return true
  if (
    term.length < 4 ||
    term.length > 9 ||
    verb.test(term) ||
    /^(?:我|按|去|到|还|一直|请|若|需|要|有|原|可|是|得|那|就|这)/.test(term)
  )
    return false
  const neighborhood = (s: string) => {
    const p = s.indexOf(term)
    return [s.slice(Math.max(0, p - 2), p), s.slice(p + term.length, p + term.length + 2)]
  }
  const x = neighborhood(a),
    y = neighborhood(b)
  return x[0] !== y[0] && x[1] !== y[1]
}
const char = /[\u3400-\u9fff]/
function extend(a: string, b: string, seed: string) {
  // Grow one previously unseen matching trigram, so names of arbitrary length
  // can be joined without tokenizing them incorrectly.
  const i = a.indexOf(seed),
    j = b.indexOf(seed)
  if (i < 0 || j < 0) return ''
  let start = 0,
    end = 3
  while (
    start > -17 &&
    i + start > 0 &&
    j + start > 0 &&
    a[i + start - 1] === b[j + start - 1] &&
    char.test(a[i + start - 1])
  )
    start--
  while (end - start < 28 && a[i + end] && a[i + end] === b[j + end] && char.test(a[i + end])) end++
  const term = a.slice(i + start, i + end).replace(trims, '')
  if (term.length < 3 || boilerplate.test(term) || !specific(a, b, term)) return ''
  return term
}

export async function lexicon(corpus: Corpus, current: () => boolean) {
  const { all, unique } = corpus
  const codesById = all.map(e => codes(e.text))
  // Bound posting lists for hubs like city names. Long rare phrases still
  // participate even if one of their component trigrams is a hub.
  const maxDf = Math.min(40, Math.max(6, Math.ceil(Math.sqrt(unique.size) * 0.24)))
  const index = new Map<string, number[]>()
  let hubs = 0,
    clock = performance.now()
  const yieldIfBusy = async () => {
    if (performance.now() - clock < 18) return
    await pause()
    if (!current()) throw Error('已停止')
    clock = performance.now()
  }
  for (const e of unique.values()) {
    for (const seed of seeds(e.text, codesById[e.id])) {
      const post = index.get(seed)
      if (post === undefined) index.set(seed, [e.id])
      else {
        post.push(e.id)
        if (post.length === maxDf + 1) hubs++
      }
    }
    if (!(e.id % 80)) await yieldIfBusy()
  }
  const pairs = new Map<string, Pair>()
  let checks = 0,
    discarded = 0
  for (const [seed, ids] of index) {
    if (ids.length > maxDf || ids.length < 2) continue
    const latin = /^[A-Z]/.test(seed)
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const a = all[ids[i]],
          b = all[ids[j]]
        if (!comparable(a, b)) continue
        checks++
        if (!(checks % 1400)) await yieldIfBusy()
        if (!latin && mismatched(codesById[a.id], codesById[b.id])) {
          discarded++
          continue
        }
        const key = edgeKey(a.id, b.id),
          old = pairs.get(key)
        if (old?.via.includes(seed) && old.df <= ids.length) continue
        const via = latin ? seed : extend(a.text, b.text, seed)
        if (!via) continue
        const code = latin && /\d/.test(seed)
        const strength =
          (code ? 25 : 0) + Math.min(via.length * 4, 32) + Math.max(0, 12 - Math.log2(ids.length) * 3)
        if (!old || strength > old.strength || (strength === old.strength && via < old.via))
          pairs.set(key, { a: a.id, b: b.id, via, strength, kind: code ? '标识' : '词组', df: ids.length })
      }
  }
  const grouped = await threads(corpus, index, maxDf, codesById, pairs, current)
  const objects = explicitEdges(corpus, pairs, maxDf)
  return { codesById, pairs, hubs, maxDf, checks, discarded, objects, grouped }
}
