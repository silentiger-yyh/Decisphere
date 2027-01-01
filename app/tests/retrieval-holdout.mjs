// Frozen evaluation after local scaling. Synthetic original notes and hand-written,
// per-note annotations. Pair labels never enter the service. Report misses as well as hits.
import assert from 'node:assert/strict'
import { classifyMeetings } from './retrieval-metrics.mts'
import { Store } from '../src/backend/persistence/storage.ts'
import { DecisionService } from '../src/backend/application/service.ts'
import { BgeChinese } from '../src/backend/adapters/bge.ts'
import { makeProfile, newDoc } from '../src/core/model.ts'
import { roster, planFirst } from '../src/engines/cognition/discovery/reading.ts'
import { concepts, recombine } from '../src/engines/cognition/discovery/recombine.ts'

const left = [
  ['我每周要收好几次大幅油画', '大件到货', '大幅作品不能折叠', '快递搬运空间是否够用'],
  ['爸妈习惯冬天在家穿单衣', '室内保温需求', '冬季长时间在室内', '取暖方式与能耗'],
  ['两岁孩子每天被窗外鸟声吵醒', '浅睡易惊醒', '清晨入睡时', '卧室外早间声音'],
  ['外出几天时希望有人上门喂猫', '代管宠物', '本人不在现场', '临时访客怎样获得许可'],
  ['我每晚都得给小型货车卸货', '夜间装卸', '轻型运输车停靠', '货运车辆进入管理'],
  ['节后计划搬到顶楼工作室', '顶层办公', '下雨天也要使用', '屋面排水和防水记录'],
  ['室友需要把自行车推到家里', '室内停单车', '轮子沾泥时', '自行车上楼约定'],
  ['爷爷起夜时必须保持制氧机一直开着', '夜间家用设备供电', '不能突然断电', '停电备用供电范围'],
  ['想在家里带学生做陶艺', '家庭陶艺课', '烧制黏土时', '窑炉用电负荷和消防限制'],
  ['周末在家剪辑超大素材要给客户传原片', '交付未压缩影像', '上传量很大', '宽带是否限速'],
  ['幼儿到明年才开始上托班', '托育衔接', '下个学期入园', '招生年龄与接收名额'],
  ['我骑摩托通勤，回家后车放哪儿', '燃油两轮车停车', '回家后过夜', '允许的停车区域和费用'],
]
const right = [
  ['单元门加了旋转挡杆，最窄处仅九十厘米', '搬运瓶颈', '入口有效宽度受限', '大件是否需要另走通道'],
  ['物业公告今冬地暖暂停集中供应', '冬季供暖变化', '住户改用自备热源', '室内温度如何保障'],
  ['街边环卫车固定天刚亮就开始作业', '日出时段噪声源', '机器沿街清扫', '沿街房间能否听见'],
  ['短期入户二维码只允许住户当面出示', '访客授权方式', '第三方无固定权限', '主人远程能否放行'],
  ['晚六点后只有非营运客车可以进库', '车库准入类型', '傍晚以后', '送货车辆是否需要外停'],
  ['工程部雨季前将重新铺设屋顶防渗卷材', '屋盖维护', '雨水进入建筑风险', '楼上房间有无漏水史'],
  ['楼道公约不让带脚踏车乘坐客梯', '升降设备使用限制', '人车同乘时', '能否将非机动车带入住宅'],
  ['配电房备用柴油发电机只给公共区域供电', '停电后应急电力范围', '电网暂停期间', '室内插座能否继续使用'],
  [
    '住宅进线额定电流只有二十安，扩容需要整栋表决',
    '户内允许功率',
    '多台电器同时运行',
    '大负载设备能否启用',
  ],
  ['运营商对月上行流量超过阈值的家庭账户降速', '个人宽带上行配额', '大量传输之后', '文件发送会否中断'],
  ['街道办的亲子照护站下学年只收满三岁的孩子', '幼儿服务接收条件', '下一学年', '入班年龄限制'],
  [
    '物业把机车位移到了露天，地下层只能进小汽车',
    '摩托存放环境变化',
    '车辆整夜停放',
    '二轮机动车去哪里存放',
  ],
]
const exclude = [
  [
    ['设备 PH-206 的排水管坏了', '室内积水隐患', '设备维护', '排水走向'],
    ['设备 PH-260 的排水管已修复', '积水隐患解除', '设备检修后', '排水是否通畅'],
  ],
  [
    ['虚构楼 6 号楼漏风严重', '外窗漏风', '冬季取暖时', '窗户能否保温'],
    ['虚构楼 9 号楼窗户密封良好', '外窗保温', '冬季取暖时', '窗户是否漏风'],
  ],
  [
    ['位于云帆市，春苗苑今后可以开设托育点', '托育点建设', '幼儿上学', '何时招收托班'],
    ['位于星谷市，春苗苑的托班上月起已停止招新', '托育点停止招生', '幼儿上学', '何时恢复招生'],
  ],
  [
    ['机房 FW-731 网速实测只有十兆', '局域网网速', '上传时', '是否降速'],
    ['机房 FW-730 可以稳定跑满千兆', '局域网升级', '上传时', '还有降速吗'],
  ],
]
const activities = [
  '量过门窗尺寸',
  '装修时用了水性涂料',
  '听见广播通知',
  '清洗天台水箱',
  '试走过消防通道',
  '更换全屋家具',
  '比较访客预约流程',
  '体验电表读数',
  '搬运折叠推车',
  '查过小型车位租金',
  '想了解家政保洁',
  '跟邻居询问暖气费',
  '雨天等候网约车',
  '了解植物养护',
  '更换无线耳机',
  '经过商业街',
  '参观亲子活动',
  '试用楼道灯',
  '检查宠物用品柜',
  '查看门口台阶',
  '尝试手机付款',
  '登记活动室',
  '检查厨房插座',
  '申请临时停车',
]
const contexts = [
  '日落前',
  '傍晚',
  '返乡前',
  '回家后',
  '双休日',
  '午休时',
  '刚入住',
  '早起时',
  '开学季',
  '刮风时',
  '凌晨',
  '大雨时',
  '春季',
  '夏季',
  '周五',
  '月底',
]
const noise = activities.flatMap((t, i) =>
  contexts.map((c, j) => [
    c +
      '我在' +
      ['门外', '后门', '家中', '楼上', '物业处'][(i + j) % 5] +
      t +
      '，记下第' +
      (i * contexts.length + j) +
      '次反馈',
    c + t,
    c + '办理' + ['登记', '复查', '使用', '预约'][(i + 2 * j) % 4],
    t + '的' + ['费用', '条件', '便利程度', '时间', '流程'][j % 5],
  ]),
)
const all = [...left, ...exclude.map(([a]) => a), ...noise, ...right, ...exclude.map(([, b]) => b)]
const byText = new Map(all.map(t => [t[0], t]))
const store = new Store(':memory:', false),
  space = store.empty(true)
