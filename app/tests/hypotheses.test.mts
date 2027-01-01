import test from 'node:test'
import assert from 'node:assert/strict'
import { asState, makeProfile, newDoc, newEntity, makeClaim, makeMetric } from '../src/core/model.ts'
import type { State } from '../src/core/model.ts'
import { ingest } from '../src/engines/cognition/intake.ts'
import { recordCells } from '../src/core/record.ts'
import { importRows, measurements } from '../src/core/extract.ts'
import { literalReading, truncatedUnit, incompatibleRole } from '../src/core/measurement.ts'
import { isGrounded } from '../src/core/engine.ts'
import { structureGuard, repeatedFrames } from '../src/engines/cognition/hypotheses/structure.ts'
import { words, scan } from '../src/engines/cognition/hypotheses/language.ts'
import { countOrders } from '../src/engines/cognition/hypotheses/order.ts'
import { horizon } from '../src/engines/cognition/hypotheses/chronology.ts'
import { fieldFor } from '../src/core/fields.ts'
import { mergeReadings } from '../src/backend/ai/linker.ts'
import { cohort } from '../src/engines/decision/cohort.ts'
import { decide } from '../src/engines/decision/index.ts'
import { tradeoffs } from '../src/engines/decision/tradeoff.ts'
import { conditionalTrial, standing } from '../src/engines/decision/conditional.ts'
import { study } from '../src/engines/cognition/hypotheses/index.ts'
import { partition, heldOut } from '../src/engines/cognition/hypotheses/partition.ts'
import { signTail, coTail, check } from '../src/engines/cognition/hypotheses/calibration.ts'
import { present } from '../src/backend/views/hypotheses.ts'
import type { Finding } from '../src/engines/cognition/relations.ts'

const date = '2035-01-08'
const left = fieldFor('投入介质', '克', []),
  right = fieldFor('回响宽度', '格', [])
function forms(reverse = false, withIdeas = false, count = 144) {
  const p = makeProfile('虚构测量城')
  p.metrics = []
  const es = Array.from({ length: count }, (_, i) => ({
    ...newEntity('台架' + i, '房源'),
    id: 'unit_' + i,
  }))
  let tr = 0,
    te = 0
  const ds = es.flatMap((e, i) => {
    const hold = heldOut('s:' + e.id)
    const j = hold ? te++ : tr++
    const level = j % 2
    const x = 10 + level * 40 + (j % 5)
    const y = 6 + (hold && reverse ? 1 - level : level) * 60 + (j % 7)
    return [left, right].map((axis, k) => {
      const n = k ? y : x,
        quote = axis.label + ' ' + n + axis.unit
      const doc = newDoc({
        title: '虚构表' + i + '-' + k,
        id: 'part_' + i + '_' + k,
        date,
        targets: [e.id],
        origin: '来源' + i + '-' + k,
        text: '台架' + i + '。' + quote + '。',
        claims: [makeClaim(e.id, axis, n, { quote, extraction: '原句' })],
      })
      if (withIdeas && k)
        doc.ai = {
          digest: '',
          model: '虚构',
          at: 0,
          tags: [],
          summary: '',
          targets: [],
          parts: 1,
          omitted: 0,
          ideas: [
            {
              label: axis.label,
              unit: axis.unit,
              direction: '越低越好',
              quote,
              reason: '假设',
              question: '是否重视',
            },
          ],
        }
      return doc
    })
  })
  return asState([p, ...es, ...ds])
}
function run(s: State, links: Finding[] = []) {
  const d = decide(s, 1, { date })
  const b = study(s, d, links)
  return {
    d,
    b,
    t: b.models.find(t => t.proposal.cause.type === '数值' && t.proposal.outcome.metric.key === right.key),
  }
}
test('无预设字段，跨资料提出新指标，留出组只作检验，调换输入不影响关系与证据', () => {
  const s = forms(),
    original = JSON.stringify(s)
  const { d, b, t } = run(s)
  assert(t)
  assert.equal(b.stats.subjects, 144)
  assert.equal(b.stats.active, 288)
  assert.equal(b.stats.observations.observed, 288)
  assert.equal(t.vote.state, '支持复现')
  assert.equal(t.valid, b.stats.test)
  assert(t.wins > 50)
  assert.equal(d.scope.metrics.length, 0)
  assert.equal(conditionalTrial(d, b.part, t).rows.length, 0)
  const trial = conditionalTrial(d, b.part, t, '越低越好')
  assert.equal(trial.rows.length, 144)
  assert(trial.rows.some(r => r.rank !== r.before))
  const v = present(d, b, { key: t.proposal.key, direction: '越低越好' }).detail
  assert(v && 'trial' in v && v.trial?.count === 144)
  for (const row of v.trial.rows)
    for (const ref of row.refs)
      assert.equal(s.docs.find(t => t.id === ref.doc)?.text.slice(ref.start, ref.end), ref.quote)
  assert.equal(JSON.stringify(s), original)
  const other = run({ ...s, docs: s.docs.toReversed(), entities: s.entities.toReversed() })
  assert.deepEqual(other.t?.proposal.model, t.proposal.model)
  assert.deepEqual(other.t?.vote, t.vote)
  assert.deepEqual(
    other.t?.worst.map(t => t.unit.id),
    t.worst.map(t => t.unit.id),
  )
})
test('只反转留出值，发现分界和预测不动，错误假设失效且无法手动强行给分', () => {
  const a = run(forms()),
    z = run(forms(true))
  assert(a.t && z.t)
  assert.deepEqual(z.t.proposal.model, a.t.proposal.model)
  assert.equal(z.t.vote.state, '反向或变差')
  assert(z.t.losses > 50)
  assert(z.t.worst.every(r => r.unit.test))
  assert.equal(conditionalTrial(z.d, z.b.part, z.t, '越高越好').rows.length, 0)
  const item = present(z.d, z.b, { key: z.t.proposal.key, evidence: '反例' }).detail
  assert(item && item.evidence.total === z.t.losses)
  assert(item.evidence.rows.every(e => e.refs.length === 2))
})
test('临时方向与有依据的方向分开。条件分不进入家庭权重，未知门槛不给放行', () => {
  const s = forms(false, true)
  const a = run(s)
  assert(a.t)
  const trial = conditionalTrial(a.d, a.b.part, a.t)
  assert.equal(trial.direction, '越低越好')
  assert.equal(trial.rows.length, 144)
  assert.equal(s.profile.metrics.length, 0)
  s.profile.metrics.push(makeMetric('other', '另一个量', '组', 0, 1, 0, { limit: 1 }))
  const z = run(s)
  assert(z.t)
  const none = conditionalTrial(z.d, z.b.part, z.t)
  assert.equal(none.rows.length, 0)
  assert.equal(none.totals.blocked, 144)
  assert.equal(z.d.result.ready.length, 0)
})
test('同一来源链的多个主体和混合材料不能分散到两个样本中。撤回和跨日不补分', () => {
  const s = forms()
  const first = s.docs[0],
    second = s.docs[2]
  second.origin = first.origin
  s.docs[4].inactiveAt = 1
  s.docs[6].until = '2034-10-01'
  s.docs[8].date = '2035-01-07'
  s.docs[10].claims[0].unit = '吨'
  s.docs[12].text += ' ' + s.docs[12].claims[0].quote
  s.docs[14].claims[0].outdated = true
  s.docs[16].claims[0].personal = true
  s.docs[18].claims[0].nature = '传闻'
  s.docs[20].claims[0].condition = '未验证'
  s.docs[22].claims[0].check = '已否定'
  s.docs[24].claims.push({ ...s.docs[24].claims[0], value: 32, quote: '另测 32克' })
  s.docs[24].text += '另测 32克。'
  const { d, b, t } = run(s)
  assert(t)
  assert.equal(b.stats.mixed, 2)
  assert.equal(b.stats.observations.conflict, 1)
  const tr = conditionalTrial(d, b.part, t, '越低越好')
  for (let i = 0; i <= 12; i++) assert(!tr.rows.some(r => r.id === 'unit_' + i), String(i))
  const active = structuredClone(s.docs[60])
  active.id = 'copy_new'
  s.docs.push(active)
  const c = run(s)
  assert.equal(c.b.stats.train, b.stats.train)
  assert.equal(c.b.stats.test, b.stats.test)
  assert.deepEqual(c.t?.vote, t.vote)
})
test('空白决策项目只靠自由文字找跨资料联系，否定词不抹去，缺失不计为事实反证', () => {
  const p = makeProfile('虚构测试城')
  p.metrics = []
  const es = Array.from({ length: 200 }, (_, i) => ({ ...newEntity('虚拟地点' + i, '房源'), id: 'f_' + i }))
  const ds = es.flatMap((e, i) => [
    newDoc({
      id: 'a_' + i,
      date,
      targets: [e.id],
      text: '流水号' + i + '。' + (i % 3 === 0 ? '出现振动。' : '保养。'),
    }),
    newDoc({
      id: 'b_' + i,
      date,
      targets: [e.id],
      text: '归档号' + i + '。' + (i % 3 === 0 ? (i % 6 === 0 ? '没有裂纹。' : '裂纹。') : '观察。'),
    }),
  ])
  const s = asState([p, ...es, ...ds])
  const { b, d } = run(s)
  const t = b.phrases.find(
    c => [c.plan.a.word, c.plan.b.word].sort().join('-') === ['振动', '裂纹'].sort().join('-'),
  )
  assert(t)
  assert.equal(t.both, t.across)
  assert(t.negative > 0 && t.examples.length > 0 && t.counter.length > 0)
  assert.equal(t.vote.state, '支持复现')
  assert.equal(d.scope.metrics.length, 0)
  assert.equal(present(d, b, { key: t.plan.key }).detail?.card.scoreable, false)
  assert.equal(b.stats.subjects, 200)
})
test('既有模型提议回查未引用的原文链，数值冲突与否定、转载、过期分别记录', () => {
  const s = forms()
  const src = s.docs[0]
  const q = '转轴锈蚀'
  const third = newDoc({ id: 'another', date, text: '调查专页。没有转轴锈蚀，附有检测摘要。' })
  const one = src.claims[0].quote
  src.text += '观察到' + q + '。'
  const mirror = { ...src, id: 'mirror' }
  const bad = {
    ...structuredClone(src),
    id: 'other',
    origin: '复核',
    text: '不同报告 1001。投入介质 72克。',
  }
  bad.claims[0].quote = '投入介质 72克'
  bad.claims[0].value = 72
  s.docs.push(third, mirror, bad, { ...bad, id: 'expired', date: '2036-01-08', origin: '已过期' })
  const f: Finding = {
    title: '转轴锈蚀能否解释差异？',
    body: '检查条件',
    action: '复测',
    subjects: [],
    type: '模型研判',
    priority: 1,
    anchors: [src, s.docs[2]].map(t => ({
      doc: t.id,
      quote: t.text,
      role: '前提',
      date,
      subject: t.title,
    })),
  }
  assert(src.text.includes(one))
  const { b } = run(s, [f])
  const result = b.challenges[0]
  assert.equal(result.counts.find(t => t.kind === '同日冲突')?.n, 1)
  assert(result.examples.some(t => t.doc === 'another' && t.role === '否定线索'))
  assert(!result.examples.some(t => ['mirror', 'expired'].includes(t.doc)))
  assert(b.part.byDoc.get(src.id) === b.part.byDoc.get('mirror'))
})
test('精确尾概率、多重比较和对照组剔除自身按直接枚举复算', () => {
  for (let n = 1; n <= 12; n++)
    for (let k = Math.floor(n / 2) + 1; k <= n; k++) {
      const count = Array.from({ length: 2 ** n }, (_, i) => i.toString(2).split('1').length - 1).filter(
        t => t >= k,
      ).length
      assert(Math.abs(signTail(k, n - k) - count / 2 ** n) < 1e-10)
    }
  assert(Math.abs(coTail(4, 5, 5, 10) - 26 / 252) < 1e-10)
  assert.equal(check(0.01, 6, '', '', '').state, '未通过')
  assert.equal(check(0.01, 5, '', '', '').state, '支持复现')
  for (let n = 6; n < 90; n++) {
    const values = Array.from({ length: n }, (_, i) => Math.floor(i / 3))
    for (let k = 0; k < n; k++) {
      const v = values[k]
      const remaining = values.filter((_, i) => i !== k)
      const result = standing(values, v, '越低越好', true)
      const n = remaining.length
      assert.equal(result.median, (remaining[Math.floor(n / 2)] + remaining[Math.floor((n - 1) / 2)]) / 2)
      assert.equal(
        result.points,
        (100 * remaining.reduce((s, x) => s + (x > v ? 1 : x === v ? 0.5 : 0), 0)) / n,
      )
    }
  }
})
test('没有对象时仍可探索文本，空白或没有可定位证据时如实停止', () => {
  const s = forms(false, false, 0)
  s.docs = Array.from({ length: 120 }, (_, i) =>
    newDoc({ id: 'd_' + i, date, text: '档案' + i + '。' + (i % 2 ? '电压。电流。' : '灯泡。灯罩。') }),
  )
  const printed = run(s)
  assert.equal(printed.b.phrases.length, 0)
  assert(printed.b.stats.language.templates > 0)
  s.docs.forEach((doc, i) => {
    if (i % 4 === 1) doc.text = doc.text.replace('电压。电流', '电流先变，复查电压')
  })
  const { d, b } = run(s)
  assert(b.phrases.length)
  assert.equal(b.stats.subjects, 0)
  assert.equal(partition(s, d.alternate).units.length, 120)
  assert.equal(run(forms(false, false, 0)).b.stats.tested, 0)
})

