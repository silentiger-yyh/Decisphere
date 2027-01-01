// The count on a floor plan, the number of current bedrooms and the number
// of usable independent bedrooms are different propositions about a home.
const fields = {
  layoutRooms: ['标称户型', '室'],
  possibleRooms: ['可改造后户型', '室'],
  bedrooms: ['现有卧室总数', '室'],
  bed: ['独立卧室数量', '室'],
  builtYear: ['建成年份', '年'],
  handoverYear: ['交付年份', '年'],
  buildingAge: ['资料所述房龄', '年'],
  insideArea: ['套内面积', '㎡'],
  unspecifiedArea: ['面积（口径待核）', '㎡'],
} as const
export type HousingKey = keyof typeof fields
export const housingField = (key: HousingKey) => ({ key, label: fields[key][0], unit: fields[key][1] })
export const countKeys = ['layoutRooms', 'possibleRooms', 'bedrooms', 'bed']
// Apply the same input rules before a hypothetical comparison and an actual
// observation. Negative slack can be meaningful, so do not infer sign from the unit.
export function readingProblem(field: { key: string; label: string; commute?: boolean }, value: number) {
  const { key, label } = field
  const positive = ['cost', 'quote', 'sold', 'area', 'insideArea', 'unspecifiedArea'].includes(key)
  if (countKeys.includes(key) && (!Number.isInteger(value) || value < 0)) return '卧室数量应为非负整数'
  if (
    value < 0 &&
    (positive ||
      field.commute ||
      ['noise', 'light', 'park', 'fee', 'buildingAge'].includes(key) ||
      /绕行增时|中断时长/.test(label))
  )
    return '「' + label + '」不能为负'
  if (positive && value === 0) return '「' + label + '」应大于 0'
  return ''
}
export const timeKeys = ['builtYear', 'handoverYear', 'buildingAge']
export const descriptiveOnly = ['layoutRooms', 'possibleRooms', 'bedrooms', 'unspecifiedArea', ...timeKeys]
export function namedHousingField(raw: string) {
  const label = raw.replace(/\s/g, '')
  if (
    /^(?:(?:平台|广告|网页|中介|页面|登记|标注|所列|标称|标示|宣传|原始|当前|实际|资料|记录|标明|标记|显示|网站|户型)(?:的)?)*(?:房型|户型|房间数|居室数|户型室数|几室)$/.test(
      label,
    )
  )
    return housingField('layoutRooms')
  if (/^(?:实际|现有)?卧室(?:数量|总数|间数|个数|数)?$/.test(label)) return housingField('bedrooms')
  if (/^(?:独立卧室|可用独立卧室)(?:数量|数|个数|间数)?$/.test(label)) return housingField('bed')
  if (
    /^(?:标注|标示|所列|显示|登记|资料所述|页面|预计|楼栋|原始|实际)*(建成|竣工)(年份|年代|年|时间)$/.test(
      label,
    )
  )
    return housingField('builtYear')
  if (
    /^(?:标注|标示|所列|显示|登记|资料所述|页面|预计|楼栋|原始|实际)*(交房|交付)(年份|年代|年|时间)$/.test(
      label,
    )
  )
    return housingField('handoverYear')
  if (/^房龄$/.test(label)) return housingField('buildingAge')
  if (/^套内(?:建筑)?面积$|^套内$/.test(label)) return housingField('insideArea')
  if (label === '面积') return housingField('unspecifiedArea')
  const key = (Object.keys(fields) as HousingKey[]).find(k => fields[k][0] === label)
  return key ? housingField(key) : undefined
}
const digits: Record<string, string> = {
  零: '0',
  一: '1',
  二: '2',
  两: '2',
  三: '3',
  四: '4',
  五: '5',
  六: '6',
  七: '7',
  八: '8',
  九: '9',
}
const normalized = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(
      /[零一二两三四五六七八九](?=(?:个|间|套)?(?:独立|可用|卧房|卧室|卧|室|房|居|年))/g,
      x => digits[x],
    )
const projected =
  /改造设想|改造方案|隔成|拟建|可改|能改|改成|改为|改出|改造后|有望|可以做|可做|预留|拟改|可变|改建后|计划|如将|将来|预计|可隔|可以改|以后|若改/
