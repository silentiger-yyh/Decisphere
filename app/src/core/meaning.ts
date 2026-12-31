// Shared vocabulary rules for the offline reader and model-derived observations.
// Preserve measurement conditions when the same noun describes different experiments.
export const indirect =
  /听说|据说|传闻|传言|网传|未证实|不确定|不能确定|中介(?:跟我|给我|在群里)?(?:说|称|表示|告诉|提到|宣称)|销售(?:说|称|表示)|朋友(?:说|听说)|业主群里说|尚待核实|对方称|群里有人说|道听途说/
export const hypothetical =
  /假如|如果|开通后|预计|将会|将来|明年|尚未|未来|届时|假设|可能|有望|建成后|落地后/
const lift = /(?:电梯等候|等候电梯|等待电梯|电梯等待|等电梯|等梯|候梯|电梯候梯)(?:时间|用时|耗时|时长)?$/
const transit = /开车|驾车|自驾|骑车|骑行|步行|走路|公交车?|地铁/
export const period = (scope: string) =>
  (
    scope.match(
      /早晚高峰|早高峰|晚高峰|高峰期|非高峰|高峰|平峰|夜间|夜晚|深夜|夜里|晚上|早上|晨间|清晨|上午|下午|傍晚/,
    )?.[0] || ''
  )
    .replace(/夜晚|晚上|夜里/, '夜间')
    .replace('晨间', '早上')
export function qualifiedName(name: string, unit: string, context = '') {
  const raw = name.trim()
  const scope = context || raw
  const time = period(scope) || period(raw)
  const week = scope.includes('周末') ? '周末' : scope.includes('节假日') ? '节假日' : ''
  if (lift.test(raw) && ['秒', '分钟', '小时'].includes(unit)) {
    const what = raw
      .replace(/^.*(?:中介说|中介称|销售说|听说|据说|传闻|朋友说)/, '')
      .replace(lift, '')
      .replace(
        /(?:工作日|周末|节假日|早晚高峰|早高峰|晚高峰|高峰期|非高峰|高峰|平峰|夜间|夜晚|晚上|深夜|夜里|早上|清晨|上午|下午|傍晚|平均|实测)/g,
        '',
      )
    return week + time + what + (scope.includes('平均') ? '平均' : '') + '电梯等候'
  }
  if (unit === 'dB' && /噪音|噪声|分贝/.test(raw)) {
    const windows = scope.match(/关窗|开窗|闭窗/)?.[0]?.replace('闭窗', '关窗') || ''
    const place = scope.match(/卧室|客厅|阳台|室外|路边|楼下|临街|主卧|次卧|书房/)?.[0] || ''
    const rest = raw.replace(
      /(?:工作日|周末|节假日|夜间|深夜|晚上|夜里|夜晚|早上|清晨|上午|下午|傍晚|关窗|开窗|闭窗|卧室|客厅|阳台|室外|路边|楼下|临街|主卧|次卧|书房|分贝|噪声|噪音|平均|实测)/g,
      '',
    )
    return week + time + windows + place + rest + (scope.includes('平均') ? '平均' : '') + '噪声'
  }
  if (/^到/.test(raw) && ['分钟', '小时', '秒'].includes(unit)) {
    const how =
      scope
        .match(transit)?.[0]
        ?.replace(/开车|驾车/, '自驾')
        .replace('骑车', '骑行')
        .replace('走路', '步行') ?? ''
    return week + time + how + raw
  }
  return raw
}
export function dateInText(s: string) {
  const matched = Array.from(
    s.matchAll(/(?:^|[^\d])((?:19|20)\d\d)[年/.－-](\d{1,2})[月/.－-](\d{1,2})(?!\d)/g),
  )
  if (!matched.length) return ''
  const dates = new Set(matched.map(m => m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0')))
  if (dates.size !== 1) return null
  const t = [...dates][0]
  const date = new Date(t)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === t ? t : null
}
// Only labels generated from actual destination measurements can back a family route.
// A single destination may have multiple time periods and transport modes.
export function routePlace(label: string) {
  const m = label.match(
    /^(?:周末|节假日)?(?:早晚高峰|早高峰|晚高峰|高峰期|非高峰|高峰|平峰|夜间|深夜|早上|清晨|上午|下午|傍晚)?(?:自驾|骑行|步行|公交车?|地铁)?到([\p{L}\d·]{2,28})$/u,
  )
  return m?.[1] ?? ''
}