test('单项都无差异时找出隐藏的联合条件，在四个留出格复核，任一输入过期不算分', () => {
  const p = makeProfile('虚构联合台')
  p.metrics = []
  const z = fieldFor('清洗级数', '段', [])
  const s = asState([p])
  const ids = [0, 0]
  for (let i = 0; Math.min(...ids) < 120; i++) {
    const e = { ...newEntity('设备' + i, '房源'), id: 'joint_' + i }
    const group = Number(heldOut('s:' + e.id))
    if (ids[group] >= 120) continue
    const n = ids[group]++,
      a = n % 2,
      b = (n >> 1) % 2
    s.entities.push(e)
    for (const [field, v] of [
      [left, 1 + a],
      [z, 2 + b],
      [right, (a === b ? 10 : 80) + (Math.floor(n / 4) % 3)],
    ] as const) {
      const quote = field.label + ' ' + v + field.unit
      s.docs.push(
        newDoc({
          id: 'source_' + e.id + '_' + field.key,
          title: '虚构传感器',
          targets: [e.id],
          text: '机器' + i + '。' + quote + '。',
          date,
          claims: [makeClaim(e.id, field, v, { quote, extraction: '原句' })],
        }),
      )
    }
  }
  const { d, b } = run(s)
  const eligible = b.models.filter(
    t => t.proposal.outcome.metric.key === right.key && t.proposal.cause.type === '数值',
  )
  assert.equal(eligible.length, 1)
  const joint = eligible[0]
  assert(joint.proposal.model.joint)
  assert.deepEqual(joint.groupCounts, [30, 30, 30, 30])
  assert.deepEqual(joint.groupMedians, [11, 81, 81, 11])
  assert(joint.comparisons?.every(error => error > joint.modelError!))
  assert.equal(b.stats.structures, 1)
  assert(b.stats.acceptedNumeric >= 1)
  assert.equal(present(d, b, { filter: '可做对照' }).total, b.stats.acceptedNumeric)
  assert.equal(joint.vote.state, '支持复现')
  assert.equal(joint.wins, 120)
  const score = conditionalTrial(d, b.part, joint, '越低越好')
  assert.equal(score.rows.length, 240)
  const v = present(d, b, { key: joint.proposal.key, direction: '越低越好' }).detail
  assert(v && v.family === 'numeric' && v.trial)
  assert.equal(v.card.kind, '联合条件')
  assert(v.trial.rows.every(r => r.refs.length === 3))
  for (const doc of s.docs) if (doc.claims[0].key === z.key) doc.until = '2034-10-01'
  assert.equal(run(s).b.stats.joint, 0)
})

test('未建对象和指标的陌生原文可以提出数量假设，绝不冒充单体事实或私自赋分', () => {
  const s = forms(false, false, 0)
  for (let i = 0; i < 160; i++)
    s.docs.push(
      newDoc({
        title: '虚构仪器' + i,
        id: 'g_' + i,
        date,
        text:
          '波形号' +
          i +
          '。起旋角：' +
          (i % 2 ? 32 : 12) +
          '弧格，收束值为' +
          (i % 2 ? 640 : 30) +
          '影点。',
      }),
    )
  const { b, d } = run(s)
  assert.equal(b.stats.documentAxes, 2)
  assert.equal(b.stats.documentRows, 320)
  assert.equal(b.stats.subjects, 0)
  assert.equal(s.docs.flatMap(r => r.claims).length, 0)
  assert(b.models.length === 2)
  for (const t of b.models) {
    assert.equal(t.vote.state, '支持复现')
    const v = present(d, b, { key: t.proposal.key, direction: '越高越好' }).detail
    assert.equal(v?.card.kind, '未归属读数')
    assert.equal(v?.card.scoreable, false)
    assert.equal(conditionalTrial(d, b.part, t, '越高越好').rows.length, 0)
  }
  for (const doc of s.docs) doc.text += '收束值：20影点。'
  assert.equal(run(s).b.models.length, 0)
})

