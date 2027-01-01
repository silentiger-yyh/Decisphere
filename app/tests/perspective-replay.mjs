// Synthetic development set. Used to diagnose duplicate templates. All rows have distinct descriptions, including decoys.
// Only the evaluator sees the annotated pairs. Unlabelled proposals are unjudged.
import assert from 'node:assert/strict'
import { classifyMeetings } from './retrieval-metrics.mts'
import { newDoc } from '../src/core/model.ts'
import { groupSources } from '../src/core/engine.ts'
import { collectSegments } from '../src/engines/cognition/discovery/corpus.ts'
import { roster } from '../src/engines/cognition/discovery/reading.ts'
import { concepts, recombine } from '../src/engines/cognition/discovery/recombine.ts'
import { comparePerspectives } from '../src/engines/cognition/discovery/perspectives.ts'
import { complementMatches } from '../src/engines/cognition/discovery/complements.ts'
import { nearest } from '../src/engines/memory/neighbors.ts'
import { CpuMatrix } from '../src/backend/adapters/matrix.ts'
import { BgeChinese } from '../src/backend/adapters/bge.ts'

const needs = [
  ['孩子午后练琴两小时', '居家演奏安排', '放学后练习乐器', '邻居休息时段和隔声要求'],
  ['我每天清晨六点带狗出门', '宠物清早外出需要', '带犬离开小区', '宠物出入口开放规则'],
  ['洗澡常常忽冷忽热', '淋浴热水稳定性', '晚间集中用水', '楼上高峰管网供水压力'],
  ['外婆每天清晨去做血透', '固定频次治疗的准时到达', '长者天亮前去医院', '门诊透析首班接送服务时间'],
  ['手办模型的涂装要在家里做', '室内喷漆活动', '制作模型上色时', '气味外排与通风条件'],
  ['阳台想种很多喜阳的植物', '盆栽需要足够光照', '家庭园艺', '冬天前排楼宇遮挡时长'],
  ['家里习惯从网上买冷冻食品', '生鲜到货保存需求', '快递到达时人不在家', '低温寄存与取件时限'],
  ['晚上要在家弹视频面试伴奏', '远程合奏对延时敏感', '在线表演期间', '上传网络抖动测试'],
]
const constraints = [
  ['物业通知午休期间禁止乐器发声', '午休静音规定', '中午十二点到两点', '哪些活动会违反噪声公约'],
  ['养犬住户只能从东门进出且七点才开', '携犬通道开放时间', '东侧专用通道', '早起遛宠是否受限'],
  ['住户晚饭后反映顶层水压很低', '用水高峰供水能力', '高楼层同时用水', '热水器启动所需最低压力'],
  ['肾病中心接驳车早班推迟', '治疗班车首发变化', '门诊首趟车延后', '早班患者能否按时到院'],
  ['北面排风口被封住了', '有机挥发物排出能力', '室内空气流动受阻', '有气味操作的室内换气'],
  ['新建大楼在冬至挡住了南向窗户', '冬季直射日光减少', '南窗前存在高层建筑', '绿植每日受光时长'],
  ['代收点停用冷藏柜', '包裹低温存储中断', '驿站设备撤除后', '易腐物品是否能及时领取'],
  ['光纤晚八点后上行丢包严重', '夜间视频数据传输质量', '晚间网络繁忙时段', '实时音视频能否稳定同步'],
]
const mismatches = [
  [
    ['组团 TG-51 只有一个出入口', '车辆出入口', '早晨开车离开', '车行入口能否备用'],
    ['组团 TG-52 车道暂时封闭', '车辆通行中断', '入口维修', '驾车外出时的可用通路'],
  ],
  [
    ['虚构庭 2 栋电梯经常停用', '升降机停运', '上下楼期间', '行动不便者怎样回家'],
    ['虚构庭 3 栋老人出门依赖电梯', '行动受限长者出行', '老人回家', '电梯是否可用'],
  ],
]
const contexts = [
  '晨起',
  '午后',
  '傍晚',
  '周末',
  '雷雨时',
  '冬季',
  '入夏后',
  '送客时',
  '深夜',
  '假期',
  '到家后',
  '外出前',
]
const distractors = [
  '晾晒衣物',
  '卧室采光',
  '储藏柜尺寸',
  '乘车排队',
  '打印文件',
  '厨余回收',
  '遛狗声响',
  '电动车停放',
  '散步路径',
  '自动浇花',
  '药房取药',
  '浴室通风',
  '冷链物流',
  '充电费用',
  '水池清洁',
  '投递快递',
  '餐厅隔音',
  '空调外机',
  '救护车停靠',
  '指纹入户',
  '厨房跳闸',
  '卧室无线信号',
  '楼梯照明',
  '花坛管理',
]
const noise = contexts.flatMap((x, k) =>
  distractors.map((z, i) => [
    x + '观察了' + z + '的变化',
    x + z + '的可用性',
    z + '在' + x + '的情况',
    z + '会不会影响' + contexts[(k + 3) % contexts.length] + ['活动', '休息', '外出', '开销'][i % 4],
  ]),
)
const rows = [
  ...needs,
  ...mismatches.map(m => m[0]),
  ...noise,
  ...constraints,
  ...mismatches.map(m => m[1]),
]
const docs = rows.map(([text], i) =>
  newDoc({ text, id: 'synthetic' + i, title: '虚构', date: '2026-05-01' }),
)
const list = roster(collectSegments(docs, groupSources(docs).group, '2026-06-01'), s => s)
const keys = new Map([...list.units.values()].map(u => [u.text, u.id]))
const id = row => keys.get(row[0])
const facets = rows.map(([quote, concept, condition, probe]) => ({
  quote,
  concept,
  condition,
  probe,
  source: keys.get(quote),
}))
const records = Array.from({ length: Math.ceil(rows.length / 22) }, (_, i) => {
  const slice = facets.slice(22 * i, 22 * (i + 1))
  return { phase: '通读', keys: slice.map(x => x.source), facets: slice }
})
const matrix = new CpuMatrix(),
  model = new BgeChinese('.work/bge-small-zh-v1.5')
