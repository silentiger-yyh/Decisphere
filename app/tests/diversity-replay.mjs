// Independent synthetic stress case. Ground truth is only inspected after planning.
// Each row is [excerpt, topical description, constraint, question] as in a stored first pass.
// This benchmarks retrieval, not language understanding or advice quality.
import assert from 'node:assert/strict'
import { Store } from '../src/backend/persistence/storage.ts'
import { DecisionService } from '../src/backend/application/service.ts'
import { BgeChinese } from '../src/backend/adapters/bge.ts'
import { makeProfile, newDoc } from '../src/core/model.ts'
import { roster, planFirst } from '../src/engines/cognition/discovery/reading.ts'
import { concepts, recombine } from '../src/engines/cognition/discovery/recombine.ts'
import { classifyMeetings, countMeetings } from './retrieval-metrics.mts'
import { masked } from '../src/backend/ai/reading.ts'

const needs = [
  ['落地的长琴连脚架有两米八，不能拆开。', '搬运整架长琴', '不可拆分', '大型物品入户条件'],
  ['每周要收一份需要保持低温的鲜奶包，常常到晚上才拿。', '延迟领取鲜奶', '白天不在家', '如何隔夜保鲜'],
  ['家里有人在客厅拉小提琴练习到晚上十点。', '晚间练琴', '居室内', '允许发出声音的时间'],
  ['打算把柜子装在承重墙的外侧，需要打许多孔。', '固定壁柜', '承重构件', '钻孔有哪些限制'],
  ['我给屋顶的小菜园浇水，每天得提好几桶上去。', '露台菜圃养护', '每天多次', '高层取水是否方便'],
  ['每月一次要在家里搭棚拍产品，窗户必须能完全遮黑。', '白天拍摄布光', '室内摄影', '怎样做到全遮光'],
  ['准备在阳台长期放一个装满水的大鱼缸。', '大型水族箱摆放', '长期放置', '装满后地面能承受多重'],
  ['家中两人同时开视频会议，常有大型设计文件往外传。', '多人在线办公', '上传大文件', '上行带宽是否够用'],
  ['给父母留的客房希望上午能晒到被子。', '老人房早间日照', '冬天上午', '窗前有没有遮挡物'],
  ['我喜欢下班顺便打球，需要八点以后能进场。', '夜间体育活动', '晚八点后', '工作日场馆开放时间'],
  ['家里的老狗不敢走光滑地面，每天要带它下楼散步。', '老年宠物出门', '需要防滑地面', '进入大厅会滑倒吗'],
  ['自行车是宽车把的货运款，希望推到地下停放。', '货运自行车入库', '车身较宽', '推行通道有多宽'],
]
const constraints = [
  ['入户服务须知，转角处通过的刚性件最长两米四。', '过道转弯净空', '硬质物件', '哪些长件不能转向'],
  ['代收点没有冰柜，所有包裹放在常温货架上。', '包裹寄存温度', '全天常温', '冷藏物品如何处置'],
  ['业主公约把二十一点以后列入安静时段。', '社区静音约定', '夜间', '哪些活动会扰邻'],
  ['物业规定结构面未经书面许可不得穿凿。', '建筑结构保护', '未获审批', '装修施工禁项'],
  ['天台的公共龙头冬季统一拆下防冻。', '高处供水设施', '寒冷季节', '楼顶是否还能接水'],
  ['外立面管理办法禁止安装外置卷帘和深色窗膜。', '立面改造禁限', '外遮阳', '什么窗饰能够获准安装'],
  ['设计说明中有一页专门列出悬挑板的允许荷载。', '阳台结构承载力', '外挑结构', '最大荷重是多少'],
  [
    '光纤宣传页只写千兆，下行速率高，上行只有三十兆。',
    '宽带上下行不对称',
    '上行受限',
    '传输数据的速度上限',
  ],
  ['拟建塔楼位于南偏东，冬至前后会挡住早上的直射光。', '东南向楼体投影', '冬至前后', '哪些窗户受到遮蔽'],
  ['文体中心新规，周一至周五十九点半后停止接待。', '球馆闭场安排', '周内傍晚', '最晚何时能进馆'],
  ['门厅更换成抛光石材，雨天没有铺吸水垫。', '门厅地面材质', '雨后', '湿地行走安全性'],
  ['非机动车坡道新设两道限宽栏，净距仅六十厘米。', '地库入口限宽', '隔离栏安装后', '哪类车辆能通过'],
]
const incompatible = [
  [
    ['2栋快递柜不能取件。', '柜机故障', '2栋', '何时修复'],
    ['12栋快递柜恢复取件。', '柜机恢复', '12栋', '设备何时重开'],
  ],
  [
    ['南院净水机 WM-816 在检修。', '水机检修', '净水机', '如何打水'],
    ['南院净水机 WM-8160 可以正常打水。', '净水设备正常', '水机可用', '是否恢复供水'],
  ],
  [
    ['绒曲市，月纹花园门口开始挖路。', '门外施工', '月纹花园', '绕行时间'],
    ['虚灯市，月纹花园门口结束施工。', '门外修路结束', '月纹花园', '通行恢复时间'],
  ],
  [
    ['北门扫描器 MX-332 要定期校验。', '入口设备检定', '北门', '停用时长'],
    ['北门扫描器 MX-331 通过校验。', '入口设备检定', '北门', '设备验收时间'],
  ],
]
const activities =
  '设置晾衣杆 处理楼道积水 保养木地板 送洗床单 维修猫爬架 申请乐器房 看管儿童 购买生日蛋糕 临时寄存保温箱 布置影架 清洗落地窗 挪动儿童书架 装吊柜 检查阳台裂缝 传送工作资料 试用篮球场 取冷冻食品 借用手推车 预约搬运车 更换照明灯 运送长木板 练习单簧管 清理鱼池 挂遮阳帘 维修雨棚 安装水嘴 测试路由器 检查入户通道 晨间散步 清理地面水迹 更换防滑条 充气轮胎'.split(
    ' ',
  )