test('综合试算只替换同向目标的原有贡献，缺失的其他指标保持区间，不重新分配', () => {
  const s = forms()
  s.profile.metrics = [
    makeMetric(left.key, left.label, left.unit, 60, 0, 3),
    makeMetric(right.key, right.label, right.unit, 0, 100, 7),
  ]
  const check = () => {
    const { b, d, t } = run(s)
    assert(t)
    const trial = conditionalTrial(d, b.part, t)
    assert.equal(trial.replacement.eligible, 144)
    for (const row of trial.rows) {
      const total = row.total!
      assert(Math.abs(total.added - row.points * total.weight) < 1e-8)
      assert(Math.abs(total.after - total.before + total.removed - total.added) < 1e-8)
      assert(Math.abs(total.afterHi - total.after - (total.beforeHi - total.before)) < 1e-8)
      assert(Math.abs(total.removed - (100 - row.row.y) * total.weight) < 1e-8)
    }
    assert.equal(conditionalTrial(d, b.part, t, '越高越好').rows.length, 0)
    const current = present(d, b, { key: t.proposal.key, compare: true }).detail
    assert(current && current.family === 'numeric' && current.trial)
    assert(current.trial.rows.every(t => !!t.change))
    return trial
  }
  const a = check()
  assert(a.replacement.changed > 0 && a.replacement.atTop.length)
  s.profile.metrics.push(makeMetric('silent', '无观测量', '段', 0, 2, 1))
  const b = check()
  assert.equal(b.replacement.incomplete, true)
  assert(b.rows.every(r => r.total?.newRank === 0))
})

test('渠道完全分离产生显著差异也不能打分，混合渠道的报告可供复核', () => {
  const s = forms()
  for (let i = 0; i < s.docs.length; i += 2) {
    const pair = s.docs.slice(i, i + 2)
    for (const doc of pair) doc.source = pair[0].claims[0].value > 35 ? '甲号测站' : '乙号测站'
  }
  const { d, b, t } = run(s)
  assert(t && t.vote.adjusted < 0.05)
  assert.equal(t.audit.source.clear, 0)
  assert.match(t.vote.why, /来源渠道/)
  assert.equal(conditionalTrial(d, b.part, t, '越高越好').rows.length, 0)
  const restored = structuredClone(s)
  for (let i = 0; i < restored.docs.length; i++)
    restored.docs[i].source = Math.floor(i / 2) % 3 ? '甲号测站' : '乙号测站'
  assert.equal(run(restored).t?.vote.state, '支持复现')
})

test('先后读数与同时状态分开检验，反向、超窗和混入当前综合试算均被挡住', () => {
  const s = forms(false, true, 240)
  for (const d of s.docs) if (d.id.endsWith('_0')) d.date = '2034-12-20'
  const { d, b, t } = run(s)
  assert(t)
  assert.equal(t.proposal.cause.type === '数值' && t.proposal.cause.window, 31)
  assert.equal(t.vote.state, '支持复现')
  assert(b.stats.delayed > 0)
  assert.equal(
    b.models.filter(t => t.proposal.outcome.metric.label === left.label && t.proposal.cause.type === '数值')
      .length,
    0,
  )
  const trial = conditionalTrial(d, b.part, t)
  assert.equal(trial.rows.length, 0)
  assert.match(trial.hold, /回顾/)
  const temporary = conditionalTrial(d, b.part, t, '越低越好')
  assert(temporary.rows.length > 100)
  assert.equal(temporary.replacement.eligible, 0)
  const page = present(d, b, { key: t.proposal.key, direction: '越低越好' }).detail
  assert.match(page!.card.title, /8 至 31 天/)
  assert.match(page!.card.warning, /不能替换/)
  for (const el of s.docs) if (el.id.endsWith('_0')) el.date = '2029-01-01'
  assert.equal(run(s).t, undefined)
})
test('时间窗口边界以最早输入为准，先后与同期都不接收逆序或部分同日', () => {
  const last = { date: '2034-04-01' }
  const ago = (n: number) => ({
    date: new Date(Date.parse(last.date) - 86400000 * n).toISOString().slice(0, 10),
  })
  for (const [n, result] of [
    [-1, undefined],
    [0, 0],
    [1, 7],
    [7, 7],
    [8, 31],
    [31, 31],
    [32, 93],
    [93, 93],
    [94, 366],
    [366, 366],
    [367, undefined],
  ] as const)
    assert.equal(horizon(last, ago(n)), result)
  assert.equal(horizon(last, ago(2), ago(33)), 93)
  assert.equal(horizon(last, ago(2), ago(-1)), undefined)
  assert.equal(horizon(last, ago(2), last), undefined)
  assert.equal(horizon(last, last, last), 0)
})
test('表格中的分类与编号不能成为新量，复合读数保留原文，有声明的新单位仍可识别', () => {
  const p = makeProfile('虚构检验城')
  p.metrics = []
  const rows = [0, 1].map(i => ({
    房源: '波纹' + i,
    批次代码: '2 TOP',
    机身型号: '5-FX',
    页码编号: '73B',
    剩余时长: i ? '1周3日' : '4周',
    '流速（米/秒）': '25',
    '光照（格）': '2包',
    稠度: '10微尺',
  }))
  const r = importRows(rows, asState([p]), '', '', '', true)
  assert.equal(r.docs.length, 2)
  for (const doc of r.docs) {
    assert(doc.text.includes('5-FX'))
    assert(doc.text.includes('剩余时长'))
    assert.deepEqual(
      doc.claims.map(c => [c.label, c.unit]),
      [
        ['流速', '米/秒'],
        ['稠度', '微尺'],
      ],
    )
  }
})
test('命名字段中空格相连的短语保持完整，不把名称碎片分别计为发现', () => {
  const terms = words('产区：Silver Moss，工艺：Cold Bronze，复核：已通过')
  assert(terms.has('Silver Moss') && terms.has('Cold Bronze'))
  assert(!terms.has('Silver') && !terms.has('Cold') && !terms.has('Moss'))
  assert(words('普通访谈。supply was interrupted.').has('supply'))
})
test('只从发现组引文归纳概念词典，留出只核查原词，错注和概念与自身共现无效', () => {
  const s = forms(false, false, 400)
  const hints: { doc: string; quote: string; concept: string; phrases: string[] }[] = []
  const counts = [0, 0]
  for (let i = 0; i < s.entities.length; i++) {
    const e = s.entities[i]
    const held = heldOut('s:' + e.id)
    const j = counts[Number(held)]++
    const active = j % 4 < 2
    for (let k = 0; k < 2; k++) {
      const d = s.docs[2 * i + k]
      d.claims = []
      d.text =
        '测站' +
        i +
        '。' +
        (k === 0
          ? active
            ? j % 2
              ? '遇到泥沙。'
              : '遇到积水。'
            : '手续齐全。'
          : active
            ? j % 8 === 0
              ? '没有停工。'
              : '停工。'
            : '完成验收。')
      if (!k && active) {
        hints.push({ doc: d.id, quote: d.text, concept: held ? '留出禁用' : '运输障碍', phrases: [] })
        hints.push({ doc: d.id, quote: '没有这种原句。', concept: '虚构推断', phrases: [] })
      }
    }
  }
  const d = decide(s, 1, { date })
  const b = study(s, d, [], hints)
  const chosen = b.phrases.find(
    q =>
      [q.plan.a.word, q.plan.b.word].includes('概念·运输障碍') &&
      [q.plan.a.word, q.plan.b.word].includes('停工'),
  )
  assert(chosen)
  assert.equal(chosen.vote.state, '支持复现')
  assert(chosen.across > 30 && chosen.negative > 0)
  const concept = chosen.plan.a.cues ? chosen.plan.a : chosen.plan.b
  assert.deepEqual(new Set(concept.cues), new Set(['泥沙', '积水']))
  assert(!b.phrases.some(t => [t.plan.a, t.plan.b].some(f => /留出禁用|虚构推断/.test(f.word))))
  assert(
    !b.phrases.some(
      t => (t.plan.a.cues ?? []).includes(t.plan.b.word) || (t.plan.b.cues ?? []).includes(t.plan.a.word),
    ),
  )
  const withoutHoldout = study(
    s,
    d,
    [],
    hints.filter(h => h.concept !== '留出禁用'),
  )
  assert.deepEqual(b.stats, withoutHoldout.stats)
  const found = present(d, b, { key: chosen.plan.key }).detail!
  assert.match(found.card.lead, /积水/)
  assert(found.evidence.rows.some(r => r.refs.some(t => t.quote.includes('没有停工'))))
})