try {
  const idx = concepts(records),
    terms = [...idx.keys()],
    points = new Map()
  for (let i = 0; i < terms.length; i += 24) {
    const chunk = terms.slice(i, i + 24)
    const vs = await model.encode(chunk, 'passage')
    chunk.forEach((key, j) => points.set(key, vs[j]))
  }
  const table = await nearest(points, matrix, undefined, undefined, undefined, 8)
  table.complements = await complementMatches(records, points, matrix, () => true)
  const before = recombine(list, undefined, records, idx, table)
  table.joint = await comparePerspectives(records, points, matrix, () => true)
  const after = recombine(list, undefined, records, idx, table)
  const audit = plan => classifyMeetings(records, plan, before.batches.length)
  const matches = plan => {
    const classify = audit(plan)
    return needs.filter((a, i) => classify(id(a), id(constraints[i])).category === 'directed').length
  }
  const joint = after.routes.filter(r => r.why === '联合检索')
  const invalid = mismatches.filter(([a, b]) => audit(after)(id(a), id(b)).nominated)
  console.log('多样化虚构对照', {
    records: rows.length,
    views: table.joint.views,
    targets: needs.length,
    before: matches(before),
    after: matches(after),
    review: [before.batches.length, after.batches.length],
    additional: joint.length,
    scopeFalse: invalid.length,
  })
  assert.equal(invalid.length, 0)
  assert.equal(table.joint.views, rows.length)
  assert(matches(after) >= matches(before))
  assert.equal(matches(after), 8)
  assert(joint.length <= Math.ceil(rows.length / 25))
  assert.equal(new Set(joint.flatMap(j => j.ids)).size, joint.length * 2)
  const reversed = await comparePerspectives([...records].reverse(), points, matrix, () => true)
  assert.deepEqual(reversed, table.joint)
  await assert.rejects(() => comparePerspectives(records, points, matrix, () => false), /停止|失效/)
} finally {
  await model.close()
  await matrix.close()
}
