import test from 'node:test'
import assert from 'node:assert/strict'
import { newDoc, newEntity, makeProfile, makeClaim, day, asState } from '../src/core/model.ts'
import { reviewQueue, previewReview } from '../src/core/review.ts'
import { analyze } from '../src/core/engine.ts'
function setUp() {
  const p = makeProfile()
  p.metrics = p.metrics.slice(0, 1)
  const cost = p.metrics[0]
  cost.limit = 400
  const h = newEntity('云川里 301', '房源')
  const one = makeClaim(h.id, cost, 380),
    two = makeClaim(h.id, cost, 420)
  const d = newDoc({ text: '初次报 420，更正到 380 万', title: '混合笔记', claims: [one, two] })
  const a = analyze(asState([p, h, d]))
  const queue = reviewQueue(a)
  return { p, h, d, a, queue }
}
test('同份材料可只核实、否定指定读数。预览不污染原件，少核一条冲突就仍然存在', () => {
  const { a, queue: q, h, d } = setUp()
  assert.equal(a.leader, undefined)
  const both = previewReview(a, q, {
    [q[0].id]: { status: '已核实', date: '' },
    [q[1].id]: { status: '已否定', date: '' },
  })
  assert.equal(both.put.length, 1)
  assert.equal(both.put[0].check, '待核实')
  assert.equal(both.after.leader?.entity.id, h.id)
  assert.equal(both.after.leader?.cells[0].val, 380)
  assert.equal(both.diffs.length, 1)
  assert.equal(d.claims[0].check, undefined)
  const only = previewReview(a, q, { [q[0].id]: { status: '已核实', date: '' } })
  assert.equal(only.after.rows[0].cells[0].flag, '冲突')
  assert.equal(only.after.leader, undefined)
})
test('核对队列必须尊重所选范围、日期、原始对象和城市', () => {
  const { a, d } = setUp()
  d.date = ''
  const q = reviewQueue(a, [d.id])
  assert.equal(reviewQueue(a, ['other']).length, 0)
  assert.throws(() => previewReview(a, q, { [q[0].id]: { status: '已核实', date: '' } }), /日期/)
  const r = previewReview(a, q, { [q[0].id]: { status: '已核实', date: day(-1) } })
  assert.equal(r.put[0].date, '')
  assert.equal(r.put[0].claims[0].observedOn, day(-1))
  assert.equal(r.put[0].claims[1].observedOn, undefined)
  d.text = '位于重庆市渝北区'
  assert.throws(
    () => previewReview(a, reviewQueue(a), { [q[0].id]: { status: '已核实', date: day() } }),
    /城市/,
  )
  assert.throws(() => previewReview(r.after, q, { [q[1].id]: { status: '已否定', date: '' } }), /改变/)
})