test('小群体独有的三种量排在五十种常用量之后，仍可独立提名联合关系', () => {
  const s = forms(false, false, 0)
  const counts = [0, 0]
  const extra = fieldFor('照射角', '刻', [])
  for (let i = 0; Math.min(...counts) < 60; i++) {
    const id = 'sparse_' + i
    const group = Number(heldOut('s:' + id))
    if (counts[group] >= 60) continue
    const j = counts[group]++,
      x = j % 2,
      z = (j >> 1) % 2
    const e = { ...newEntity('试件' + i, '房源'), id }
    s.entities.push(e)
    const claims = [
      [left, 2 + x],
      [right, x === z ? 10 : 80],
      [extra, 5 + z],
    ] as const
    const values = claims.map(([f, v]) =>
      makeClaim(id, f, v, { quote: f.label + ' ' + v + f.unit, extraction: '原句' }),
    )
    s.docs.push(
      newDoc({
        id: 'sparse_d' + i,
        title: '样品登记',
        date,
        text: '样品' + i + '。' + values.map(c => c.quote).join('。'),
        claims: values,
        targets: [id],
      }),
    )
  }
  // Redundant constant measurements belong to different cohorts and
  // should not consume this cohort's joint-condition search.
  for (let batch = 0; batch < 10; batch++) {
    const fields = Array.from({ length: 5 }, (_, i) =>
      fieldFor('校准' + String.fromCharCode(0x5200 + batch * 5 + i), '刻', []),
    )
    for (let j = 0; j < 200; j++) {
      const id = 'aux_' + batch + '_' + j
      const e = { ...newEntity('辅助' + batch + '型' + j, '房源'), id }
      s.entities.push(e)
      const claims = fields.map(f => makeClaim(id, f, 7, { quote: f.label + ' 7刻', extraction: '原句' }))
      s.docs.push(
        newDoc({
          id: 'd_' + id,
          date,
          title: '校准表',
          targets: [id],
          text: id + '。' + claims.map(c => c.quote).join('。'),
          claims,
        }),
      )
    }
  }
  const { b } = run(s)
  assert.equal(b.stats.axes, 53)
  assert.equal(b.stats.jointExcluded, 0)
  const t = b.models.find(q => q.proposal.outcome.metric.key === right.key && q.proposal.model.joint)
  assert(t)
  assert.equal(t.vote.state, '支持复现')
})
test('低频但持续成对出现的跨资料用词，能从高频词之外补选并回查留出否定', () => {
  const s = forms(false, false, 0)
  const index = [0, 0]
  let seed = 821
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const dict = Array.from(
    { length: 178 },
    (_, i) => 'abc' + String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26)),
  )
  for (let i = 0; Math.min(...index) < 300; i++) {
    const id = 'terms_' + i
    const g = Number(heldOut('s:' + id))
    if (index[g] >= 300) continue
    const j = index[g]++
    s.entities.push({ ...newEntity('记录' + i, '房源'), id })
    const material = dict.filter(() => rnd() < 0.26).join(' ')
    for (let k = 0; k < 2; k++) {
      const touch = j < 25 ? (k ? (j % 4 === 0 ? '没有冻伤。' : '冻伤。') : '结冰。') : ''
      s.docs.push(
        newDoc({
          id: 'pair' + i + '-' + k,
          date,
          text: '虚构' + i + '。' + touch + (k ? '未附图。' : material),
          title: '原始记录',
          targets: [id],
        }),
      )
    }
  }
  const b = run(s).b
  assert(b.stats.language.promoted >= 2)
  const relation = b.phrases.find(
    t => [t.plan.a.word, t.plan.b.word].sort().join('|') === ['冻伤', '结冰'].sort().join('|'),
  )
  assert(relation)
  assert.equal(relation.vote.state, '支持复现')
  assert.equal(relation.across, 25)
  assert.equal(relation.negative, 7)
})

test('匿名资料只有独立单位也可形成待解释的文档关联，不猜测含义，不跨文档拼接', () => {
  const s = forms(false, false, 0)
  for (let i = 0; i < 200; i++)
    s.docs.push(
      newDoc({
        id: 'slot_' + i,
        title: '仪器' + i,
        date,
        text: '摘录' + i + '\n' + (i % 2 ? 15 : 64) + '枝格 | ' + (i % 2 ? 27 : 77) + '星格',
      }),
    )
  const { d, b } = run(s)
  assert.equal(b.stats.unlabeled, 2)
  const hit = b.models.find(m => m.vote.state === '支持复现')
  assert(hit)
  assert(hit.proposal.outcome.document)
  const card = present(d, b, { key: hit.proposal.key, direction: '越高越好' }).detail!.card
  assert.match(card.warning, /含义/)
  assert.equal(card.scoreable, false)
  assert.equal(conditionalTrial(d, b.part, hit, '越低越好').rows.length, 0)
  assert(!s.docs.some(t => t.claims.length))
  for (const doc of s.docs) doc.text += ' | 99星格'
  assert.equal(run(s).b.stats.unlabeled, 0)
})

test('按单位自主拟定跨量复算式，核查留出偏差，打乱留出值后拒绝，不能用于循环评分', () => {
  function experiment(permuted: boolean) {
    const s = forms(false, false, 0)
    const counts = [0, 0]
    for (let i = 0; Math.min(...counts) < 110; i++) {
      const id = 'formula_' + i
      const g = Number(heldOut('d:' + id))
      if (counts[g] >= 110) continue
      const j = counts[g]++
      const volume = 12 + ((j * 5) % 45)
      const rate = 8 + (j % 81)
      const reported = permuted && g ? 8 + ((j + 32) % 81) : rate + (g && j % 33 === 0 ? 15 : 0)
      const total = (rate * volume) / 100
      s.docs.push(
        newDoc({
          id,
          title: '匿名样品 ' + i,
          date,
          origin: '专用批次' + i,
          text:
            '索引' +
            i +
            '。总投料：' +
            total +
            '筐，批量：' +
            volume +
            '片，单片值：' +
            reported +
            '克/片。',
        }),
      )
    }
    return run(s)
  }
  const { b, d } = experiment(false)
  assert.equal(b.arithmetic.length, 1)
  const t = b.arithmetic[0]
  assert.equal(t.vote.state, '支持复现')
  assert.equal(t.plan.power, 2)
  assert.equal(t.plan.n, 110)
  assert.equal(t.agree, 106)
  assert.equal(t.values.length, 110)
  assert.equal(b.stats.consistent, 1)
  const answer = present(d, b, { key: t.plan.key, filter: '算式核对' })
  assert.equal(answer.total, 1)
  assert.equal(answer.detail!.card.scoreable, false)
  assert.equal(answer.detail!.evidence.total, 110)
  assert(answer.detail!.evidence.rows.every(r => r.role === '超出误差带' && r.refs.length === 3))
  const scrambled = experiment(true).b.arithmetic[0]
  assert.equal(scrambled.plan.power, 2)
  assert.equal(scrambled.plan.n, t.plan.n)
  assert.notEqual(scrambled.vote.state, '支持复现')
})
test('短字段表各自定位原句，一份记录一个待核对象，不会用共同小区或相同报价合并对象', () => {
  const s = forms(false, false, 0)
  const text =
    '所属小区：虚构风栖园（假想区-北洲）\n挂牌价：135万\n建筑面积：90㎡\n套内：72㎡\n单价：15000元/平米\n户型：3室2厅1卫'
  const cells = recordCells(text)!
  assert.equal(cells.length, 6)
  assert(cells.every(c => c.quote === text.slice(c.start, c.end)))
  const input = [0, 1].map(i =>
    newDoc({ title: '虚构表' + i, id: 'sheet_' + i, origin: '档' + i, date, text }),
  )
  const out = ingest(s, input)
  const rooms = out.entities.filter(e => e.kind === '房源')
  assert.equal(rooms.length, 2)
  assert.equal(new Set(rooms.map(e => e.parent)).size, 1)
  assert(rooms.every(e => e.generated && e.listingDoc))
  for (const d of out.docs) {
    const e = rooms.find(r => r.listingDoc === d.id)!
    assert.deepEqual(
      d.claims.map(c => c.label),
      ['挂牌价', '建筑面积', '套内面积', '单价', '标称户型'],
    )
    for (const c of d.claims) {
      assert.equal(c.target, e.id)
      assert.equal(c.check, '待核实')
      assert.equal(c.extraction, '原句')
      assert(cells.some(t => t.quote === c.quote))
      assert(!['bed', 'bedrooms', 'cost'].includes(c.key))
    }
  }
  const unsafe = [
    text + '\n挂牌价：90万',
    text + '\n备注：另一套',
    text + '\n小区：虚构南园',
    text + '\n状态：已下架',
    text.replace('135万', '135万起'),
    text.replace('建筑面积', '其他建筑面积'),
    text.replace('挂牌价', '总价'),
    text.replace('所属小区', '附近小区'),
    text.replace('135万', '130至135万'),
    text.replace('135万', '不是135万'),
    text.replace('套内：72㎡', '房号：501室'),
  ]
  for (const raw of unsafe)
    assert(!ingest(s, [newDoc({ text: raw, date })]).entities.some(e => e.listingDoc))
  const fromMarket = ingest(s, [
    newDoc({ text: text.replace('挂牌价', '总价'), date, channel: '房源平台' }),
  ])
  assert(fromMarket.entities.some(e => e.listingDoc))
  assert(!fromMarket.docs[0].claims.some(c => c.key === 'cost'))
})
test('反复并列在同一排的简短标签不冒充可推广的文本关系', () => {
  const s = forms(false, false, 0)
  for (let i = 0; i < 200; i++) {
    const shared = i % 2 === 0
    s.docs.push(
      newDoc({
        id: 'tagrow_' + i,
        date,
        title: '虚构单据' + i,
        text:
          '档案' +
          i +
          '\n' +
          (shared ? (i % 4 ? '蓝图 | 风声 | 树叶' : '树叶 | 蓝图 | 风声') : '岩石 | 湖泊'),
      }),
    )
  }
  const { b } = run(s)
  assert(b.stats.language.templates > 0)
  assert(!b.phrases.some(t => t.vote.state === '支持复现'))
})

