import { frequencies, ambiguousCount } from './frequency.ts'
import { seriesMember, statementAt } from '../../core/statement.ts'
import { qualifiedName, period } from '../../core/meaning.ts'
import { fieldFor, measurements, normUnit } from '../../core/extract.ts'
import { makeClaim, exactKeys } from '../../core/model.ts'
import { median } from '../../core/mining.ts'
import { timeKeys } from '../../core/housing.ts'
import type { Metric, Entity, Claim } from '../../core/model.ts'

const uncertain =
  /听说|传闻|估计|有望|预计|计划|明年|如果|开通后|可能|未来|不是|之前|曾经|待定|大约|不到|临时|号称|宣传/
const multi = /((?:\d+(?:\.\d+)?\s*[、,，/]\s*){2,12}\d+(?:\.\d+)?)\s*(分钟|秒|分贝|小时|米|天|次|元|℃|%)/g
const duration = (u: string) => ['分钟', '小时', '秒'].includes(u)

function route(t: string, unit: string) {
  if (!duration(unit)) return ''
  if (/(?:晚班|夜班|夜间|深夜|夜里)/.test(t) && /站/.test(t) && /门厅|楼前|单元门|楼下/.test(t)) {
    const clock = t.match(/(?:[01]?\d|2[0-3])[:：]\d\d/)
    return (clock ? clock[0].replace('：', ':') + ' ' : '') + '夜间站口到楼下'
  }
  const dest = t.match(
    /(?:到|去|至)([\p{L}\d·]{2,16}?)(?:[,，。；：: ]|依次|三次|分别|耗时|上班|通勤|用时|$)/u,
  )?.[1]
  if (
    dest &&
    !/^\d|^(?:[一二三四五六七八九十]期|住处|门厅|最近|各自|普通|地铁站)|门厅|需要|用了/.test(dest)
  )
    return '到' + dest
  return ''
}

function familyField(label: string, unit: string, ms: Metric[], context = '') {
  const raw = label
  const match = ms.filter(
    m =>
      m.commute && [m.place, '到' + m.place, m.member + '到' + m.place, m.member + '通勤'].includes(label),
  )
  const name = qualifiedName(raw, unit, context)
  const scoped = match.filter(m => m.routeLabel === name)
  if (scoped.length === 1 && scoped[0].unit === unit) return scoped[0]
  if (match.length > 1) return
  const usable = ms.filter(m => !m.routeLabel || m.routeLabel === name)
  const f = fieldFor(name, unit, usable)
  if (f.unit !== unit) return
  return f
}

function repeated(sentence: string, ms: Metric[], target: Entity, source: string) {
  const results: Claim[] = []
  for (const x of sentence.matchAll(multi)) {
    const prefix = sentence.slice(0, x.index)
    const values = x[1].split(/[、,，/]\s*/).map(Number)
    if (values.some(v => v > 1e8) || uncertain.test(prefix) || sentence.length > 960) continue
    if (
      /(?:依次|分别|各自)/.test(prefix) &&
      !/(?:[一二三四五六七八九十\d]+次|重复测|连续测|抽测)/.test(prefix + ' ' + source)
    )
      continue
    const unit = normUnit(x[2])
    const tail = prefix.replace(
      /(?:均为|三次|实测|分别为?|依次为?|测量|记录|测得|各为|结果|是|为|共|[,，:：\s])+$/g,
      '',
    )
    const label =
      route(prefix, unit) ||
      tail
        .match(/(?:^|[，,:：\s]|\d)([\p{L}]{2,15})$/u)?.[1]
        ?.replace(/^(?:早晚|普通|今天|我家|本次|实测|三次|工作日|周末|早高峰的?|本周|测得)+/g, '') ||
      ''
    if (
      !label ||
      /^(?:分钟|早上|上午|下午|晚上|夜里|平均|结果|测试|分别|依次|观察|数据|轨道|三回|耗时|时间|总计|小时|用时|正常|门厅|平均值)$/.test(
        label,
      )
    )
      continue
    const fromSource =
      label.startsWith('到') &&
      !period(prefix) &&
      !period(sentence) &&
      period(source) &&
      /计时|通勤|实测|往返|行程/.test(source)
    const field = familyField(label, unit, ms, prefix + (fromSource ? period(source) : ''))
    if (!field) continue
    results.push(
      makeClaim(target.id, field, median(values), {
        extraction: '中位数',
        samples: values,
        scopeFrom: fromSource ? source : undefined,
        quote: sentence.trim(),
        check: '待核实',
        tree:
          target.kind === '楼栋' && /门厅|单元门|楼下|楼前/.test(sentence) && label.includes('站口到楼下'),
      }),
    )
  }
  return results
}

// A label is learned from the noun phrase on the left. Only measurement form and units
// are normalized here. No catalog of allowed decision dimensions is required.
function conceptLabel(t: string, unit: string, subject: Entity) {
  let name = t.replace(/^(?:\s|[:：、,，。])+/, '').replace(/[\s:：=为是约达了]+$/g, '')
  const last = subject.name.split(/\s+/).at(-1)!
  if (name.includes(subject.name)) name = name.split(subject.name).at(-1)!
  if (last.length >= 3 && name.includes(last)) name = name.split(last).at(-1)!
  name = name
    .replace(/^.*(?:实测|测得|日均|实际|记录|工作日|目前|本周|当天|这次|大概是|这里的)/, '')
    .trim()
    .replace(/^的/, '')
  if (duration(unit)) {
    const dest = route(name, unit)
    if (dest) name = dest
    else if (/等候电梯|等电梯|候梯|电梯等候|等待电梯|电梯等待/.test(name)) name = qualifiedName(name, unit)
    else
      name = name
        .replace(/(?:等候时间|等待时间)$/, '等待')
        .replace(/(?:所需时间|所花时间|花费时间|用时|时长|耗时|时间)$/, '')
  }
  if (
    name.length < 2 ||
    name.length > 18 ||
    /^(?:用了|要走|大约|总计|分别|步行|停车|耗时|用时|等待|测试|共计|单程步行|另外|普通|约为|最近|三次|中位数|平均|花了|小计|金额|数值|时间|距离|只有|需要|新增|减少|步行约|距离约)$/.test(
      name,
    )
  )
    return ''
  if (
    /栋|号楼|门厅|已经|昨天|仍然|时间为|日期|编号|电话|截屏|昨天|去年|开业|物业说|从|待核|楼盘|这里|房号|第.{0,3}期|资料|说明|左右|大约|没有|[，,、\n。！？；;]|不到|不少于|不超过|约$/.test(
      name,
    )
  )
    return ''
  return name
}

