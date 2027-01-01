import { balanceVocabulary, discoverInTurns } from './representation.ts'
import { reportingPrefixes } from './context.ts'
import { structureGuard } from './structure.ts'
import type { Entity, Evidence } from '../../../core/model.ts'
import type { Anchor } from '../indicators.ts'
import type { Partition, Unit } from './partition.ts'
import { longTail } from './tail.ts'
import { aliases } from './lexicon.ts'
import { cmp, policy } from './calibration.ts'

export type Hit = Anchor & {
  literal?: string
  at: number
  start: number
  end: number
  stance: '提及' | '否定线索' | '范围待核'
}
export type Expression = {
  cues?: string[]
  word: string
  ai: number
  hits: Map<string, Hit>
  count: number
}
export type Hint = { doc: string; quote: string; phrases: string[]; concept?: string }
const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' })
const eligible = /^(?:[\p{Script=Han}]{2,16}|[a-zA-Z][a-zA-Z_-]{2,18})$/u
const multiword = /^(?:[A-Za-z][A-Za-z0-9_-]{0,16})(?:[ \t/&-]+[A-Za-z0-9][A-Za-z0-9_-]{0,16}){1,5}$/
const names = /([:：=][ \t]*)([A-Za-z][A-Za-z0-9_& \t/-]{1,49})(?=\s*(?:[，|,;\n；。]|$))/g
const stop =
  /^(?:我们|你们|他们|自己|自己家|别人|她们|里面|这次|可以|没有|那个|这个|非常|应该|如果|完全|根据|记录|备注|实测|其中|总体|总共|感觉|真的|觉得|日期|单位|编号|报告|部分|本次|以上|然后|问题|后面|出现|现在|时候|比较|同时|一共|这里|目前|以及|一样|都是|还有|可是|需要|只有|已经|大约|可能|就是|很多|之前|之后|一次|一些|一种|标签|信息|不能|不是|不会|发现|这么|那么|大家|其他|其他的|测试|平台|第一|今天|昨天|明天|工作|周末|来源|材料|片段|时间|数据|具体|情况|提供|有关|相关|[年月日时分秒号万亿幢室一二三四五六七八九十百千万零〇]{2,}|https?|www|html|com|the|and|for|this)$/i
export function words(text: string) {
  const out = new Set<string>()
  // A short named value from a structured cell is one cue, even if it
  // contains whitespace. Preserve prose outside the cell for normal ICU.
  if ((text.match(/[:：=]/g)?.length ?? 0) > 1)
    text = text.replace(names, (all, prefix, v) => {
      const phrase = v.trim()
      if (!multiword.test(phrase)) return all
      out.add(phrase)
      return prefix + ' '
    })
  // Bound ICU segment lengths, including for long OCR pages without punctuation.
  for (let i = 0; i < text.length; i += 2048) {
    const chunk = text.slice(i, i + 2064)
    let run = ''
    const flush = () => {
      if (eligible.test(run) && !stop.test(run)) out.add(run)
      run = ''
    }
    for (const t of segmenter.segment(chunk)) {
      if (t.isWordLike && /^\p{Script=Han}$/u.test(t.segment)) {
        run += t.segment
        continue
      }
      flush()
      if (t.isWordLike && eligible.test(t.segment) && !stop.test(t.segment)) out.add(t.segment)
    }
    flush()
  }
  return out
}

type Trie = { children: Map<string, Trie>; words: string[] }
function matcher(terms: string[]) {
  const init = (): Trie => ({ children: new Map(), words: [] })
  const root = init()
  for (const term of terms) {
    let node = root
    for (let j = 0; j < term.length; j++) {
      const ch = term[j]
      if (!node.children.has(ch)) node.children.set(ch, init())
      node = node.children.get(ch)!
    }
    node.words.push(term)
  }
  // Every character of every eligible record participates, including tails
  // outside all prompt windows. The maximum match length is bounded.
  return (text: string, found: (word: string, at: number) => void) => {
    const spans: { start: number; end: number }[] = []
    if ((text.match(/[:：=]/g)?.length ?? 0) > 1)
      for (const m of text.matchAll(names)) {
        const word = m[2].trim()
        const start = m.index! + m[1].length
        if (multiword.test(word)) spans.push({ start, end: start + word.length })
      }
    let at = 0
    for (let i = 0; i < text.length; i++) {
      while (at < spans.length && spans[at].end <= i) at++
      let node = root.children.get(text[i])
      for (let j = i + 1; node; j++) {
        for (const w of node.words) {
          if (/^[a-z]/i.test(w) && /[a-z0-9_-]/i.test((text[i - 1] ?? '') + (text[j] ?? ''))) continue
          // Match a named value as a whole also in the holdout. A token
          // seen separately elsewhere must not re-split this phrase.
          if (at < spans.length && i >= spans[at].start && (i !== spans[at].start || j !== spans[at].end))
            continue
          found(w, i)
        }
        node = node.children.get(text[j])
      }
    }
  }
}
const rank = { 否定线索: 2, 范围待核: 1, 提及: 0 }
// A grammatical marker can have strong lift against the fact it modifies.
// Only suppress *uses* as a reporting / modality prefix with a complement,
// never a substring just because it appears somewhere in the word.
const negativeScope =
  /(?:不存在|未发现|并无|不再|不必|无需|不曾|从未|不支持|并非|未见|没有|取消|否认|否定|未|无|不|免于|避免)(?:曾经|曾|一直|实际|再次|再|仍然|明显的|明显|任何|所谓|发生|存在|遇到|出现|发现|确认|配备|过|了|的){0,3}$/