test('相互可复算的新量即使都有方向也不重复自动计权，孤立派生量仍可单独试算', () => {
  const s = forms(false, false, 96)
  const axes = [fieldFor('总投入', '筐', []), fieldFor('样品数', '片', []), fieldFor('实耗', '克/片', [])]
  s.docs = s.entities.map((e, i) => {
    const n = 6 + (i % 13),
      r = 23 + (i % 17)
    const claims = axes.map((a, k) => {
      const v = [n * r, n, r][k]
      return makeClaim(e.id, a, v, { quote: a.label + v + a.unit, extraction: '原句' })
    })
    return newDoc({
      id: 'sample_' + i,
      title: e.name,
      date,
      origin: '虚构批次' + i,
      targets: [e.id],
      claims,
      text: e.name + '。' + claims.map(c => c.quote).join('。'),
    })
  })
  const d = decide(s, 1, { date })
  const candidates = () => d.candidates.map(c => ({ ...c, trial: true }))
  const both = cohort(s, d.official, candidates(), d.level)
  assert.equal(both.metrics.length, 2)
  assert(!both.metrics.some(m => m.key === axes[2].key))
  assert(both.held.some(h => h.key === axes[2].key && h.reason.includes('可复算')))
  const alone = cohort(
    s,
    d.official,
    candidates().filter(c => c.metric.key === axes[2].key),
    d.level,
  )
  assert.equal(alone.metrics[0].key, axes[2].key)
})
test('单条记录已有归属时，模型不能再把同一数值记给上级或给同一对象加一个新字段', () => {
  const text = '所属小区：虚构清霞里\n挂牌价：127万\n建筑面积：109㎡\n单价：11651元/平米\n户型：2室1厅'
  const init = forms(false, false, 0)
  const s = ingest(init, [newDoc({ title: '虚构登记簿', date, text })])
  const d = s.docs[0],
    before = d.claims.length
  const claim = d.claims.find(c => c.key === 'area')!
  const observations = [
    { target: '虚构清霞里', label: '建筑面积' },
    { target: '本条房源', label: '可用范围' },
  ].map(t => ({ ...t, value: 109, unit: '㎡', quote: claim.quote, condition: '', nature: '事实' as const }))
  const reading = { key: 'a', summary: '', nodes: [], observations, tags: [], links: [], ideas: [] }
  const merged = mergeReadings(asState([init.profile, ...s.entities, d]), d, [{ text, reading }], '虚构')
  assert.equal(merged.omitted, 2)
  assert.equal(merged.state.docs[0].claims.length, before)
})

function pairStudy(phrases: (i: number) => string[]) {
  const s = forms(false, false, 220)
  s.docs = s.entities.flatMap((e, i) =>
    phrases(i).map((v, j) =>
      newDoc({
        id: 'phrase_' + i + '_' + j,
        date,
        origin: '虚构凭据' + i + '_' + j,
        targets: [e.id],
        text: '档号' + i + '-' + j + '。' + v,
      }),
    ),
  )
  return run(s)
}
test('所有共提都是否定时仅保留可核查线索，剔除整组后严格口径须有证据', () => {
  const { b, d } = pairStudy(i => (i % 3 === 0 ? ['过热。', '没有磨损。'] : ['良好。', '完好。']))
  const t = b.phrases.find(
    t => [t.plan.a.word, t.plan.b.word].sort().join('|') === ['磨损', '过热'].sort().join('|'),
  )!
  assert(t)
  assert.equal(t.negative, t.both)
  assert.equal(t.clear.both, 0)
  assert.equal(t.clear.total, t.total - t.both)
  assert.equal(t.vote.state, '证据不足')
  assert(t.allP < 0.001 && t.clearP > 0.99)
  assert.equal(t.vote.p, Math.max(t.allP, t.clearP))
  assert.match(present(d, b, { key: t.plan.key }).detail!.card.proof, /两种口径/)
})
test('同对象多篇资料的首次命中不应遮蔽惯用短语，语法前缀不等同于事件', () => {
  const { b } = pairStudy(i =>
    i % 3 === 0
      ? ['本次交接。', '车间已交接。观察到震动。']
      : i % 4 === 0
        ? ['交接。', '完好。']
        : ['良好。', '完好。'],
  )
  assert(
    !b.phrases.some(
      t => [t.plan.a.word, t.plan.b.word].sort().join('|') === ['交接', '车间'].sort().join('|'),
    ),
  )
  assert(b.stats.language.templates > 0)
  assert(b.stats.language.operators > 0)
  assert(!b.phrases.some(t => [t.plan.a.word, t.plan.b.word].includes('观察')))
})

test('语气成分与名词粘在一起时，否定不能形成第二条肯定发现，名词本身必须有独立证据', () => {
  const { b } = pairStudy(i =>
    i % 3 === 0 ? ['闷热。', ['潮气。', '未发现潮气。', '有潮气。'][(i % 5) % 3]] : ['通风。', '清爽。'],
  )
  const link = b.phrases.find(
    t => [t.plan.a.word, t.plan.b.word].sort().join('|') === ['闷热', '潮气'].sort().join('|'),
  )!
  assert(link && link.negative > 0)
  assert.equal(link.both, link.negative + link.clear.both)
  assert(!b.phrases.some(t => [t.plan.a, t.plan.b].some(a => ['未发现潮气', '有潮气'].includes(a.word))))
  const { b: oth } = pairStudy(i => (i % 3 === 0 ? ['风声。', '尚未迁移。'] : ['另存。', '摘要。']))
  assert(
    !oth.phrases.some(
      t => [t.plan.a.word, t.plan.b.word].some(w => w.includes('迁移')) && t.vote.state === '支持复现',
    ),
  )
})

test('早期拟合不能接触后期留出，同一对象跨界排除；混合期间通过也不能忽视后期反转', () => {
  function sample(reverse: boolean) {
    const s = forms(false, false, 440)
    const ix = [0, 0]
    for (const [i, e] of s.entities.entries()) {
      const h = Number(heldOut('s:' + e.id)),
        j = ix[h]++
      const late = j % 10 >= (h ? 7 : 6)
      const [a, b] = s.docs.slice(i * 2, i * 2 + 2)
      a.date = b.date = late ? '2035-01-07' : '2035-01-02'
      if (late && h && reverse) {
        const c = b.claims[0],
          old = c.quote
        c.value += j % 2 ? -60 : 60
        c.quote = right.label + ' ' + c.value + right.unit
        b.text = b.text.replace(old, c.quote)
      }
      if (late && j % 17 === 0)
        s.docs.push(
          newDoc({ id: 'other_' + i, date: '2035-01-01', targets: [e.id], text: '跨界附报' + i + '。' }),
        )
    }
    return run(s)
  }
  const good = sample(false),
    bad = sample(true)
  for (const { t } of [good, bad]) {
    assert.equal(t!.vote.state, '支持复现')
    assert.equal(t!.time!.cut, '2035-01-02')
    assert(t!.time!.overlap > 0)
    assert(t!.time!.result!.valid >= 30)
  }
  assert.deepEqual(good.t!.time!.result!.proposal.model, bad.t!.time!.result!.proposal.model)
  assert.equal(good.t!.time!.result!.vote.state, '支持复现')
  assert.equal(good.t!.time!.blocked, false)
  assert.equal(bad.t!.time!.blocked, true)
  assert.equal(bad.t!.time!.result!.vote.state, '反向或变差')
  const page = present(bad.d, bad.b, {
    key: bad.t!.proposal.key,
    direction: '越低越好',
    evidence: '后期反例',
  }).detail!
  assert.equal(page.card.scoreable, false)
  assert.match(page.card.timeProof!, /反向或变差/)
  assert.equal(page.trial!.rows.length, 0)
  assert.equal(page.evidence.total, bad.t!.time!.result!.losses)
  assert(page.evidence.rows.every(t => t.role === '反例' && t.refs.every(r => r.date === '2035-01-07')))
  assert.equal(
    present(bad.d, bad.b, { key: bad.t!.proposal.key, evidence: '后期支持' }).detail!.evidence.total,
    0,
  )
  assert.equal(run(forms()).t!.time, undefined)
})

test('否定语法在名词前的不同分词方式均不能作为独立事件假设', () => {
  const { b } = pairStudy(i =>
    i % 3 === 0
      ? [
          '油污。',
          ['没有发现沙粒。', '未发现沙粒。', '并无沙粒。', '否认存在沙粒。', '尚未发现沙粒。'][i % 5],
        ]
      : ['安静。', '树荫。'],
  )
  assert(
    !b.phrases.some(t => t.vote.state === '支持复现' && [t.plan.a, t.plan.b].some(a => a.word === '油污')),
  )
})

