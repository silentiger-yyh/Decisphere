import { day, newDoc } from '../src/core/model.ts'

// Fictional. Deliberately no target IDs, declared relationships, measurements,
// derived indicators or search queries on the test items. Freeze before development.
const planted: Record<number, string> = {
  1461: '栖鹤里回家这段路，家人每周二 20:40 要推着婴儿车走槐序廊桥。',
  5871: '设施台账。槐序廊桥的唯一无障碍升降设施编号是 JT-907。',
  9526: '检修通知。JT-907 每周二 20:00 至 22:00 停用，楼梯照常开放。',
  2751: '每周五 08:30 从荻青新村出发，孩子必须到墨苔艺舍上课。',
  8109: '场馆换址。墨苔艺舍现已迁入白栎剧场东厅。',
  5360: '施工期间白栎剧场东厅每周三不对外开放。',
  3875: '沿街这间卧房凌晨还能清楚听见货运列车轰鸣，睡不安稳。',
  7583: '半夜铁路咣当响，把靠马路那屋的人吵醒好几回。',
  2093: '霜桐小院交房需持有岚集泊位凭条。',
  7347: '现场安排。岚集泊位改由溪岫支站统一负责。',
  4071: '日常巡查。'.repeat(180) + '补充公告。溪岫支站已撤销，业务转至新区中心。',
  4120: '检修通知。JT-9073 每周二 20:00 至 22:00 停用，楼梯照常开放。',
  3333: '青苔会所改名雁羽公馆，业主健身暂停。',
  6754: '青苔会所改名雁羽公馆，业主健身暂停。',
  9813: '仅家庭可见。岚集泊位卡须提前预约。内部联络 13900001111。',
  6269: '槐序廊桥有两处可以替代的直梯。（已作废）',
  6993: '溪岫支站早已恢复。（过期）',
}
export const expected = {
  timeOverlap: [1461, 5871, 9526],
  differentDay: [2751, 8109, 5360],
  paraphrase: [3875, 7583],
  tail: [2093, 7347, 4071],
  decoy: 4120,
  copies: [3333, 6754],
  local: 9813,
  invalid: [6269, 6993],
}
const topics = [
  '收纳设计',
  '楼道报修',
  '快递驿站',
  '坡道宽度',
  '宠物登记',
  '水压测试',
  '外窗材质',
  '垃圾清运',
  '快充车位',
  '周边商铺',
  '楼顶花园',
  '外卖配送',
  '燃气开户',
  '保洁巡查',
  '厨房照明',
  '智能门锁',
  '管线布局',
  '周末市集',
  '交付清单',
  '车库采光',
  '屋顶保温',
  '儿童游乐',
  '绿化养护',
  '室内层高',
  '临街商店',
  '喷淋装置',
  '公区装修',
  '走访情况',
  '阳台朝向',
  '空调机位',
]
const contexts = [
  '已咨询物业',
  '邻居介绍',
  '暂时不确定',
  '需要复查',
  '与宣传一致',
  '每月复查',
  '候选记录',
  '随手记下',
  '今年有调整',
  '下次再来',
]
export function docId(i: number) {
  return 'syn' + String(i).padStart(5, '0')
}
export function records() {
  return Array.from({ length: 10000 }, (_, i) => {
    const id = docId(i)
    const tag = topics[(i * 17) % topics.length]
    const place = '街坊' + (11 + (i % 91)) + '号，' + (1 + (Math.floor(i / 100) % 19)) + '单元。'
    const text =
      planted[i] || place + tag + '，' + contexts[Math.floor(i / 31) % 10] + '。档案 ' + (320001 + i) + '。'
    return newDoc({
      id,
      title: '收集 ' + (i + 1),
      origin: '原件' + id,
      text,
      date: day(-7),
      addedAt: 1780100000000 + i,
      localOnly: i === 9813,
      inactiveAt: i === 6269 ? 1780100000000 : undefined,
      until: i === 6993 ? day(-1 - 1) : '',
    })
  })
}