function operator(word: string, h: Hit) {
  const at = h.at - h.start
  const before = h.quote
    .slice(0, at)
    .split(/[\n，。！；;,.!?？]/)
    .at(-1)!
    .trim()
  const after = h.quote.slice(at + word.length).trimStart()
  if (!/^\p{Script=Han}{2}/u.test(after)) return false
  const polarity =
    /^(?:并|还|尚|从|暂|皆|均|仍|却|早|始终)?(?:未|没有|不曾|不会|不能|并非|没有过|从未|或许|有望|可能|据说|预计|计划|据悉|如果|一旦|假设)$/
  const clause = before + word + after
  // The tokenizer may split one modifier across several tokens. Use the
  // same original clause as stance detection, including the next token.
  if (
    [denialHead, modalityHead, presentHead].some(
      re => (clause.match(re)?.[0].length ?? 0) >= before.length + word.length,
    )
  )
    return true
  if (polarity.test(word) || negativeScope.test(before + word)) return true
  if (before && !polarity.test(before) && !/^(?:已|可|仍|确实|再次|曾|已经|最近|现场)$/.test(before))
    return false
  // Event auxiliaries already used for the scope of a denial below.
  if (/^(?:发生|存在|明显|任何|遇到|出现|发现|配备|实际|所谓)$/.test(word)) return true
  // A simple report such as “观察到…” or “得知了…”. A place followed by
  // 到 is ambiguous; restrict this branch to observation verbs.
  return (
    /^(?:观|看|听|查|检|感|得|采|收|探|测|监|读|提|遇|注|察|获|记|发|找)\p{Script=Han}$/u.test(word) &&
    /^(?:到|出|见|了|为)(?:了)?\p{Script=Han}{2}/u.test(after)
  )
}
// Word segmentation can attach a modifier to the following noun. Keep
// the original text and its stance. Only pool with a core expression
// that is also independently attested in discovery documents.
const denialHead =
  /^(?:未曾发现|没有发现|不存在|并没有|从未|并未|尚未|未见|未发现|未发生|未出现|没有|并无|不曾|并非|不再)(?=\p{Script=Han}{2})/u
const modalityHead = /^(?:据说|传闻|听说|不确定|预计|计划|如果|可能|将要|原计划)(?=\p{Script=Han}{2})/u
const presentHead = /^(?:已发现|发现|存在|配备|发生|出现|具有|设有|有)(?=\p{Script=Han}{2})/u
function independentCore(word: string) {
  const after = word.replace(denialHead, '').replace(modalityHead, '').replace(presentHead, '')
  return after === word ? '' : after
}
function mention(doc: Evidence, word: string, i: number): Hit {
  const low = Math.max(0, i - 30),
    high = Math.min(doc.text.length, i + word.length + 36)
  const before = doc.text
    .slice(low, i)
    .split(/[\n，。！；;,.!?？]/)
    .at(-1)!
  const after = doc.text.slice(i + word.length, high).split(/[\n，。！；;,.!?？]/)[0]
  const negative =
    denialHead.test(word) ||
    negativeScope.test(before.trim()) ||
    /^(?:已|确认|并|根本)?(?:不存在|没发生|未发生|不属实|已?取消|已?撤回|已?撤销|为假|证伪|并未|不可用|未启用|辟谣|被否认)/.test(
      after.trim(),
    )
  const tentative =
    modalityHead.test(word) ||
    doc.nature !== '事实' ||
    /传闻|听说|尚未|预计|据说|不确定|如果|可能|将要|计划|原计划|以前|说不准|[？?]/.test(before + after)
  const stance = negative ? '否定线索' : tentative ? '范围待核' : '提及'
  return {
    doc: doc.id,
    subject: doc.title,
    date: doc.date,
    role: stance + ' · ' + word,
    quote: doc.text.slice(low, high),
    literal: word,
    at: i,
    start: low,
    end: high,
    stance,
  }
}
export function scan(
  part: Pick<Partition, 'units'>,
  terms: string[],
  allow?: ReturnType<typeof structureGuard>['allow'],
) {
  const map = new Map<string, Map<string, Hit>>()
  for (const word of terms) map.set(word, new Map())
  if (!map.size) return map
  const search = matcher([...map.keys()])
  for (const u of part.units)
    for (const d of u.docs)
      search(d.text, (word, i) => {
        if (allow && !allow(u, d, word, i)) return
        const hits = map.get(word)!,
          old = hits.get(u.id)
        if (old?.stance === '否定线索') return
        const h = mention(d, word, i)
        if (!old || rank[h.stance] > rank[old.stance]) hits.set(u.id, h)
      })
  return map
}

