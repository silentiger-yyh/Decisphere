import { recordCells } from '../../core/record.ts'
import { newEntity, exactKeys } from '../../core/model.ts'
import type { Evidence, Entity, State, Claim } from '../../core/model.ts'
import { listingScope, availabilityConcern } from './subject.ts'
import { observe } from './observe.ts'

// Domain adapter for clearly labelled offer forms. It never learns a stable
// property identity from a price, caption, photograph or measurement.
const parentLabel = /^(?:所属|所在)?(?:小区|社区|楼盘)(?:名称|名)?$/
const amountLabel = /^(?:挂牌(?:价|价格|总价)?|售价|总价|报价|开价|要价)$/
const dimension = /^(?:建筑面积|建面|面积|户型|房型|卧室数量|独立卧室数量)$/
const unsafe =
  /估价|估算|预测|计划|目标|需求|预算|要求|参考价|相比|听说|传闻|或为|可能|示例|模拟|汇总|多条|另一|暂无|有误|未核实|待核|不详|同上|待售|已租|出租|降价前|原价|历史记录|上次|过期|样板|免责声明|无效|已失效|取消|不确定|未定|约为|大约|虚构示例/
// A missing value is local to its field. It must not stand in for a
// subject, an amount or a status. Free text (including denials) and
// partially specified values still pass through the full safety checks.
const emptyValue =
  /^(?:暂无(?:数据|信息|资料)?|不详|未提供|未填(?:写)?|未知|无数据|无资料|未公开|待定|未录入|[-—–]{1,3}|N\/A)$/iu
const critical =
  /状态|有效|时间|日期|发布时间|发布|在售|可售|挂牌|标识|编号|地址|门牌|楼栋|房号|单元|产权|纠纷|备注|说明|来源|验证|核验|下架|风险/
const nameKey = (v: string) => v.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
export function recordOwners(state: State) {
  const named = new Map<string, Entity[]>()
  const stored = new Map<string, Entity>()
  const index = (e: Entity) => {
    if (e.kind === '房源' && e.listingDoc) stored.set(e.listingDoc, e)
    if (e.kind !== '小区') return
    for (const n of new Set([e.name, ...e.aliases].map(nameKey))) {
      if (!named.has(n)) named.set(n, [])
      named.get(n)!.push(e)
    }
  }
  for (const e of state.entities) index(e)
  const created: Entity[] = []
  const read = (d: Evidence): Evidence | undefined => {
    if (
      d.nature !== '事实' ||
      d.inactiveAt ||
      d.check === '已否定' ||
      d.edges.length ||
      d.claims.length ||
      d.targets.length
    )
      return
    const form = recordCells(d.text)
    if (!form || availabilityConcern(d.text)) return
    if (
      form.some(
        c =>
          (parentLabel.test(c.label) || amountLabel.test(c.label) || critical.test(c.label)) &&
          emptyValue.test(c.value),
      )
    )
      return
    if (form.some(c => unsafe.test(c.label) || (!emptyValue.test(c.value) && unsafe.test(c.value)))) return
    const parents = form.filter(c => parentLabel.test(c.label))
    const amounts = form.filter(c => amountLabel.test(c.label))
    if (parents.length !== 1 || amounts.length !== 1 || !form.some(c => dimension.test(c.label))) return
    const price = amounts[0]
    if (!/^\d+(?:\.\d+)?\s*(?:万(?:元)?|元)$/.test(price.value)) return
    if (
      price.label === '总价' &&
      d.channel !== '房源平台' &&
      !form.some(c => /^(?:房源编号|挂牌编号|挂牌日期)$/.test(c.label))
    )
      return
    if (
      form.some(c =>
        /(?:房号|门牌|楼栋|单元号|栋号|幢号|物业地址)|其他|附近小区|相邻|历史|成交|原挂牌|意向|范围|同类|均价|月租|预计|税费|合计|总成本/.test(
          c.label,
        ),
      )
    )
      return
    const title = parents[0].value
    if (
      !/^[\p{L}\d· -]{2,48}(?:[（(][\p{L}\d· -]{1,36}[）)])?$/u.test(title) ||
      !/\p{L}{2}/u.test(title) ||
      /未知|某某|不明|未填|待定|此处|这个|该小区|小区名|另一个|以及|或者|(?:\d+)(?:楼|栋|室)/.test(title)
    )
      return
    const matches = named.get(nameKey(title)) ?? []
    if (matches.length > 1) return
    const parent = matches[0] ?? { ...newEntity(title, '小区'), generated: true }
    if (listingScope(d, d.text, parent, [], 1)) return
    const prior = stored.get(d.id)
    if (prior && prior.parent !== parent.id) return
    const offer = prior ?? {
      ...newEntity(parent.name.slice(0, 170) + ' · 房号待核 ' + d.id.slice(-5), '房源', parent.id),
      generated: true,
      listingDoc: d.id,
      note: '只代表这份资料明确描述的单条记录。房号、在售状态与发布日期仍需核实。',
    }
    const claims: Claim[] = []
    let cash = false,
      size = false
    for (const c of form) {
      if (parentLabel.test(c.label) || emptyValue.test(c.value)) continue
      // Read each cell independently. No field can borrow units, an amount
      // or an area qualifier from its neighbor or from a model's summary.
      const parsed = observe(c.quote, offer, state.profile.metrics, d.source)
      const observations = parsed.filter(
        r =>
          r.value > 0 &&
          !r.condition &&
          !r.personal &&
          !r.outdated &&
          (!r.nature || r.nature === '事实') &&
          c.quote.includes(r.quote),
      )
      for (const r of observations) {
        const money =
          c === price &&
          r.unit === '万' &&
          Number(price.value.match(/^\d+(?:\.\d+)?/)![0]) ===
            r.value * (price.value.includes('万') ? 1 : 10000)
        if (
          !money &&
          !exactKeys.includes(r.key) &&
          !(r.unit.includes('/') && /^(?:单价|单位价格|每平米价格)$/.test(c.label))
        )
          continue
        if ((r.key === 'quote' || r.key === 'cost' || r.key === 'sold') && !money) continue
        if (claims.some(a => a.key === r.key)) return
        claims.push({ ...r, quote: c.quote, check: '待核实', extraction: '原句' })
        if (money) cash = true
        if (
          dimension.test(c.label) &&
          ['area', 'unspecifiedArea', 'layoutRooms', 'bed', 'bedrooms'].includes(r.key)
        )
          size = true
      }
    }
    if (!cash || !size) return
    if (!matches.length) {
      index(parent)
      created.push(parent)
    }
    if (!prior) {
      index(offer)
      created.push(offer)
    }
    return { ...d, claims, targets: [parent.id, offer.id] }
  }
  return { read, created }
}