const uncertain =
  /设想|并无|假设|若有|预计有|并非|不是|没有|不足|超过|至少|至多|不少于|以下|以上|不到|传闻|左右|大约|约\d|[<>≈≤≥]|不确定|未必|需要|要求|预算|想要|目标|希望|原本|原来|原为|曾经|号称|尚未|(?:\d)(?:室|房|卧室|年)?[~～至到–—-]\d/
export function homeFacts(raw: string) {
  const t = normalized(raw)
  const found: { key: HousingKey; value: number }[] = []
  if (uncertain.test(t)) return found
  const add = (key: HousingKey, value: number) => {
    if (Number.isInteger(value) && value >= 0 && !found.some(x => x.key === key && x.value === value))
      found.push({ key, value })
  }
  for (const m of t.matchAll(
    /(?<![\d.+])(\d{1,2})(?:个|间)?((?:可用的?)?(?:独立的?)?卧室|独立卧房|卧房|卧(?!室)|室|房(?!龄|款|价|屋|号|产)|居(?:室)?)/g,
  )) {
    const value = Number(m[1])
    const prefix = t.slice(0, m.index)
    if (value > 18 || /第$|栋$|号楼$|单元$|楼层$/.test(prefix) || (/^(?:室|房|居)/.test(m[2]) && !value))
      continue
    const suffix = t.slice(m.index + m[0].length)
    if (/^号|^的?面积|^以上|^以下|^起|^左右|^单元|^楼/.test(suffix)) continue
    if (/卧室(?:数量|总数|间数|数)?(?:为|是|有|:|=)?$/.test(prefix)) continue
    if (/^(?:不实|为假|存疑|不可能|要改造|需改造|需改建|是规划|待确认|无法确定)/.test(suffix)) continue
    if (projected.test(prefix) || /^(?:改造后|改成的)/.test(suffix)) add('possibleRooms', value)
    else if (/独立/.test(m[2]) || (/卧/.test(m[2]) && /^(?:均|都)?(?:可)?独立(?!卫)/.test(suffix)))
      add('bed', value)
    else if (/卧/.test(m[2])) add('bedrooms', value)
    else add('layoutRooms', value)
  }
  for (const m of t.matchAll(
    /(独立卧室|现有卧室总数|实际卧室|卧室|房间数|户型)(?:数量|总数|间数|数)?(?:为|是|有|:|=)?(\d{1,2})(?![\d.+])(?:个|间|室)?(?=$|[厅卫])/g,
  )) {
    if (+m[2] > 18) continue
    add(
      projected.test(t)
        ? 'possibleRooms'
        : m[1].includes('独立')
          ? 'bed'
          : m[1].includes('卧室')
            ? 'bedrooms'
            : 'layoutRooms',
      +m[2],
    )
  }
  if (!projected.test(t)) {
    for (const m of t.matchAll(
      /(?<!\d)((?:19|20)\d{2})年(?:\d{1,2}月)?(?:已|正式)?(建成|竣工|交房|交付)|(建成|竣工|交房|交付)(?:时间|年份|年代|年)?(?:于|是|为|:|=)?((?:19|20)\d{2})年?(?!\d)/g,
    ))
      add(/交/.test(m[2] || m[3]) ? 'handoverYear' : 'builtYear', Number(m[1] || m[4]))
    const age = t.match(/房龄(?:为|是|仅|:|=)?(\d{1,3}(?:\.\d+)?)年|(?<!\d)(\d{1,3})年房龄/)
    if (age && Number(age[1] || age[2]) <= 180)
      found.push({ key: 'buildingAge', value: Number(age[1] || age[2]) })
  }
  return found
}
export const excludesFees = (text: string) =>
  /不含(?:税|费|中介|佣金)|未含(?:税|费|中介|佣金)|(?:税|税费|中介费|服务费|佣金|费用)(?:尚需|需|要|须|将)?(?:另算|另付|另计|待加|自理|除外|需另|单独|另行)/.test(
    text.replace(/\s/g, ''),
  )
export function supportsRooms(quote: string, key: string, value: number) {
  return quote
    .split(/[，,。！!？?；;｜|\r\n、]/)
    .some(t => homeFacts(t).some(x => x.key === key && x.value === value))
}
