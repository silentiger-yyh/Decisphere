import { dateInText, hypothetical, indirect } from './meaning.ts'

// Scope a measurement to its own assertion. A year or even a precise date
// can be a value *of the object*, not the timestamp of the observation.
const calendar = String.raw`(?:19|20)\d{2}(?:年(?:\d{1,2}月(?:\d{1,2}日?)?)?|[./-]\d{1,2}[./-]\d{1,2}|(?!\d))`
const event = '(?:建成|竣工|建造|交房|交付|投产|出厂|生产|制造|成立|开业|建校|注册|发行|上市|出版)'
const attribute = new RegExp(
  event +
    '(?:日期|时间|年份|年代|年|日)?(?:为|是|于|:|=)?' +
    calendar +
    '|' +
    calendar +
    '(?:已|正式)?' +
    event +
    '(?!后)',
  'g',
)
const historical =
  /去年|前年|上月|去年底|曾经|早前|原本|上一版|之前|此前|历史(?:价格|报价|价)|原来|原价|原挂牌|(?:19|20)\d{2}年/
const reset =
  /^(?:现(?:在|为|价|挂牌|报价|售|已)|当前|目前|如今|本次|今天|今日|调整后|更新后|最新|实际|实测)/
const denied = /并非|并不|不等于|不是|没有达到|不属实|已否认|错误标注|误写|有误|为假|不成立/
const stop = /[。！？!?；;\r\n]/
const simplify = (s: string) => s.normalize('NFKC').replace(/\s/g, '').replace(attribute, '')
const normalizeDate = (s: string) =>
  dateInText(s.replace(/([年月日./-])\s+(?=\d)/g, '$1').replace(/(\d)\s+(?=[年月日./-])/g, '$1'))

// In "a / b / c units", the final number is no better grounded than the
// others. Do not bind one component to the whole, even if the model cropped
// its quote to the only value adjacent to the shared unit.
export function seriesMember(text: string, quote: string, value: number, offset = text.indexOf(quote)) {
  if (offset < 0) return false
  const prior = text.slice(Math.max(0, offset - 180), offset)
  const local = prior + quote + text.slice(offset + quote.length, offset + quote.length + 180)
  for (const m of local.matchAll(
    /(?<![\d.])[-+]?\d+(?:\.\d+)?(?:[ \t]*[、/／,，][ \t]*[-+]?\d+(?:\.\d+)?){1,24}(?![\d.])/g,
  )) {
    if (/^(?:19|20)\d{2}\/\d{1,2}\/\d{1,2}$/.test(m[0])) continue
    // A lone comma is also the separator after a date, identifier or
    // address. Require a list cue before interpreting such a pair.
    if (
      /^[^、/／,，]+[,，][^、/／,，]+$/.test(m[0]) &&
      !/(?:依次|分别|各自|各为|两次|一组)[^。；\n]{0,10}$/.test(
        local.slice(Math.max(0, m.index - 22), m.index),
      )
    )
      continue
    for (const n of m[0].matchAll(/[-+]?\d+(?:\.\d+)?/g)) {
      const at = m.index + n.index - prior.length
      if (at >= 0 && at + n[0].length <= quote.length && Number(n[0]) === value) return true
    }
  }
  return false
}

function valuePosition(quote: string, value: number) {
  const matches = Array.from(quote.matchAll(/(?<![\d.])[-+]?\d+(?:\.\d+)?(?![\d.])/g)).filter(
    m => Number(m[0]) === value,
  )
  if (matches.length === 1) return matches[0].index
  return 0
}

export function statementAt(text: string, quote: string, value: number, offset = text.indexOf(quote)) {
  if (offset < 0) return null
  const pos = offset + valuePosition(quote, value)
  const left =
    text
      .slice(Math.max(0, pos - 720), pos)
      .split(stop)
      .at(-1) ?? ''
  const right = text.slice(pos, pos + 720).split(stop)[0]
  const sentence = left + right
  const before = left.split(/[,，|｜]/)
  const local = (before.pop() ?? '') + right.split(/[,，|｜]/)[0]
  const focus = simplify(local)
  let observed = normalizeDate(focus)
  let past = historical.test(focus),
    report = indirect.test(local),
    forecast = hypothetical.test(local)
  let negative = denied.test(local)
  const following = right.slice(right.split(/[,，|｜]/)[0].length).split(/[,，|｜]/)[1] ?? ''
  // A trailing denial or a counterfactual alternative can qualify the value
  // before it too. Require explicit observation language in that case.
  if (/^(?:实际)?(?:有误|不实|并非如此|为假|不成立)/.test(following.trim())) negative = true
  if (hypothetical.test(following) && !observed && !/实测|记录于|当前|目前|现状/.test(local))
    forecast = true
  if (indirect.test(following) && !/\d/.test(following)) report = true
  // Carry a qualifier across a list, stopping at a new dated or explicitly
  // current event. Never read a later date backwards into a previous amount.
  if (observed === '' && !reset.test(focus)) {
    for (const part of before.reverse()) {
      const t = simplify(part)
      if (!t) continue
      const date = normalizeDate(t)
      const prefixOnly = !/\d/.test(t)
      report ||= indirect.test(t)
      forecast ||= hypothetical.test(t)
      if (prefixOnly) negative ||= denied.test(t)
      past ||= historical.test(t)
      if (date !== '' || reset.test(t)) {
        observed = date
        break
      }
      if (past && /\d/.test(t)) break
    }
  }
  if (observed === '' && !past && !reset.test(focus)) {
    const head = simplify(text.slice(0, 90).split(stop)[0])
    if (
      /^(?:时间|日期|记录|观测日|看房日)?[:=]?(?:19|20)\d{2}(?:年|[./-])\d{1,2}(?:月|[./-])\d{1,2}日?$/.test(
        head,
      )
    )
      observed = normalizeDate(head)
  }
  // A complete date resets time, but it is not a first-hand source. A
  // preceding attribution or conditional still governs this dated clause.
  if (!reset.test(focus)) {
    const attributed = left
      .split(/[,，|｜]/)
      .slice(0, -1)
      .reverse()
    for (const a of attributed) {
      const t = simplify(a)
      if (/\d/.test(t.replace(new RegExp(calendar, 'g'), '')) || reset.test(t)) break
      report ||= indirect.test(t)
      forecast ||= hypothetical.test(t)
      negative ||= denied.test(t)
    }
  }
  return { sentence, local, observed, report, negative, forecast: forecast || (!observed && past) }
}
