import test from 'node:test'
import assert from 'node:assert/strict'
import { ingest } from '../src/engines/cognition/intake.ts'
import {
  asState,
  newDoc,
  makeProfile,
  validate,
  toItems,
  day,
  newEntity,
  makeClaim,
} from '../src/core/model.ts'
import { analyze, reasonInactive, valueLabel } from '../src/core/engine.ts'
import { decide } from '../src/engines/decision/index.ts'
import { mergeReadings } from '../src/backend/ai/linker.ts'
import { importRows } from '../src/core/extract.ts'

function sample(text: string) {
  const s = asState([makeProfile()])
  for (const m of s.profile.metrics) {
    m.weight = 0
    if (m.key === 'bed') {
      m.limit = 4
      m.weight = 10
    }
  }
  const data = ingest(s, [newDoc({ title: '虚构样本', text: '星棠湾 2 栋 701，' + text + '。' })])
  s.docs.push(...data.docs)
  s.entities.push(...data.entities)
  validate(toItems(s))
  return s
}

test('房型 · 实际卧室总数是独立可用数的上界，不能直接当分值', () => {
  const s = sample('户型 4 室 2 厅，实际只有 3 间卧室，另 1 间是书房')
  const c = decide(s, 1, { mode: '探索' }).result.rows[0].cells[0]
  assert.equal(c.gate, '拦截')
  assert.equal(valueLabel(c), '至多 3室')
  assert.equal(c.score, null)
  assert.equal(c.used[0].claim.quote, '实际只有 3 间卧室')
  assert.equal(analyze(s).rows[0].gate, '待核')
  s.docs[0].claims.forEach(c => (c.check = '已核实'))
  assert.equal(analyze(s).rows[0].gate, '拦截')
  s.docs[0].inactiveAt = Date.now()
  assert.equal(analyze(s).rows.length, 0)
  for (const text of [
    '3+1房可改四房',
    '4室2厅2卫',
    '已有四间卧室',
    '四房',
    '四室',
    '有4间卧室和独立卫生间',
    '可改为4个独立卧室',
    '需要四个独立卧室',
  ]) {
    const s = sample(text)
    assert.equal(analyze(s, { estimate: true }).rows[0].gate, '待核', text)
    assert(!s.docs[0].claims.some(c => c.key === 'bed'), text)
  }
  for (const text of ['4个独立卧室', '四间独立卧室', '独立卧室数量为4间']) {
    const s = sample(text)
    assert.equal(analyze(s, { estimate: true }).rows[0].gate, '通过', text)
    assert.equal(analyze(s).rows[0].gate, '待核')
  }
  const conflict = sample('实际只有3间卧室，4个独立卧室')
  assert.equal(analyze(conflict, { estimate: true }).rows[0].cells[0].flag, '冲突')
})
test('口径 · 不自行换算年份、房龄、面积、价格或把过期房龄当现状', () => {
  const s = sample(
    '建筑面积104平，套内面积91平，户型四室，挂牌价188万，成交价179万，2021年建成，2023年交付，房龄5年',
  )
  const d = s.docs[0]
  assert.deepEqual(Object.fromEntries(d.claims.map(c => [c.key, c.value])), {
    area: 104,
    insideArea: 91,
    layoutRooms: 4,
    quote: 188,
    sold: 179,
    builtYear: 2021,
    handoverYear: 2023,
    buildingAge: 5,
  })
  assert.match(
    reasonInactive(
      d,
      day(366),
      d.claims.find(c => c.key === 'buildingAge'),
    ),
    /房龄/,
  )
  assert(
    !sample('2028年预计交付，95平，挂牌价180万，不含税费').docs[0].claims.some(c =>
      ['cost', 'area', 'handoverYear'].includes(c.key),
    ),
  )
})
test('房型 · 模型截取户型数字、历史误标和表格户型均不能证明独立卧室', () => {
  const p = makeProfile(),
    e = newEntity('虚构房源甲', '房源')
  const m = p.metrics.find(m => m.key === 'bed')!
  m.limit = 4
  const d = newDoc({ text: '虚构房源甲，户型4室2厅。', targets: [e.id] })
  const s = asState([p, e, d])
  const observation = {
    target: e.name,
    label: m.label,
    value: 4,
    unit: '室',
    quote: '户型4室2厅',
    condition: '',
    nature: '事实' as const,
  }
  const r = mergeReadings(
    s,
    d,
    [
      {
        text: d.text,
        reading: {
          key: 'a',
          summary: '',
          nodes: [],
          observations: [observation],
          tags: [],
          links: [],
          ideas: [],
        },
      },
    ],
    'synthetic',
  )
  assert.equal(r.omitted, 1)
  d.claims = [makeClaim(e.id, m, 4, { quote: observation.quote, extraction: '原句' })]
  assert.equal(analyze(s, { estimate: true }).rows[0].gate, '待核')
  const imported = importRows([{ 房源: '虚构乙', 户型: '4室' }], s, '', '', '', true)
  assert.equal(imported.docs[0].claims[0].key, 'layoutRooms')
  const columns = importRows(
    [{ 房源: '虚构丙', 卧室数量: '4室', 独立卧室数量: '3室' }],
    s,
    '',
    '',
    '',
    true,
  )
  assert.deepEqual(
    columns.docs[0].claims.map(c => c.key),
    ['bedrooms', 'bed'],
  )
  const projected = newDoc({ text: '虚构房源甲可以改为4个独立卧室。', targets: [e.id] })
  const proposal = mergeReadings(
    s,
    projected,
    [
      {
        text: projected.text,
        reading: {
          key: 'a',
          summary: '',
          nodes: [],
          observations: [{ ...observation, quote: '4个独立卧室' }],
          tags: [],
          links: [],
          ideas: [],
        },
      },
    ],
    'synthetic',
  )
  assert.equal(proposal.omitted, 1)
  assert(!sample('购置总成本166万，税费另付').docs[0].claims.some(c => c.key === 'cost'))
})