test('否定、时态和谓词作为组合处理，语法操作符不得独立成为所指的现象', () => {
  const phrases = [
    '从未再次发生',
    '没有明显的',
    '未曾经确认',
    '并未一直存在',
    '没有发现过',
    '不曾实际遇到',
    '未曾发现',
  ]
  const units = phrases.map((head, i) => ({
    id: 'ex_' + i,
    subject: '',
    test: false,
    docs: [newDoc({ date, text: '检测。' + head + '磨损。' })],
  }))
  const hits = scan({ units }, ['磨损']).get('磨损')!
  assert.equal(hits.size, phrases.length)
  for (const hit of hits.values()) assert.equal(hit.stance, '否定线索', hit.quote)
  const fixture = pairStudy(i =>
    i % 3 ? ['车间。', '日常。'] : ['异响。', phrases[i % phrases.length] + '磨损。'],
  )
  assert(
    !fixture.b.phrases.some(
      t => t.vote.state === '支持复现' && [t.plan.a.word, t.plan.b.word].includes('异响'),
    ),
  )
})

test('显式标量的完整单位优先，已知单位的词头不能截断陌生量纲或旧引文', () => {
  for (const [label, short, long] of [
    ['档幅', '元', '元阶'],
    ['束流', 'm', 'mA'],
    ['迹宽', '秒', '秒格'],
    ['盘数', '个', '个次'],
    ['亮度', '度', '度环'],
    ['漏度', 'kg', 'kg/m³'],
    ['脉度', '分', '分环'],
  ]) {
    const quote = label + '：17 ' + long
    assert.equal(literalReading(quote)!.unit, long)
    const cells = measurements(quote, [], 'v')
    assert.deepEqual(
      cells.map(c => [c.unit, c.value]),
      [[long, 17]],
      quote,
    )
    assert(truncatedUnit(quote, 17, short))
    const doc = newDoc({ text: quote, date })
    const claim = makeClaim('v', fieldFor(label, short, []), 17, { quote, extraction: '原句' })
    assert.equal(isGrounded({ claim, doc, skip: '', origin: '虚构' }), false)
  }
  for (const [unit, expected] of [
    ['平方米', '㎡'],
    ['元/平米', '元/㎡'],
    ['万元', '万'],
    ['分贝', 'dB'],
    ['公里', 'km'],
  ]) {
    assert.equal(literalReading('试量：13' + unit)?.unit, expected)
    assert.equal(truncatedUnit('试量：13' + unit, 13, expected), false)
  }
  for (const invalid of [
    '跨度：1到3米',
    '批量：31个左右',
    '户型：4室2厅',
    '时段：3年5月',
    '限额：32万元以上',
    '借款：10万起',
  ])
    assert.equal(literalReading(invalid), undefined)
})
test('模型即使只引到词头也不能把较长单位的数值记入短单位', () => {
  const s = forms(false, false, 1),
    e = s.entities[0]
  const text = '合幅：13 mA'
  const d = newDoc({ text, date, targets: [e.id] })
  s.docs = [d]
  for (const quote of [text, '合幅：13 m']) {
    const observations = [
      {
        target: e.name,
        label: '合幅',
        value: 13,
        unit: 'm',
        quote,
        condition: '',
        nature: '事实' as const,
      },
    ]
    const reading = { key: 'a', nodes: [], summary: '', tags: [], observations, links: [], ideas: [] }
    const merged = mergeReadings(s, d, [{ reading, text }], '虚构')
    assert.equal(merged.state.docs[0].claims.length, 0)
  }
})

test('合并展示只改变阅读顺序，保留不同方向和时段的全部结果与图表', () => {
  const { b, d } = run(forms())
  const all = present(d, b)
  const compact = present(d, b, { filter: '按变量合并' })
  assert(all.total > compact.total)
  assert.equal(compact.stats.tested, all.stats.tested)
  const first = compact.rows.find(r => r.related)!
  assert(first)
  const item = present(d, b, { key: first.key }).detail!
  assert(item.alternatives.length >= 1)
  const other = present(d, b, { key: item.alternatives[0].key }).detail!
  assert(other.alternatives.some(r => r.key === first.key))
  assert('chart' in item && item.chart)
  assert.equal(item.chart.cells.length, 2)
  const cells = item.chart.cells
  assert.equal(
    cells.reduce((a, c) => a + c.train + c.seen, 0),
    144,
  )
  for (const c of cells) for (const v of [c.refBar, c.testBar]) assert(v >= 0 && v <= 100)
  assert.equal(present(d, b, { filter: '按变量合并', q: right.label }).total, all.total)
})

test('名称与单位只屏蔽结构位置，原名和独立用法仍可检索，另一个对象的别名不能触发过滤', () => {
  const e = newEntity('橙色灯塔', '房源')
  e.aliases = ['古旧工厂']
  const doc = newDoc({
    text: '橙色灯塔。古旧工厂。读数 25 米格。另有一座灯塔需要检修。米格在这里是人名。',
    date,
  })
  const unit = { id: 'k', subject: e.id, test: false, docs: [doc] }
  const terms = ['灯塔', '工厂', '米格']
  const raw = scan({ units: [unit] }, terms)
  const guard = structureGuard([e])
  const filtered = scan({ units: [unit] }, terms, guard.allow)
  assert.equal(raw.get('工厂')!.size, 1)
  assert.equal(filtered.get('工厂')!.size, 0)
  for (const t of ['灯塔', '米格']) {
    assert.equal(raw.get(t)!.get(unit.id)!.at, doc.text.indexOf(t))
    assert.equal(filtered.get(t)!.get(unit.id)!.at, doc.text.lastIndexOf(t))
  }
  assert.deepEqual(guard.counts, { identity: 2, suffix: 1, field: 0 })
  const other = structureGuard([e])
  assert.equal(scan({ units: [{ ...unit, subject: 'other' }] }, terms, other.allow).get('工厂')!.size, 1)
})

test('反复出现的表达框架使口径待核，不静默合并多个量，也不覆盖已采纳的定义', () => {
  const base = [
    ['融化长度', '格'],
    ['充能幅度', '束'],
    ['启用期限', '轮'],
  ].map(([label, unit]) => fieldFor(label, unit, []))
  const long = base.map(m => fieldFor('巡查员甲记下的' + m.label, m.unit, []))
  const rare = fieldFor('雨季' + base[0].label, base[0].unit, [])
  const other = fieldFor('巡查员甲记下的' + base[1].label, '册', [])
  const after = base.map(m => fieldFor(m.label + '查得', m.unit, []))
  assert.equal(repeatedFrames([...base, ...long.slice(1)], new Set()).size, 0)
  const held = repeatedFrames([...base, ...long, ...after, rare, other], new Set([long[0].key]))
  assert.equal(held.size, 5)
  assert(!held.has(rare.key) && !held.has(other.key) && !held.has(long[0].key))
  assert.equal(held.get(long[1].key)!.shorter, base[1].label)
  assert.equal(held.get(after[1].key)!.wrapper, '…查得')
})

test('短模板的变化编号无法作为两个概念相互验证', () => {
  const { b } = pairStudy(i =>
    i % 3 === 0
      ? ['定点' + (i % 2 ? '巨轮' : '古石') + (13000 + i) + '登记。', '填写完毕。']
      : ['平稳。', '填写完毕。'],
  )
  assert(
    !b.phrases.some(
      t => [t.plan.a.word, t.plan.b.word].sort().join('|') === ['定点', '登记'].sort().join('|'),
    ),
  )
})

test('长度读数的词尾不会产生第二个地点，量纲前缀保留且不折算', () => {
  const p = makeProfile('虚构演算域')
  p.metrics = []
  for (const [label, unit, expected] of [
    ['位移', '英里', '英里'],
    ['航程', '海里', '海里'],
    ['回程', '公里', 'km'],
    ['砝码质量', '毫克', '毫克'],
    ['储量', '千克', '千克'],
    ['峰值负载', '千伏', '千伏'],
    ['峰值耗电', '千瓦时', '千瓦时'],
    ['驱动频率', '兆赫兹', '兆赫兹'],
    ['流速', '米/秒', '米/秒'],
    ['样品体积', '微升', '微升'],
  ]) {
    const text = '项目：星桥铸坊。' + label + '是57.5' + unit + '。'
    const r = ingest(asState([p]), [newDoc({ text, date })])
    assert.deepEqual(
      r.entities.map(e => e.name),
      ['星桥铸坊'],
      text,
    )
    assert.deepEqual(
      r.docs[0].claims.map(c => [c.target, c.label, c.value, c.unit]),
      [[r.entities[0].id, label, 57.5, expected]],
      text,
    )
  }
  const named = ingest(asState([p]), [newDoc({ text: '项目：漫谷三里。', date })])
  assert.deepEqual(
    named.entities.map(e => e.name),
    ['漫谷三里'],
  )
})
test('同一修饰语轮番修饰两种现象，缺少独立使用时不重复提名，有独立证据时保留', () => {
  const trial = (independent: boolean) =>
    pairStudy(i => {
      const event = i % 3 === 0
      const modifier = i % 4 === 0
      const extra = independent && modifier ? '补录。' : ''
      return event
        ? [
            (i % 2 === 0 && modifier ? '补录' : '') + '卷边。' + extra,
            (i % 5 === 0 ? '补录' : '') + '翘曲。',
          ]
        : ['正常。' + extra, '完好。']
    })
  const { b } = trial(false)
  assert(b.stats.language.nested > 0)
  assert(!b.phrases.some(t => t.plan.a.word === '补录' || t.plan.b.word === '补录'))
  assert(trial(true).b.phrases.some(t => t.plan.a.word === '补录' || t.plan.b.word === '补录'))
})

