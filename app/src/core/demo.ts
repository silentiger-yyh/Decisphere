import {
  commute,
  day,
  makeClaim,
  makeMetric,
  makeProfile,
  newDoc,
  newEntity,
  scenarioFor,
} from './model.ts'
import type { Change, Edge, Entity, Evidence, Item, Metric } from './model.ts'
import { derivedKey } from './extract.ts'

// Entirely fictional. Coordinates illustrate relative positions around Wuhan only.
export function example() {
  const p = makeProfile('武汉市', '江城安家计划')
  p.goals =
    '两年内找到住得久的三居。两人分头上班，工作日早高峰都要实测。阿衡每周两次晚归，普通住户能独自进门很重要。周末希望步行逛公园。'
  const cost = p.metrics[0],
    bed = p.metrics[1],
    area = p.metrics[2],
    noise = p.metrics[3],
    park = p.metrics[4]
  Object.assign(cost, { weight: 25, ideal: 350, worst: 430, limit: 400 })
  bed.limit = 3
  area.weight = 10
  noise.weight = 10
  park.weight = 5
  p.metrics.find(m => m.key === 'light')!.weight = 0
  const x = commute('小岑', '小舟巷工作室', 24, 45, {
    key: 'trip_x',
    point: { lon: 114.314, lat: 30.566 },
    ideal: 20,
    worst: 60,
  })
  x.desc = '普通工作日 07:40 从小区公共入口至工位，含步行、等车、换乘。三次取中位数。'
  const y = commute('阿衡', '砾园路实验室', 16, 50, {
    key: 'trip_y',
    point: { lon: 114.408, lat: 30.5 },
    ideal: 20,
    worst: 60,
  })
  y.desc = x.desc
  const late = makeMetric('night', '晚归步行', '分钟', 5, 25, 10, {
    limit: 15,
    maxAge: 120,
    latest: true,
    levels: ['楼栋', '房源'],
    desc: '晚班 22:35 出站，正常刷卡从站口步行到楼栋门厅，三次取中位数。',
  })
  p.metrics.splice(2, 0, x, y, late)
  const nodes: Entity[] = [],
    docs: Evidence[] = []
  const obj = (name: string, kind: Entity['kind'], lon: number, lat: number, parent?: Entity) => {
    const e = newEntity(name, kind, parent?.id)
    e.point = { lon, lat }
    nodes.push(e)
    return e
  }
  const south = obj('南汀片区', '板块', 114.346, 30.516)
  const north = obj('沙岸片区', '板块', 114.336, 30.552)
  const east = obj('东岚片区', '板块', 114.393, 30.527)
  const station = obj('筝浦站', '交通', 114.353, 30.517)
  const railway = obj('湖岸支线', '规划', 114.371, 30.543)
  const road = obj('石桥高架', '道路', 114.338, 30.54)
  const garden = obj('南汀滨水公园', '配套', 114.354, 30.505)
  const gate = obj('东门延时开放', '规划', 114.334, 30.549)
  const lift = { key: derivedKey('电梯等候', '秒'), label: '电梯等候', unit: '秒' }
  function add(
    title: string,
    text: string,
    src: string,
    targets: Entity[],
    delta: number,
    extra: Partial<Evidence> = {},
  ) {
    const d = newDoc({
      title,
      text,
      source: src,
      channel: '实地考察',
      date: day(delta),
      addedAt: Date.now() + delta * 86400000 + docs.length * 4000,
      tags: ['虚构案例'],
      targets: targets.map(t => t.id),
      check: '已核实',
      ...extra,
    })
    docs.push(d)
    return d
  }
  const rel = (
    a: Entity,
    b: Entity,
    verb: string,
    polarity: Edge['polarity'] = '相关',
    note = '',
    condition = '',
  ): Edge => ({ from: a.id, to: b.id, verb, note, polarity, condition })
  const claim = (
    target: Entity,
    m: Pick<Metric, 'key' | 'label' | 'unit'>,
    v: number,
    tree = false,
    condition = '',
  ) => makeClaim(target.id, m, v, { tree, condition })
  const specs: [
    string,
    Entity,
    number,
    number,
    string,
    string,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ][] = [
    ['竹笛湾', south, 114.351, 30.513, '3', '601', 378, 3, 119, 32, 31, 10, 39, 7, 24, 371],
    ['栖砚庭', east, 114.39, 30.529, '5', '1103', 367, 3, 111, 39, 30, 13, 43, 10, 56, 360],
    ['汀石里', north, 114.331, 30.55, '7', '902', 358, 3, 123, 31, 42, 20, 48, 12, 42, 349],
    ['澄湖岸', east, 114.382, 30.537, '2', '1502', 412, 4, 136, 26, 31, 8, 36, 6, 19, 405],
    ['松引台', north, 114.347, 30.541, '6', '803', 355, 3, 125, 25, 34, 11, 40, 10, 71, 347],
    ['云栈里', south, 114.363, 30.504, '9', '1201', 384, 3, 114, 37, 30, 12, 42, 6, 41, 377],
  ]
  const homes: Entity[] = [],
    blocks: Entity[] = []
  for (const [
    i,
    [name, district, lon, lat, b, h, total, beds, sqm, t1, t2, night, db, walk, wait, asking],
  ] of specs.entries()) {
    const compound = obj(name, '小区', lon, lat, district),
      building = obj(name + ' ' + b + ' 栋', '楼栋', lon + 0.0018, lat + 0.0018, compound)
    const home = obj(name + ' · ' + h, '房源', lon + 0.0019, lat + 0.0019, building)
    homes.push(home)
    blocks.push(compound)
    if (!i) home.status = '重点关注'
    if (i === 5) home.status = '暂放'
    add(
      name + ' · 户型图与报价',
      b +
        ' 栋 ' +
        h +
        ' 室，建筑面积 ' +
        sqm +
        '㎡，' +
        beds +
        ' 室。页面标价 ' +
        asking +
        ' 万，另计税费与服务费。',
      '房源页留档',
      [home],
      -19,
      {
        channel: '房源平台',
        claims: [
          claim(home, area, sqm),
          claim(home, bed, beds),
          claim(home, p.metrics.find(m => m.key === 'quote')!, asking),
        ],
      },
    )
    add(
      name + ' · 费用清单',
      h + ' 室，按本次书面报价，加上税费和必要服务费，一次购置总成本为 ' + total + ' 万。',
      '费用清单 ' + h,
      [home],
      -12,
      { channel: '公开文件', claims: [claim(home, cost, total)], tags: ['虚构案例', '费用'] },
    )
    const morning = add(
      name + ' · 两人早高峰实测',
      '普通工作日 07:40 从小区公共入口出发，含步行与换乘。到小舟巷工作室 ' +
        [t1 - 2, t1 + 3, t1].join('、') +
        ' 分钟，到砾园路实验室 ' +
        [t2, t2 + 2, t2 - 1].join('、') +
        ' 分钟。取中位数，统一按小区入口口径比较。',
      '家庭路线表 · ' + name,
      [compound],
      -9,
      { claims: [claim(compound, x, t1, true), claim(compound, y, t2, true)], tags: ['虚构案例', '通勤'] },
    )
    if (!i)
      add('群里转发的通勤实测', morning.text, '聊天转发', [compound], -7, {
        channel: '聊天记录',
        nature: '观点',
        check: '待核实',
        origin: '竹笛湾通勤原帖',
      })
    add(
      name + ' · 晚归路线',
      '晚班 22:35 从站口按普通住户路线步行至 ' +
        b +
        ' 栋门厅，三次 ' +
        [night - 1, night + 1, night].join('、') +
        ' 分钟。' +
        (i === 2 ? '东门 22:00 已关闭，只能走南门。' : ''),
      '晚班实测 · ' + name,
      [building],
      -8,
      {
        claims: [claim(building, late, night, true)],
        tags: ['虚构案例', '晚归'],
        edges: i === 0 ? [rel(station, building, '晚归路线', '利好', '经西门到门厅')] : [],
      },
    )
    add(
      name + ' · 关窗复测与等梯',
      '工作日 22:50 在 ' + h + ' 室卧室关窗测得 ' + db + ' dB。早上 7:35 等电梯 ' + wait + ' 秒。',
      '现场记录 · ' + b + ' 栋',
      [home],
      -6,
      { claims: [claim(home, noise, db), claim(home, lift, wait)], tags: ['虚构案例', '生活体验'] },
    )
    add(
      name + ' · 公园入口',
      '从小区公共入口到最近的公园开放入口实走 ' + walk + ' 分钟。',
      '周末步行记录 · ' + name,
      [compound],
      -5,
      {
        claims: [claim(compound, park, walk, true)],
        edges: district === south ? [rel(compound, garden, '步行可达', '利好', walk + ' 分钟')] : [],
      },
    )
    if (i === 2 || i === 4) {
      add(
        name + ' · 高架与楼栋相对位置',
        '靠高架一侧车流明显。声音能否传入卧室，需要按具体房间再测。',
        '位置踏勘 · ' + name,
        [compound, road],
        -5,
        { edges: [rel(road, compound, '邻近', '风险', '仅提示复测，不直接扣噪声分')], nature: '体验' },
      )
    }
    if (i === 1 || i === 2)
      add(
        name + ' · 支线接驳测算',
        '若湖岸支线按假设走向开通，至砾园路实验室单程或需 ' + (t2 - 10) + ' 分钟。只用于比较情景。',
        '家庭假设 · ' + name,
        [compound, railway],
        -4,
        {
          nature: '推断',
          claims: [claim(compound, y, t2 - 10, true, railway.id)],
          edges: [rel(railway, compound, '潜在接驳', '利好', '假设少 10 分钟', railway.id)],
        },
      )
  }
  for (const [district, n, a, b] of [
    [north, 9, 32, 44],
    [south, 8, 36, 34],
    [east, 11, 41, 28],
  ] as const) {
    add(
      district.name + ' · 代表点实测',
      '板块代表点去公园 ' + n + ' 分钟，至两处工作地点分别为 ' + a + '、' + b + ' 分钟。只用于板块初筛。',
      '代表点路线记录',
      [district],
      -7,
      { claims: [claim(district, park, n), claim(district, x, a), claim(district, y, b)] },
    )
  }
  add(
    '汀石里 · 东门晚归推演',
    '仅假设东门开放到 23:00 且允许住户独自通行，晚归步行预计 7 分钟。尚未兑现。',
    '步行路径推算',
    [homes[2], gate],
    -4,
    {
      nature: '推断',
      claims: [claim(homes[2], late, 7, false, gate.id)],
      edges: [rel(gate, homes[2], '改变晚归路线', '利好', '需确认普通门禁通行', gate.id)],
    },
  )
  add('竹笛湾 · 早期要价', '当时按含税费口径，购置总成本估算 403 万。', '初次费用单', [homes[0]], -39, {
    channel: '房源平台',
    claims: [claim(homes[0], cost, 403)],
  })
  const recent = add(
    '松引台 · 费用口径待核对',
    '经纪人发来第二份表，含绑定车位报到 406 万。此前 355 万的清单未提车位，需确认是否必须购买。',
    '第二版成本明细',
    [homes[4]],
    -1,
    {
      channel: '聊天记录',
      check: '待核实',
      claims: [claim(homes[4], cost, 406)],
      tags: ['虚构案例', '费用', '需复核'],
    },
  )
  const plan = scenarioFor(p)
  plan.includePaused = false
  plan.name = '总预算增加 20 万'
  plan.metrics[0].limit = 420
  const nightPlan = scenarioFor(p)
  nightPlan.includePaused = false
  nightPlan.name = '东门延时开放'
  nightPlan.plans = [gate.id]
  const initial = docs.filter(
    d => d !== recent && !(d.targets.includes(homes[0].id) && d.title.includes('费用清单')),
  )
  const first: Item[] = [p, ...nodes, ...initial, plan, nightPlan]
  const changes: Change[] = [
    {
      title: '竹笛湾重新报价，含税费降至 378 万',
      put: docs.filter(d => !initial.includes(d) && d !== recent),
    },
    { title: '收到松引台第二份费用表，出现口径冲突', put: [recent] },
  ]
  return { first, changes }
}