function termsIn(u: Unit, hints: Map<string, Hint[]>, guard: ReturnType<typeof structureGuard>) {
  const list = new Map<string, boolean>()
  const add = (term: string, ai = false) => {
    if ((eligible.test(term) || (term.length <= 50 && multiword.test(term))) && !stop.test(term))
      list.set(term, !!list.get(term) || ai)
  }
  for (const d of u.docs) {
    const validated = [
      ...(d.ai?.tags ?? []),
      ...(d.ai?.ideas.filter(i => i.quote && d.text.includes(i.quote)).map(i => i.label) ?? []),
      ...(hints.get(d.id) ?? []).flatMap(h => (h.quote && d.text.includes(h.quote) ? h.phrases : [])),
    ]
    const content = guard.prose(u, d)
    for (const t of validated) {
      if (content.includes(t)) add(t, true)
      for (const w of words(t)) if (content.includes(w)) add(w, true)
    }
    for (const term of words(content)) add(term)
  }
  return list
}

// Discovery vocabulary and all quotas are frozen before the holdout index is read.
export function expressions(part: Partition, hints: Hint[] = [], entities: Entity[] = []) {
  const guard = structureGuard(entities)
  const byDoc = new Map<string, Hint[]>()
  for (const h of hints) {
    if (!byDoc.has(h.doc)) byDoc.set(h.doc, [])
    byDoc.get(h.doc)!.push(h)
  }
  const counts = new Map<string, { word: string; count: number; ai: number }>()
  const records: string[][] = []
  let skipped = 0,
    overflow = 0
  const training = discoverInTurns(part.units.filter(u => !u.test))
  for (const u of training) {
    const list = termsIn(u, byDoc, guard)
    skipped += Math.max(0, list.size - policy.termsPerGroup)
    const sorted =
      list.size > policy.termsPerGroup
        ? [...list]
            .sort((a, b) => Number(b[1]) - Number(a[1]) || b[0].length - a[0].length || cmp(a[0], b[0]))
            .slice(0, policy.termsPerGroup)
        : list
    const record: string[] = []
    records.push(record)
    for (const [word, ai] of sorted) {
      if (counts.size >= policy.maxTokens && !counts.has(word)) {
        overflow++
        continue
      }
      const t = counts.get(word) ?? { word, count: 0, ai: 0 }
      t.count++
      if (ai) t.ai++
      counts.set(word, t)
      record.push(word)
    }
  }
  let variants = 0
  const vocabulary = [...counts.values()]
    .filter(t => t.count >= policy.perBand && t.count <= part.stats.train * 0.8)
    .filter(t => {
      const core = counts.get(independentCore(t.word))
      if (!core || core.count < policy.perBand) return true
      // Exclude the grammatical variant from the hypothesis vocabulary.
      // Its original occurrence is rediscovered by the core literal scan.
      variants++
      return false
    })
    .sort((a, b) => Number(!!b.ai) - Number(!!a.ai) || b.count - a.count || cmp(a.word, b.word))
  const { ordered, local } = balanceVocabulary(vocabulary, records, training)
  const { chosen, promoted, reductions } = longTail(ordered, records)
  const postings = scan(
    part,
    chosen.map(t => t.word),
    guard.allow,
  )
  const groups = new Map(part.units.map(t => [t.id, t]))
  let operators = 0
  const preliminary = chosen
    .map(t => {
      const hits = postings.get(t.word)!
      let count = 0,
        prefix = 0
      for (const [id, h] of hits)
        if (!groups.get(id)!.test) {
          count++
          if (operator(t.word, h)) prefix++
        }
      if (count > 0 && prefix >= 0.9 * count) {
        operators++
        return
      }
      return { ...t, count, hits }
    })
    .filter(
      (t): t is NonNullable<typeof t> =>
        !!t && t.count >= policy.perBand && t.count <= part.stats.train * 0.8,
    )
  const prefixes = new Set(
    reportingPrefixes(preliminary, new Set(part.units.filter(u => !u.test).map(u => u.id))),
  )
  const terms = preliminary.filter(t => !prefixes.has(t))
  const learned = aliases(part, byDoc, terms)
  return {
    terms: [...terms, ...learned.terms],
    stats: {
      promoted,
      local,
      operators: operators + prefixes.size,
      variants,
      masked: guard.counts,
      reductions,
      semantic: learned.terms.length,
      semanticDropped: learned.excess,
      semanticGroups: learned.groups,
      vocabulary: counts.size,
      skipped,
      overflow,
      selected: terms.length,
      ai: terms.filter(t => t.ai > 0).length,
      dropped: Math.max(0, vocabulary.length - chosen.length),
    },
  }
}
