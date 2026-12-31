import { day, newDoc, apply, asState, toItems } from './model.ts'
import { example } from './demo.ts'

// All records, organizations and schedules in this teaching workspace are invented.
// Like imported unstructured material, the added notes have no targets, edges,
// measurements, model annotations or labels. The discovery code never sees a key.
export function discoveryExample() {
  const { first, changes } = example()
  const s = asState(changes.reduce((all, c) => apply(all, c), first))
  s.profile.title = '万条资料 · 江城安家'
  const stories: Record<number, [string, string, string]> = {
    1603: ['家人的回家路线', '家庭笔记', '搬到竹笛湾的话，家人每周二 20:40 会推着婴儿车从桐汀连廊回家。'],
    6832: ['连廊设施清单', '物业公示', '桐汀连廊的唯一无障碍直梯，设备编号为 LN-628。'],
    9571: ['夜间设备维护', '维保通知', '设备 LN-628 每周二 20:00 至 22:00 停用检修，楼梯正常开放。'],
    8251: [
      '另一台设备的维护安排',
      '维保通知',
      '设备 LN-6280 每周二 20:00 至 22:00 停用检修，楼梯正常开放。',
    ],
    1195: ['周五兴趣班', '家庭日历', '孩子每周五 16:10 必须到空青画室。'],
    4377: ['搬迁公告', '机构通知', '空青画室已迁入棠泽文化馆，原址暂停接待。'],
    7764: ['展馆开放时间', '场馆公告', '棠泽文化馆每周三闭馆，其他时间照常开放。'],
    2674: ['卧室体验', '现场笔记', '这间卧房凌晨还能听清货运列车轰鸣，睡不安稳。'],
    3186: ['附近住户回访', '住户描述', '半夜铁路咣当响，把靠马路那屋的人吵醒好几回。'],
    9088: ['接车替代方案', '家庭笔记', '桐汀连廊的备用接送点暴雨时能否停车，想请家人核对。'],
  }
  const topics = [
    '室内收纳',
    '地板保养',
    '车位尺寸',
    '雨水花园',
    '燃气开户',
    '庭院灯具',
    '周边商店',
    '访客登记',
    '宠物登记',
    '单元信箱',
    '装修样板',
    '楼层导视',
    '购房清单',
    '门口保洁',
    '厨房布局',
    '家电尺寸',
    '市集摊位',
    '走廊绿化',
    '车位管理',
    '房间采光',
    '电表位置',
    '消防巡查',
    '活动中心',
    '小区路牌',
    '自行车架',
    '水压测试',
    '快递服务',
    '维修记录',
    '入户玄关',
    '绿地养护',
    '垃圾清运',
  ]
  const endings = [
    '看了照片',
    '还要问下邻居',
    '准备复看',
    '待现场确认',
    '需要拿到原件',
    '已到现场',
    '尚未确定',
    '下次补充',
    '记下作为参考',
    '物业答复收到',
  ]
  const size = 10000 - s.docs.length
  for (let i = 0; i < size; i++) {
    const seq = String(i + 1).padStart(4, '0')
    const topic = topics[i % topics.length]
    const [title, source, text] = stories[i] ?? [
      topic + ' · ' + seq,
      '街坊随记',
      '片区 ' +
        (100 + (i % 93)) +
        ' 附近，' +
        (1 + (i % 15)) +
        ' 单元。' +
        topic +
        '，' +
        endings[Math.floor(i / 19) % 10] +
        '。记录 ' +
        (250001 + i) +
        '。',
    ]
    s.docs.push(newDoc({ title, source, text, origin: '虚构档案-' + seq, date: day(-(i % 60)) }))
  }
  return toItems(s)
}