const contexts =
  '冬天早晨 回家途中 暴雨之后 周三深夜 下午三点 正式搬家前 装修收尾时 升温以后 秋季傍晚 雨季 周末用餐时 开学前一晚 返乡当天 中午休息时 暖气停用后 打扫完毕后 下班路上 车辆到达前 起风时 开窗之后 晨练结束后 放学之后 假期第一天 工作日下午 门禁升级前 家庭聚会时 物业换人后 天色渐晚时 地板打蜡后 接到通知时 窗帘拉上后'.split(
    ' ',
  )
const questions =
  '所需时间 现场条件 对邻居的影响 费用 自助方式 审批要求 使用范围 服务恢复时间 门口空间 预约入口 受限对象 放置位置'.split(
    ' ',
  )
const places =
  '后门 区间路 地下层 物业服务台 转角处 北侧小厅 楼顶入口 生活阳台 底商 配送点 庭院值班室'.split(' ')
const noise = activities.flatMap((activity, i) =>
  contexts.map((when, j) => {
    const place = places[(i * 3 + j) % places.length],
      what = questions[(i * 7 + j * 5) % questions.length]
    return [
      when + '，在' + place + '咨询' + activity + '的' + what + '。',
      when + activity,
      place + when,
      activity + place + what,
    ]
  }),
)
const all = [
  ...needs,
  ...incompatible.map(t => t[0]),
  ...noise,
  ...constraints,
  ...incompatible.map(t => t[1]),
]
assert.equal(all.length, 1024)
const byText = new Map(all.map(row => [row[0], row]))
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
  newDoc({ text, title: '虚构观察' + i, id: 'x' + i, date: '2026-01-01', addedAt: 1767225600000 + i }),
)
store.commit(space, 0, { title: '虚构条件竞争', put: [makeProfile(), ...docs] })
function repartition(units, seed) {
  const values = units.slice()
  for (let i = values.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const j = seed % (i + 1)
    ;[values[i], values[j]] = [values[j], values[i]]
  }
  return Array.from({ length: Math.ceil(values.length / 42) }, (_, i) => ({
    items: values.slice(42 * i, 42 * (i + 1)),
  }))
}
try {
  const { projects } = service
  projects.get(space)
  const atlas = await projects.discovery.wait(space)
  assert(!atlas.fault)
  const list = roster(atlas.corpus, masked)
  assert.equal(list.units.size, all.length)
  const keys = new Map([...list.units].map(([id, u]) => [u.text, id]))
  const id = row => keys.get(row[0])
  const targets = needs.map((row, i) => [id(row), id(constraints[i])])
  const limit = 25
  for (const seed of [0, 7, 9, 19]) {
    const pages = seed
      ? repartition([...list.units.values()], seed)
      : planFirst(list, atlas, projects.cognition(space).links, [])
    const history = pages.map(page => ({
      phase: '通读',
      keys: page.items.map(u => u.id),
      facets: page.items.map(u => {
        const [quote, concept, condition, probe] = byText.get(u.text)
        return { quote, concept, condition, probe, source: u.id }
      }),
    }))
    assert(pages.every(b => new Set(b.items.map(u => u.chain)).size === b.items.length))
    const vocab = concepts(history)
    const sem = await projects.discovery.compareConcepts(
      projects.memory,
      [...vocab.keys()],
      () => true,
      history,
      space,
    )
    assert(sem.joint.views >= 1000)
    if (seed) assert.equal(sem.work.computed, 0)
    const score = plan => {
      const classify = classifyMeetings(history, plan, limit)
      const scopeErrors = incompatible.filter(([a, b]) => classify(id(a), id(b)).nominated).length
      const budgeted = countMeetings(targets, history, plan, limit)
      const misses = targets.flatMap(([x, y], i) =>
        ['missed', 'incidental'].includes(classify(x, y).category) ? [needs[i][1]] : [],
      )
      return {
        ...budgeted,
        scopeErrors,
        proposals: plan.reasons.联合检索,
        batches: plan.batches.length,
        all: countMeetings(targets, history, plan, plan.batches.length).directedPlusFirst,
        misses,
      }
    }
    const disabled = score(recombine(list, atlas, history, vocab, { ...sem, joint: undefined }))
    const original = score(
      recombine(list, atlas, history, vocab, {
        ...sem,
        joint: { ...sem.joint, proposals: sem.joint.proposals.filter(p => !p.basis) },
      }),
    )
    const enabled = score(recombine(list, atlas, history, vocab, sem))
    console.log(
      JSON.stringify({
        seed,
        terms: vocab.size,
        views: sem.joint.views,
        limit,
        disabled,
        original,
        enabled,
      }),
    )
    assert.equal(enabled.scopeErrors, 0)
    assert(enabled.directedPlusFirst >= original.directedPlusFirst)
    assert(enabled.directedPlusFirst > disabled.directedPlusFirst)
    assert(enabled.proposals <= Math.ceil(all.length / 25))
  }
} finally {
  await service.close()
}
