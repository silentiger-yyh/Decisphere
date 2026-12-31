import { fieldFor } from '../../core/extract.ts'
import { makeClaim } from '../../core/model.ts'
import type { Claim, Metric } from '../../core/model.ts'

// A denominator must count repeated trials of one activity, never households,
// calendar days, money, or a second event. Reject approximations and counts
// without a denominator instead of ranking raw incident counts across homes.
const trials =
  /(^|[，,、:：\s])\s*(?:(?:最近|过去|统计|连续|实测|记录|一共|共有|近)\s*){0,3}(\d{1,6})\s*次\s*([\p{Script=Han}]{2,16}?)(?:当中|之中|中|里)?\s*(?:[，,：:]\s*)?(?:其中|发现|发生了|有过|有|共|出现了|遇到|记录到){0,3}\s*(?:(\d{1,6})\s*次\s*([\p{Script=Han}]{2,16})|([\p{Script=Han}]{2,16}?)\s*(\d{1,6})\s*次)(?=\s*(?:[，,、]|$))/gu

const ambiguous =
  /大约|至少|估计|假如|如果|据说|左右|多次|不是|可能|预计|计划|超过|不到|不足|差不多|最多|大概|大于|小于|[<>=~约]/u
const vague =
  /^(?:有|为|是|约|各|共|共计|统计|实测|记录|发现|遇到|出现|发生|结果|用时|时间|其中|当中|调查|最近|过去|累计|记录到|次.+中有)$/

export function frequencies(text: string, target: string, metrics: Metric[]) {
  const claims: Claim[] = []
  if (!text.includes('次')) return { claims, remainder: text }
  const remainder = text.replace(
    trials,
    (
      match: string,
      sep: string,
      n: string,
      activity: string,
      count: string,
      event: string,
      other: string,
      last: string,
    ) => {
      const total = Number(n),
        events = Number(count ?? last)
      const observed = event ?? other
      if (
        ambiguous.test(match) ||
        !total ||
        events > total ||
        !observed ||
        vague.test(observed) ||
        vague.test(activity) ||
        /次|总计|其中|中有|率$/.test(activity + observed)
      )
        return sep + '，'
      const label = activity + ' · ' + observed + '样本占比'
      const key = fieldFor(label, '%', metrics)
      if (key.unit === '%') {
        claims.push(
          makeClaim(target, key, (events / total) * 100, {
            frequency: { events, total },
            extraction: '样本占比',
            quote: match.slice(sep.length).trim(),
            check: '待核实',
          }),
        )
      }
      return sep + '，'
    },
  )
  return { claims, remainder }
}
export function ambiguousCount(label: string, unit: string) {
  return (
    unit === '次' &&
    (vague.test(label) ||
      /次.+|^(?:近|过去|最近|连续|统计|实测|记录|发现|累计|其中|平均|调查)$/.test(label))
  )
}