test('猜测表达等价时分开做敏感性分析，原读数不变，合并后即使通过也不得打分', () => {
  const s = forms(false, false, 360)
  const third = fieldFor('材料直径', '寸', [])
  const axes = [left, right, third]
  for (const [i, e] of s.entities.entries()) {
    const n = (i % 19) + 7
    const quote = third.label + ' ' + n + third.unit
    s.docs.push(
      newDoc({
        id: 'depth_' + i,
        date,
        targets: [e.id],
        origin: '测试台来源' + i,
        text: '虚构编号' + e.id + '。' + quote,
        claims: [makeClaim(e.id, third, n, { quote, extraction: '原句' })],
      }),
    )
  }
  for (const doc of s.docs) {
    const c = doc.claims[0],
      i = Number(c.target.split('_')[1])
    const col = axes.findIndex(a => a.key === c.key)
    if ((i + col) % 3 === 0) continue
    const alt = fieldFor('班次记录的' + c.label, c.unit, [])
    const quote = alt.label + ' ' + c.value + alt.unit
    doc.text = '虚构编号' + c.target + '。' + quote
    doc.claims = [makeClaim(c.target, alt, c.value, { quote, extraction: '原句' })]
  }
  // Leave a substantial, independently observed subset of strict pairs.
  for (const doc of s.docs) {
    const c = doc.claims[0],
      i = Number(c.target.split('_')[1])
    if (i % 3 !== 0 || !c.label.startsWith('班次记录的')) continue
    const v = axes.find(a => a.unit === c.unit)!
    const quote = v.label + ' ' + c.value + v.unit
    doc.text = '虚构编号' + c.target + '。' + quote
    doc.claims = [makeClaim(c.target, v, c.value, { quote, extraction: '原句' })]
  }
  const key = 'unit_10'
  const quote = left.label + ' 55' + left.unit
  s.docs.push(
    newDoc({
      id: 'other10',
      date,
      targets: [key],
      origin: '异口径同对象',
      text: quote,
      claims: [makeClaim(key, left, 55, { quote, extraction: '原句' })],
    }),
  )
  const before = JSON.stringify(s)
  const { b, d } = run(s)
  assert.equal(JSON.stringify(s), before)
  assert.equal(b.stats.explored.widened, 3)
  assert.equal(b.stats.explored.conflicts, 1)
  const t = b.models.find(
    t =>
      t.strict &&
      t.proposal.cause.type === '数值' &&
      t.proposal.cause.axis.metric.key === left.key &&
      t.proposal.outcome.metric.key === right.key,
  )!
  assert(t && t.strict && t.valid > t.strict.total && t.strict.total >= 10)
  assert.equal(t.vote.state, '支持复现')
  assert(
    !t.proposal.cause || t.proposal.cause.type !== '数值' || !t.proposal.cause.axis.points.has('s:' + key),
  )
  const comparison = conditionalTrial(d, b.part, t, '越低越好')
  assert.equal(comparison.rows.length, 0)
  assert.match(comparison.hold!, /口径/)
  const card = present(d, b, { key: t.proposal.key }).detail!.card
  assert.equal(card.scoreable, false)
  assert.match(card.proof, /直接留出/)
  assert(b.models.some(x => !x.strict && x.vote.state === '支持复现'))
  for (const doc of s.docs) {
    const c = doc.claims[0]
    if (c.key !== right.key || !heldOut('s:' + c.target) || Number(c.target.split('_')[1]) % 3 !== 0)
      continue
    const n = 78 - c.value
    const quote = right.label + ' ' + n + right.unit
    doc.text = '虚构编号' + c.target + '。' + quote
    doc.claims = [makeClaim(c.target, right, n, { quote, extraction: '原句' })]
  }
  const changed = run(s).b.models.find(r => r.proposal.key === t.proposal.key)!
  assert.deepEqual(changed.proposal.model, t.proposal.model)
  assert.notEqual(changed.vote.state, '支持复现')
  assert(changed.strict && changed.strict.after > changed.strict.before)
})

test('独立的数值声明和约数不能靠声明前缀制造文字事件，不屏蔽另一句里的线索', () => {
  const guard = structureGuard([])
  const doc = newDoc({ text: '装配距离约10千米。电量测得 50毫安。装配检查不合格。', date })
  const part = { units: [{ id: 'unit', subject: 'q', test: false, docs: [doc] }] }
  const hits = scan(part, ['装配', '电量', '距离', '测得'], guard.allow)
  assert.equal(hits.get('装配')!.get('unit')!.at, doc.text.lastIndexOf('装配'))
  for (const t of ['电量', '距离', '测得']) assert(!hits.get(t)!.size)
})

test('可选字段的空值只影响该字段，主体、金额、状态和不确定描述不能略过', () => {
  const s = forms(false, false, 0)
  const review = (more: string, price = '挂牌价：77万', title = '社区：虚构铸石苑') =>
    ingest(s, [newDoc({ date, text: [title, price, '建面：80平方米', '户型：二室', more].join('\n') })])
  for (const other of ['通达方式：暂无数据', '电梯数：未提供', '装潢：不详', '套内：—']) {
    const r = review(other)
    assert.equal(r.entities.filter(e => e.listingDoc).length, 1, other)
    assert(!r.docs[0].claims.some(c => c.quote.includes(other)))
  }
  for (const bad of [
    review('在售状态：暂无数据'),
    review('说明：暂无'),
    review('车位：暂无，是另一套'),
    review('配套：待定', '挂牌价：待定'),
    review('公摊：无数据', undefined, '小区：不详'),
  ])
    assert(!bad.entities.some(e => e.listingDoc))
})

test('物理部件、总量与分母的角色不能互换', () => {
  assert(!incompatibleRole('登记条目 / 数量15杯 / 81克', '质量', '克', 81))
  assert(!incompatibleRole('挂牌80万元 / 54平', '面积', '㎡', 54))
  assert(!incompatibleRole('方向 / 23米', '宽度', 'm', 23))
  assert(incompatibleRole('水箱存量：少量/80升', '存量', '升', 80))
  assert(incompatibleRole('水箱剩余：15升 / 82升', '剩余', '升', 82))
  assert(!incompatibleRole('水箱剩余：15升 / 82升', '剩余', '升', 15))
  assert(incompatibleRole('楼层：中楼层 / 27层', '所在楼层', '层', 27))
  assert(incompatibleRole('所在楼层：第6层，共23层', '所在楼层', '层', 23))
  assert(!incompatibleRole('所在楼层：第6层，共23层', '总层数', '层', 23))
  assert(!incompatibleRole('仪表：十格', '数值', '格', 10))
})

test('只靠一个探索项时，直接观测可比较两种相反偏好，端点不漂移，方向不会写回', () => {
  const s = forms(false, false, 240)
  const trial = fieldFor('建筑面积', '㎡', [])
  for (const [i, doc] of s.docs.entries()) {
    const c = doc.claims[0]
    const v = i >> 1
    const n = i % 2 === 0 ? v + 1 : v === 0 ? 1000 : v === 239 ? 5 : 160
    const f = i % 2 === 0 ? trial : right
    const quote = f.label + ' ' + n + f.unit
    doc.text = c.target + '。' + quote
    doc.claims = [makeClaim(c.target, f, n, { quote, extraction: '原句' })]
  }
  const before = JSON.stringify(s)
  const { b, d } = run(s)
  assert.equal(d.scope.metrics.length, 1)
  assert.match(d.reason, /单项对照/)
  const cases = tradeoffs(d, b)
  assert.equal(cases.length, 1)
  assert.equal(cases[0].coverage, 240)
  const [less, more] = cases[0].scenarios
  assert.equal(less.threshold, null)
  assert.equal(less.first, less.original)
  assert.equal(more.original, 'unit_239')
  assert(more.threshold && more.threshold > 0 && more.threshold < 0.5)
  assert.equal(more.first, 'unit_238')
  const example = more.examples.find(v => v.id === 'unit_238')!
  const originally = more.examples.find(v => v.id === 'unit_239')!
  const cut = more.threshold
  assert(
    Math.abs(
      (1 - cut) * example.base +
        cut * example.score -
        ((1 - cut) * originally.base + cut * originally.score),
    ) < 1e-7,
  )
  assert.equal(example.refs.length, 2)
  assert.equal(present(d, b).tradeoffs[0].scenarios[1].first, more.first)
  assert.equal(JSON.stringify(s), before)
  s.profile.metrics = [makeMetric(trial.key, trial.label, trial.unit, 240, 1, 2, { levels: ['房源'] })]
  const official = run(s)
  assert.equal(tradeoffs(official.d, official.b).length, 0)
})