const service = new DecisionService({
  store,
  encoder: new BgeChinese('.work/bge-small-zh-v1.5'),
  hosted: false,
  watch: false,
  corpus: '',
})
const docs = all.map(([text], i) =>
  newDoc({ text, title: '虚构便签' + i, id: 'card' + i, date: '2026-01-01', addedAt: 1767225600000 + i }),
)
store.commit(space, 0, { title: '独立虚构样本', put: [makeProfile(), ...docs] })
try {
  const { projects } = service
  projects.get(space)
  const atlas = await projects.discovery.wait(space)
  assert(!atlas.fault)
  const list = roster(atlas.corpus, x => x)
  assert.equal(list.units.size, all.length)
  const key = new Map([...list.units.values()].map(u => [u.text, u.id]))
  const id = r => key.get(r[0])
  const pages = planFirst(list, atlas, projects.cognition(space).links, [])
  const records = pages.map(p => ({
    phase: '通读',
    keys: p.items.map(u => u.id),
    facets: p.items.map(u => {
      const [quote, concept, condition, probe] = byText.get(u.text)
      return { quote, concept, condition, probe, source: u.id }
    }),
  }))
  const idx = concepts(records),
    terms = [...idx.keys()]
  const compare = (words, history, sid) =>
    projects.discovery.compareConcepts(projects.memory, words, () => true, history, sid)
  const sem = await compare(terms, records, space)
  const before = recombine(list, atlas, records, idx, { ...sem, joint: undefined })
  const after = recombine(list, atlas, records, idx, sem)
  const budget = before.batches.length
  const score = (plan, cap) => {
    const classify = classifyMeetings(records, plan, cap)
    const bins = { first: 0, directed: 0, incidental: 0, missed: 0 }
    const missed = []
    left.forEach((a, i) => {
      const label = classify(id(a), id(right[i])).category
      bins[label]++
      if (label === 'missed' || label === 'incidental') missed.push(a[1])
    })
    return {
      ...bins,
      missedTargets: missed,
      incompatible: exclude.filter(([a, b]) => classify(id(a), id(b)).nominated).length,
      reviewBatches: plan.batches.length,
    }
  }
  console.log('独立虚构回放', {
    size: all.length,
    firstBatches: pages.length,
    terms: terms.length,
    budget,
    targets: left.length,
    scopeControls: exclude.length,
    noJoint: score(before, budget),
    withJoint: score(after, budget),
    early: score(after, 2),
    all: score(after, Infinity),
  })
  assert.equal(score(after, budget).incompatible, 0)
  assert(score(after, budget).first + score(after, budget).directed >= 10)
  // Remove a primary page. Same frozen local vectors, fresh full vs incremental comparisons.
  const reduced = records.slice(1),
    remaining = [...concepts(reduced).keys()]
  const incremental = await compare(remaining, reduced, space)
  const full = await compare(remaining, reduced, '')
  const drift = incremental.ids.reduce((sum, id, i) => sum + Number(id !== full.ids[i]), 0)
  const variants = recombine(list, atlas, reduced, concepts(reduced), incremental)
  const control = recombine(list, atlas, reduced, concepts(reduced), full)
  console.log('本地中文模型删除一批后', {
    drift,
    computed: incremental.work.computed,
    full: full.work.computed,
    sameRoutes: JSON.stringify(variants.routes) === JSON.stringify(control.routes),
  })
  assert.equal(drift, 0)
  assert.equal(incremental.scores.filter((score, i) => score !== full.scores[i]).length, 0)
  assert(JSON.stringify(incremental.joint) === JSON.stringify(full.joint))
  assert(JSON.stringify(incremental.complements) === JSON.stringify(full.complements))
  assert.equal(
    JSON.stringify(variants.routes),
    JSON.stringify(control.routes),
    '撤下一批后，主动检索路线必须与全量重算相同',
  )
  assert.deepEqual(
    variants.batches.map(b => b.items.map(t => t.id)),
    control.batches.map(b => b.items.map(t => t.id)),
  )
} finally {
  await service.close()
}