export function observe(text: string, target: Entity, metrics: Metric[], source = '') {
  const output: Claim[] = []
  let sentence = '',
    cursor = 0,
    start = 0
  const offsets = new Map<string, number>()
  const add = (c: Claim) => {
    const token = JSON.stringify([c.quote, c.key, c.value])
    const pos = sentence.indexOf(c.quote, offsets.get(token) ?? 0)
    if (pos < 0) return
    offsets.set(token, pos + c.quote.length)
    if (!c.samples && !c.frequency && seriesMember(text, c.quote, c.value, start + pos)) return
    const scope = statementAt(text, c.quote, c.value, start + pos)
    if (!scope || scope.observed === null || scope.negative) return
    if (scope.observed) c.observedOn = scope.observed
    if (scope.report) c.nature = '传闻'
    else if (scope.forecast) c.nature = '推断'
    if (
      !c.quote ||
      c.quote.length > 1000 ||
      !text.includes(c.quote) ||
      c.value < 0 ||
      c.value > 1e10 ||
      output.length >= 250
    )
      return
    if (exactKeys.includes(c.key) && target.kind !== '房源') return
    if (
      !output.some(
        v =>
          v.target === c.target &&
          v.key === c.key &&
          v.value === c.value &&
          v.quote === c.quote &&
          v.observedOn === c.observedOn &&
          v.nature === c.nature,
      )
    )
      output.push(c)
  }
  for (const part of text.split(/[。\n;；！？!?]/)) {
    sentence = part
    start = cursor
    cursor += part.length + 1
    offsets.clear()
    if (sentence.length > 12000 || !/[0-9一二三四五六七八九]/.test(sentence)) continue
    const { claims, remainder } = frequencies(sentence, target.id, metrics)
    claims.forEach(add)
    const series = repeated(remainder, metrics, target, source)
    series.forEach(add)
    const single = remainder.replace(multi, '，')
    for (const c of measurements(single, metrics, target.id)) {
      if (
        ambiguousCount(c.label, c.unit) ||
        uncertain.test(c.quote) ||
        !sentence.includes(c.quote) ||
        !c.unit ||
        (c.unit === '年' && !timeKeys.includes(c.key)) ||
        c.unit === '月'
      )
        continue
      const known = metrics.find(m => m.key === c.key && m.commute)
      if (known) {
        const label = '到' + known.place
        const fromSource = !period(c.quote) && period(source) && /计时|通勤|实测|往返|行程/.test(source)
        const context = c.quote + (fromSource ? period(source) : '')
        const qualified = qualifiedName(label, c.unit, context)
        if (known.routeLabel || metrics.some(m => m.routeLabel === qualified)) {
          const field = familyField(label, c.unit, metrics, context)
          if (!field) continue
          c.key = field.key
          c.label = field.label
          if (fromSource) c.scopeFrom = source
        }
      } else if (c.key === 'noise' || c.key.startsWith('field_')) {
        const name = conceptLabel(c.label, c.unit, target)
        if (
          !name ||
          (c.unit === '万' &&
            !/费|支出|预算|价格|总价|房款|装修|维修|首付|租金|改造|成本|佣金|税款|补贴|贷款|金额|定金/.test(
              name,
            ))
        )
          continue
        const field = familyField(name, c.unit, metrics, c.quote)
        if (!field) continue
        c.key = field.key
        c.label = field.label
      }
      if (
        (c.key === 'bed' && c.value > 12) ||
        (['area', 'sold', 'cost', 'quote'].includes(c.key) && c.value === 0)
      )
        continue
      // Never impute a missing unit to monetary text from a preset field.
      if (c.unit === '万' && !/万|元/.test(c.quote)) continue
      if (c.unit === '分钟' && !/分钟|小时|min/i.test(c.quote)) continue
      add({ ...c, check: '待核实', extraction: '原句' })
    }
    // New units written explicitly with a field label. Unknown units are separate series.
    for (const m of single.matchAll(
      /(?:^|[，,、])\s*([\p{L}]{2,18})\s*[：:=]\s*(\d+(?:\.\d+)?)\s*([A-Za-z\u4e00-\u9fa5℃%‰²³/]{1,10})(?=\s*(?:$|[,，、]))/gu,
    )) {
      const unit = normUnit(m[3]),
        name = conceptLabel(m[1], unit, target)
      if (
        !name ||
        uncertain.test(m[0]) ||
        /年|月|日|室|户|房|元|^万|平/.test(unit) ||
        output.some(c => c.quote && m[0].includes(c.quote))
      )
        continue
      const field = familyField(name, unit, metrics, m[0])
      if (field)
        add(
          makeClaim(target.id, field, Number(m[2]), {
            extraction: '原句',
            quote: m[0].replace(/^[，,、]/, '').trim(),
            check: '待核实',
          }),
        )
    }
  }
  return output
}