test('同一短句和跨资料命中混合时，少数独立命中不能借局部句式放大', () => {
  const mixed = pairStudy(i =>
    i % 4 === 0
      ? ['低频' + (i % 8 ? '有' : '伴有') + '杂音。', '安稳。']
      : [1, 9, 21].includes(i)
        ? ['低频。', '杂音。']
        : i % 6 === 0
          ? ['低频。', '安稳。']
          : ['亮度。', '安稳。'],
  )
  const v = mixed.b.phrases.find(
    t => [t.plan.a.word, t.plan.b.word].sort().join(',') === ['低频', '杂音'].sort().join(','),
  )
  assert(v)
  assert(v.both > v.separate.both && v.together > 0)
  assert(v.allP < 0.05)
  assert.equal(v.separate.both, v.across)
  assert.notEqual(v.vote.state, '支持复现')
  assert.equal(v.vote.p, Math.max(v.allP, v.clearP, v.separateP))
  const separated = pairStudy(i => (i % 4 === 0 ? ['低频。', '杂音。'] : ['亮度。', '安稳。']))
  assert(
    separated.b.phrases.some(
      t =>
        t.vote.state === '支持复现' &&
        t.together === 0 &&
        t.separate.both === t.both &&
        [t.plan.a.word, t.plan.b.word].includes('低频'),
    ),
  )
})

test('口语方位短句不会让读数多出另一个候选归属，明示的项目名仍可用', () => {
  const s = forms(false, false, 0)
  for (const note of ['备忘还在群里', '原件存我这里', '前天带回家里', '等在你那里']) {
    const text = '项目：墨锻工坊。' + note + '。轨道间距51厘米。'
    const r = ingest(s, [newDoc({ text, date })])
    assert.deepEqual(
      r.entities.map(e => e.name),
      ['墨锻工坊'],
      text,
    )
    assert.deepEqual(
      r.docs[0].claims.map(c => [c.target, c.value]),
      [[r.entities[0].id, 51]],
      text,
    )
  }
  const direct = ingest(s, [newDoc({ text: '项目：竹林深里。', date })])
  assert.equal(direct.entities[0].name, '竹林深里')
})

test('文字归纳需要可比的记录机会，有量测的散记不和闲聊混为对照', () => {
  const s = forms(false, false, 0)
  s.docs = Array.from({ length: 1200 }, (_, i) => {
    const k = i % 12
    const text = k < 3 ? '附页完整。' : '说明待查。'
    const tail = k === 0 || k === 1 || k === 3 ? '已经复印。' : '重新登记。'
    return newDoc({
      id: 'prose_' + i,
      date,
      origin: '手记来源' + i,
      text: '页次' + i + '。' + (k < 4 ? text + '外壳宽度' + (110 + i) + '毫米。' + tail : '周末再联络。'),
    })
  })
  const { b } = run(s)
  assert.equal(b.part.units.filter(u => !u.subject && u.form === '含读数的资料').length, 400)
  assert.equal(b.part.units.filter(u => !u.subject && u.form === '普通叙述').length, 800)
  assert(
    !b.phrases.some(
      t =>
        [t.plan.a.word, t.plan.b.word].sort().join('|') === ['附页', '复印'].sort().join('|') &&
        t.vote.state === '支持复现',
    ),
  )
  const positive = pairStudy(i =>
    i % 3 === 0 ? ['附页完整。', '已经复印。'] : ['说明待查。', '重新登记。'],
  )
  assert(
    positive.b.phrases.some(
      t =>
        [t.plan.a.word, t.plan.b.word].sort().join('|') === ['附页', '复印'].sort().join('|') &&
        t.vote.state === '支持复现',
    ),
  )
})

test('引用外反查按全部无序对计数，与枚举结果一致，不把平局算作反转', () => {
  for (let n = 0; n < 78; n++) {
    const rows = Array.from({ length: n }, (_, i) => ({
      id: 'r' + i,
      x: ((11 * i * i + n) % 23) / 3,
      y: ((i * i + 13 * i + n) % 19) - 6,
    }))
    const result = countOrders(rows)
    let rising = 0,
      falling = 0,
      tied = 0
    for (const [i, a] of rows.entries())
      for (const b of rows.slice(0, i)) {
        const p = (a.x - b.x) * (a.y - b.y)
        if (!p) tied++
        else if (p > 0) rising++
        else falling++
      }
    assert.deepEqual([result.rising, result.falling, result.tied], [rising, falling, tied])
    assert.equal(!!result.down, !!falling)
    assert.equal(!!result.up, !!rising)
    if (result.down) assert(result.down[0].x < result.down[1].x && result.down[0].y > result.down[1].y)
    if (result.up) assert(result.up[0].x < result.up[1].x && result.up[0].y < result.up[1].y)
    assert.deepEqual(countOrders(rows.reverse()), result)
  }
  const big = countOrders(
    Array.from({ length: 100000 }, (_, i) => ({ id: String(i), x: 100000 - i, y: i })),
  )
  assert.equal(big.falling, 4999950000)
})
test('从模型引用读数另提严格顺序问题，全库找反例，不复用原件、跨日或以配对票数打分', () => {
  const s = forms()
  const seed = s.entities.filter(e => !heldOut('s:' + e.id)).slice(0, 2)
  const ids = seed.map(e => e.id)
  const refs = s.docs.filter(d => ids.includes(d.targets[0]))
  assert.equal(refs.length, 4)
  const f: Finding = {
    title: '回响宽度可能与投入介质有关吗？',
    body: '再核实',
    action: '控制操作条件后复测',
    subjects: ids,
    type: '模型研判',
    priority: 55,
    anchors: refs.map(doc => ({
      doc: doc.id,
      subject: doc.title,
      role: '支持',
      quote: doc.claims[0].quote,
      date,
    })),
  }
  const other = s.docs.filter(d => !ids.includes(d.targets[0]))
  s.docs.push({ ...structuredClone(refs[0]), id: 'copy' })
  other[0].date = '2035-01-07'
  const prev = run(s)
  const { d, b } = run(s, [f])
  assert.deepEqual(d.result.ready, prev.d.result.ready)
  assert.equal(b.stats.tested, prev.b.stats.tested)
  const c = b.challenges[0],
    o = c.comparison!
  assert(o)
  assert.equal(o.seed, 2)
  assert(o.higher)
  assert.equal(o.available, 141)
  assert.equal(o.skipped, 1)
  assert.equal(o.matches + o.reversals + o.tied, (141 * 140) / 2)
  assert(o.reversals > 0 && o.matches > 0 && o.tied > 0)
  const card = present(d, b, { key: c.key }).detail!
  assert.equal(card.card.scoreable, false)
  assert.equal(card.card.adjusted, null)
  assert.equal(card.evidence.rows[0].role, '反例')
  assert.equal(card.evidence.rows[0].refs.length, 4)
  assert(
    card.evidence.rows[0].refs.every(
      r => r.date === date && !refs.some(t => r.doc === t.id) && r.doc !== 'copy',
    ),
  )
  assert(!run(s, [{ ...f, anchors: f.anchors.slice(1) }]).b.challenges[0].comparison)
  refs[0].date = '2035-01-07'
  assert(!run(s, [f]).b.challenges[0].comparison)
})
test('惯用表达在同一句联用时明确标注局限，跨资料的独立线索不受影响', () => {
  const evaluate = (same: boolean) => {
    const run = pairStudy(i =>
      i % 3 === 0
        ? same
          ? [i % 2 ? '过热，填写单据后发现磨损。' : '过热，复测时观察到磨损。']
          : ['过热。', '发现磨损。']
        : same
          ? ['无异常。']
          : ['平稳。', '完好。'],
    )
    const v = run.b.phrases.find(
      t => [t.plan.a.word, t.plan.b.word].sort().join('|') === ['磨损', '过热'].sort().join('|'),
    )!
    assert(v)
    assert.equal(v.vote.state, '支持复现')
    const sheet = present(run.d, run.b, { key: v.plan.key }).detail!
    assert.equal(v.sentence.sensitive, same)
    assert.equal(sheet.card.scoreable, false)
    if (same) {
      assert.equal(v.sentence.both, 0)
      assert.equal(sheet.card.metric, '共提对句式敏感')
      assert.equal(sheet.evidence.rows[0].role, '同句用词')
    }
  }
  evaluate(true)
  evaluate(false)
})
