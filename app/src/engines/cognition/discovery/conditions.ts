const weekday = /(?:每)?(?:星期|礼拜|周)([一二三四五六天日])/g
const time = /(?<!\d)([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d)/g
const describe = (min: number) =>
  String(Math.floor(min / 60) % 24).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0')
export interface Window {
  day: number
  days?: number[]
  start: number
  end: number
  label: string
}
// Calendar dates, exceptions and unsupported recurrences cannot be reduced
// to a weekly rule. Mask only validated HH:mm stamps before checking dates.
export function windowOf(source: string): Window | undefined {
  const text = source.normalize('NFKC')
  const stamps = [...text.matchAll(time)]
  const rest = text.replace(time, '@')
  if (
    stamps.length > 2 ||
    /工作日|节假|调休|除外|例外|除了|预计|听说|可能|传言|下周|上周|本周|这周|隔周|单双周|单周|双周|\d月|\d年|\d[./\-—–]\d|\d:|:\d|\d点|\d时|约@|大约|前后|最晚|不晚于|不早于|早于|晚于|截至|之前|之后|以后|以前|左右|开放至|不含|临时|仅限本/.test(
      rest,
    )
  )
    return
  const name = '一二三四五六日'
  const toDay = (s: string) => name.indexOf(s.replace('天', '日'))
  const range =
    /(?:每)?(?:星期|礼拜|周)([一二三四五六天日])\s*(?:到|至|[-—–~～])\s*(?:星期|礼拜|周)?([一二三四五六天日])/
  const span = text.match(range)
  const weekly = /每?周末/.test(text)
  const days = [...text.matchAll(weekday)]
  let calendar: number[] = []
  if (span) {
    if (
      weekly ||
      [...text.replace(range, '').matchAll(weekday)].length ||
      /[、和或与][一二三四五六天日]/.test(text)
    )
      return
    const from = toDay(span[1]),
      to = toDay(span[2])
    if (from >= to) return
    calendar = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  } else if (weekly && !days.length) calendar = [5, 6]
  else if (
    !weekly &&
    days.length === 1 &&
    !/(?:星期|礼拜|周)[一二三四五六日天]\s*[、到至和或与\-—–~～]/.test(text)
  )
    calendar = [toDay(days[0][1])]
  else return
  const day = calendar[0]
  const label = weekly ? '周末' : '周' + name[day] + (span ? '至周' + name[calendar.at(-1)!] : '')
  const schedule = { day, days: calendar }
  if (!stamps.length) return { ...schedule, start: 0, end: 1440, label }
  if (
    stamps.length === 2 &&
    !/^\s*(?:到|至|[-—–~～])\s*(?:次日\s*)?$/.test(
      text.slice(stamps[0].index! + stamps[0][0].length, stamps[1].index),
    )
  )
    return
  if (
    /^(?:前|后|开始|起|结束|截止|上下|才|至|到|[-—–~～])/.test(
      text.slice(stamps.at(-1)!.index! + stamps.at(-1)![0].length).trim(),
    )
  )
    return
  const minute = (s: RegExpMatchArray) => Number(s[1]) * 60 + Number(s[2])
  const start = minute(stamps[0]),
    end = stamps.length === 1 ? start + 1 : minute(stamps[1])
  if (
    end === start ||
    (text.includes('次日') && (end > start || !/(?:到|至|[-—–~～])\s*次日\s*@/.test(rest)))
  )
    return
  return {
    ...schedule,
    start,
    end: end < start ? end + 1440 : end,
    label:
      label +
      ' ' +
      describe(start) +
      (stamps.length === 2 ? '–' + (end < start ? '次日' : '') + describe(end) : ''),
  }
}
// A timeless bridge (e.g. which lift a walkway depends on) adds no
// weekly restriction. An explicit but ambiguous middle schedule blocks inference.
export function scheduled(inputs: string[]) {
  return inputs
    .map((text, i) => ({ text, n: i + 1 }))
    .filter(
      ({ text, n }) =>
        n === 1 ||
        n === inputs.length ||
        /周[一二三四五六日天末]|星期|礼拜|工作日|假日|节假|调休|隔天|例外|除外|\d(?:月|日|年|点|时|[:：]\d)|\d{4}[-./]\d/.test(
          text.normalize('NFKC'),
        ),
    )
}
export function overlap(inputs: string[]) {
  const periods = inputs.map(windowOf).filter((w): w is Window => !!w)
  if (periods.length < 2 || periods.length !== inputs.length)
    return { classification: '未知' as const, explanation: '时段或适用范围尚不完整。' }
  const week = 7 * 1440
  let windows = [[0, week]]
  for (const p of periods) {
    const sections = (p.days ?? [p.day]).flatMap(day => {
      const from = day * 1440 + p.start,
        to = day * 1440 + p.end
      return to > week
        ? [
            [from, week],
            [0, to - week],
          ]
        : [[from, to]]
    })
    windows = windows.flatMap(([a, b]) =>
      sections.map(([x, y]) => [Math.max(a, x), Math.min(b, y)]).filter(([x, y]) => x < y),
    )
  }
  const labels = periods.map(t => t.label).join(' 与 ')
  if (!windows.length)
    return {
      classification: '错开' as const,
      explanation: labels + ' 没有交集。不能把一处的限制套到另一时段。',
    }
  if (periods.some(p => p.end - p.start >= 1440))
    return { classification: '同日' as const, explanation: labels + ' 在同一天，具体时刻还需核实。' }
  return {
    classification: '重叠' as const,
    explanation: labels + ' 有交集。仍需确认适用日期、对象和替代方案。',
  }
}
export function critical(text: string) {
  return /停用|检修|关闭|不对外|撤销|停运|绕行|中断|搬迁|无法|封闭|积水|失灵|暂停|逾期|延期|限行|超时|搬走|另行|涨价|停水|取消|禁止|改为|停电|换址|加收|超标/.test(
    text,
  )
}
export const dependent = (text: string) =>
  /必须|唯一|只能|依赖|家人|孩子|父母|推车|接送|回家|需持|通勤|换乘|轮椅|老人|上班|到岗|下班|照护|睡眠/.test(
    text,
  )
export const uncertain = (text: string) =>
  /传闻|可能|或许|据说|规划|拟建|预计|网传|听说|原定|尚待|有望|传言|已取消|已恢复|取消了|不再|并未|并不|未曾|不属实|没有|不必|已作废|不适用|不受影响/.test(
    text,
  )
export function codes(text: string) {
  return new Set(
    Array.from(
      text
        .normalize('NFKC')
        .toUpperCase()
        .matchAll(/(?<![A-Z0-9_-])[A-Z][A-Z0-9]{0,15}(?:[-_][A-Z0-9]{1,16})*(?![A-Z0-9_-])/g),
      m => m[0],
    ).filter(v => v.length >= 3 && /\d/.test(v)),
  )
}
export function mismatched(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return false
  for (const value of a) if (b.has(value)) return false
  return true
}

// Guard cross-city homonyms and identifiers. Missing scope stays unknown.
export function inconsistentScope(texts: string[]) {
  const cities = new Set<string>()
  const blocks = new Set<string>()
  for (const text of texts) {
    for (const m of text.matchAll(
      /(?:^|[\s。，、：]|位于|来自|前往|住在|从)([\u4e00-\u9fff]{2,5}市)(?=[\s，。：、]|.{2,4}区|[\u4e00-\u9fff]{1,6}(?:小区|公园|大厦|花园))/g,
    ))
      cities.add(m[1])
    for (const m of text.matchAll(/(?<!\d)(\d{1,3})\s*(?:号楼|栋(?!数))/g)) blocks.add(m[1])
  }
  if (cities.size > 1) return '出现不同城市，不能把同名地点当成同一处。'
  if (blocks.size > 1) return '涉及不同楼栋，不能直接套用彼此的开放条件。'
  return ''
}
export const correction = (text: string) =>
  /更正|变更|恢复|替代|取消|延期|照常|并未|不再|并不|辟谣|取代|已撤回|另有|也可|另开|除外|改期|改成|另设|已作废|无效|临时开放|延长|改为/.test(
    text,
  )
