import test from 'node:test'
import assert from 'node:assert/strict'
import { asState, newDoc, newEntity, makeProfile, makeMetric, makeClaim } from '../src/core/model.ts'
import { fieldFor } from '../src/core/fields.ts'
import { decide } from '../src/engines/decision/index.ts'
import { cohort } from '../src/engines/decision/cohort.ts'
import { conditionalTrial } from '../src/engines/decision/conditional.ts'
import { study } from '../src/engines/cognition/hypotheses/index.ts'
import { heldOut } from '../src/engines/cognition/hypotheses/partition.ts'
import { present } from '../src/backend/views/hypotheses.ts'

const date = '2040-04-04'
const x = fieldFor('灰阶起点', '道', []),
  y = fieldFor('支架终点', '道', [])
function setup(mode = '平移') {
  const p = makeProfile('虚构试验室')
  p.metrics = []
  const entities = Array.from({ length: 132 }, (_, i) => ({
    ...newEntity('滑架' + i, '房源'),
    id: 'rail_' + i,
  }))
  let a = 0,
    b = 0
  const docs = entities.flatMap((e, i) => {
    const hold = heldOut('s:' + e.id)
    const idx = hold ? b++ : a++
    const base = mode === '常量' ? 1 + (idx % 3) : 5 + (idx % 44)
    const delta = mode === '比例' ? 0 : mode === '小数' ? 0.1 : 6
    const extra =
      mode === '比例' ? 2.5 * base : base + delta + (hold && (mode === '反向' || idx === 5) ? 12 : 0)
    return [x, mode === '异单位' ? fieldFor('支架终点', '伏特', []) : y].flatMap((axis, j) => {
      if (hold && j && mode === '缺少对照' && idx >= 7) return []
      const value = j ? extra : base
      const quote = axis.label + ' ' + value + axis.unit
      return [
        newDoc({
          id: 'fixture_' + i + '_' + j,
          title: '滑架 ' + i + ' 记录 ' + j,
          origin: '虚构量程' + i + '_' + j,
          targets: [e.id],
          date: j && mode === '错期' ? '2040-04-03' : date,
          text: e.name + '。' + quote + '。',
          claims: [makeClaim(e.id, axis, value, { quote, extraction: '原句' })],
        }),
      ]
    })
  })
  const s = asState([p, ...entities, ...docs])
  const d = decide(s, 1, { date }),
    b0 = study(s, d)
  return { s, d, b: b0, check: b0.overlap[0] }
}

test('同日两种量的重叠是可反驳的提醒，保留偏离原话和两边的样本，不额外计入显著项', () => {
  const { s, d, b, check } = setup()
  assert.equal(b.overlap.length, 1)
  assert.equal(check.plan.mode, '差值')
  assert.equal(Math.abs(check.plan.value), 6)
  assert.equal(check.initial.yes, check.initial.rows.length)
  assert.equal(check.test.yes, check.test.rows.length - 1)
  assert.equal(b.stats.overlap.flagged, 1)
  assert.equal(b.stats.tested, b.models.length + b.arithmetic.length + b.phrases.length)
  const t = b.models.find(v => v.proposal.cause.type === '数值' && v.vote.state === '支持复现')
  assert(t?.dependency?.exact)
  assert.match(conditionalTrial(d, b.part, t, '越低越好').hold, /重叠/)
  assert.equal(b.stats.structures, 0)
  const list = present(d, b, { filter: '读数重叠' })
  assert.equal(list.total, 1)
  assert.equal(list.rows[0].scoreable, false)
  assert.equal(list.rows[0].adjusted, null)
  assert.equal(list.rows[0].state, '待查线索')
  for (const [evidence, n] of [
    ['反例', 1],
    ['发现组', check.initial.yes],
    ['支持', check.test.yes],
    ['留出组', check.test.rows.length],
  ] as const) {
    const v = present(d, b, { key: check.plan.key, evidence }).detail
    assert(v && v.family === 'overlap')
    assert.equal(v.evidence.total, n)
    for (const row of v.evidence.rows) {
      assert.equal(row.refs.length, 2)
      for (const proof of row.refs) assert(s.docs.find(w => w.id === proof.doc)!.text.includes(proof.quote))
    }
  }
  assert.equal(study({ ...s, docs: s.docs.toReversed() }, d).overlap[0].plan.key, check.plan.key)
})
test('正比例、小数平移可辨识。留出反向不重拟合，不用错时点、少数档位或异单位凑证据', () => {
  const p = setup('比例').check
  assert.equal(p.plan.mode, '倍数')
  assert([0.4, 2.5].includes(p.plan.value))
  assert(p.withhold)
  assert(setup('小数').check.withhold)
  const plain = setup().check
  const reversed = setup('反向').check
  assert.equal(reversed.plan.key, plain.plan.key)
  assert.equal(reversed.status, '留出偏离')
  assert.equal(reversed.test.yes, 0)
  assert(!reversed.withhold)
  const few = setup('缺少对照').check
  assert.equal(few.status, '留出不足')
  assert.equal(few.test.rows.length, 7)
  assert.equal(few.test.gaps.left + few.test.gaps.right + 7, plain.test.rows.length)
  for (const mode of ['异单位', '错期', '常量']) assert.equal(setup(mode).b.overlap.length, 0)
})

test('两项可能重叠时只暂缓后选自动权重，单独使用和已明确的用户权重不变', () => {
  const { d, s } = setup()
  const items = d.candidates.map(c => ({ ...c, trial: true }))
  assert.equal(items.length, 2)
  const both = cohort(
    s,
    d.official,
    items.map(c => ({ ...c })),
    d.level,
  )
  assert.equal(both.metrics.length, 1)
  assert(both.held.some(h => h.reason.includes('可复算')))
  for (const item of items) {
    const one = cohort(s, d.official, [{ ...item }], d.level)
    assert.equal(one.metrics.length, 1)
  }
  s.profile.metrics = [
    makeMetric(x.key, x.label, x.unit, 50, 0, 3),
    makeMetric(y.key, y.label, y.unit, 60, 0, 7),
  ]
  const custom = decide(s, 2, { date })
  assert.equal(custom.trial, false)
  assert.deepEqual(
    custom.result.metrics.map(c => c.weight),
    [3, 7],
  )
  assert(study(s, custom).overlap[0].withhold)
})
