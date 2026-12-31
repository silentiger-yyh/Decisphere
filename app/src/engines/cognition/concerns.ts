import { referenced, unique } from '../../core/model.ts'
import type { Evidence } from '../../core/model.ts'
import type { Analysis } from '../../core/engine.ts'
import type { Finding } from './relations.ts'

const deliberate =
  /(?:我(?:们|家|和家人)?|家人|孩子|老人|家里人)(?:一直|还是|也|非常|真的|最|很|有点|尤其|比较|特别|都|更|好|对|会|很怕){0,4}(?:担心|在意|害怕|顾虑|怕|受不了|看重|介意|关心|不能接受|无法接受|需要|希望|要求|想避免|想要)(?:的是|的还是|是|有个|那个|这里的|这边的|的是这些|关于|一下|这边|这个|一个|以后|每天|将来|周末|上下班|晚上|早上|夜里|凌晨|半夜|要|有|的|能|会|[“「：:\s]){0,5}([\p{Script=Han}]{2,60})/gu
const generic =
  /^(?:有点|如果|家里|这里|以后|还是|能够|大家|孩子|一个|影响|实在|走路|这边|那边|带着|不能|小区|能不能|是不是|还有|有人|需要|没有|这个|另外|现在|时间|一直|我们|我的|工作|回来|已经|很多|出来|担心|晚上|白天|早上|夜里|其他|每天|能否|最近|造成|比较|完全|要是|自己|同时|可以|是否|上班|下班|看房|家人)$/
const tokenizer = new Intl.Segmenter('zh-CN', { granularity: 'word' })
type Mention = { doc: Evidence; quote: string }

// Mine the common phrase after an explicit first-person preference. These are
// hypotheses about priorities. A quotation or pasted chat can misidentify the speaker.
export function repeatedConcerns(a: Analysis, docs: Evidence[]): Finding[] {
  const pool = new Map<string, Map<string, Mention>>()
  const names = new Set(a.nodes.flatMap(e => [e.name, ...e.aliases]))
  for (const doc of docs) {
    if (
      !['个人笔记', '聊天记录', '实地考察', '导入资料'].includes(doc.channel) ||
      doc.nature === '传闻' ||
      doc.nature === '推断'
    )
      continue
    const chain = a.group.get(doc.id)!
    let count = 0
    for (const hit of doc.text.matchAll(deliberate)) {
      if (++count > 24) break
      const text = hit[1],
        i = hit.index
      const quote = doc.text.slice(Math.max(0, i - 14), i + hit[0].length + 18).trim()
      const tokens = [...tokenizer.segment(text)].slice(0, 7)
      for (const t of tokens) {
        const key = text.slice(0, t.index + t.segment.length)
        if (
          key.length < 2 ||
          key.length > 12 ||
          names.has(key) ||
          generic.test(key) ||
          /[的了吗就也要会只很又别是不在有去和却而能从向到还给着把跟没]$/.test(key)
        )
          continue
        if (!pool.has(key)) pool.set(key, new Map())
        const matches = pool.get(key)!
        if (!matches.has(chain)) matches.set(chain, { doc, quote })
      }
    }
  }
  const ordered = [...pool]
    .filter(([, m]) => m.size >= 2)
    .sort(([x, p], [y, q]) => q.size - p.size || y.length - x.length || x.localeCompare(y, 'zh-CN'))
  const result: Finding[] = [],
    used: string[] = []
  for (const [phrase, matches] of ordered) {
    if (used.some(t => t.startsWith(phrase) || phrase.startsWith(t))) continue
    used.push(phrase)
    const entries = [...matches.values()].sort((a, b) => b.doc.date.localeCompare(a.doc.date))
    const same = a.metrics.filter(m => m.label.includes(phrase) || phrase.includes(m.label))
    const body = same.length
      ? '现有相关规则为' + same.map(m => m.label).join('、') + '。可检查当前偏好和时段是否仍适用。'
      : '当前计分项中没有直接匹配这个说法的指标。'
    result.push({
      type: '反复关切',
      priority: same.length ? 74 : 91,
      title: '你是否一直在意「' + phrase + '」？',
      body:
        matches.size +
        ' 条不同来源链里出现第一人称表达。' +
        body +
        '转述、代写或聊天记录的说话人可能不同。',
      action: '先核对说话人，再把关切改写成一个能复测的问题。提及次数不决定权重。',
      anchors: entries.slice(0, 5).map(({ doc, quote }) => ({
        subject: doc.title,
        doc: doc.id,
        quote,
        date: doc.date,
        role: '关切原句',
      })),
      subjects: unique(entries.flatMap(x => referenced(x.doc))).slice(0, 10),
    })
    if (result.length >= 8) break
  }
  return result
}
