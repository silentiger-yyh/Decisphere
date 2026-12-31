import assert from 'node:assert/strict'
import { setTimeout as tick } from 'node:timers/promises'
import { day } from '../src/core/model.ts'

// Start at the desktop command boundary. No seeded references, assigned
// subjects or advanced search. The only link is a late unstructured note.
export async function lateBridge(api) {
  const send = api.run
  const note = async (text, date) => send('collect', { date: day(-date), text })
  const find = async () => {
    for (let i = 0; i < 160; i++) {
      const response = await send('discovery', { kind: '多步路径' })
      if (response.ready) {
        assert.equal(response.totals.delivered, 0)
        return response.rows.filter(t => t.via.includes('筠波栈桥') && t.via.includes('YC-526'))
      }
      await tick(50)
    }
    throw Error('服务未完成分析')
  }
  await send('create', { city: '武汉市', title: '条件关联 · 合成回放' })
  await note('听邻居介绍，沿街这套要再看看。', 10)
  await note('家里老人每周四 19:25 要从筠波栈桥回家。', 9)
  await note('设备 YC-526 每周四 18:00 至 20:30 停用。', 8)
  await note('设备 YC-5269 本月取消检修，恢复正常。', 7)
  assert.equal((await find()).length, 0)
  const prior = (await send('overview')).heroScore
  await note('公示栏上写着筠波栈桥的无障碍直梯编号为 YC-526。', 6)
  const actual = await find()
  assert.equal(actual.length, 1)
  assert.equal(actual[0].type, '时间相交')
  assert.equal(actual[0].anchors.length, 3)
  assert(actual[0].time?.rows[0].dots.length === 1)
  const pointer = actual[0].anchors[1].doc
  assert.equal(
    actual[0].anchors.some(t => t.quote.includes('YC-5269')),
    false,
  )
  for (const a of actual[0].anchors) {
    const page = await send('source', { id: a.doc })
    assert.equal(a.quote, page.text.slice(a.start, a.start + a.quote.length))
    assert.equal(a.runs.map(v => v.body).join(''), a.quote)
  }
  await note('服务中心更正，YC-526 检修已取消，恢复原安排。', 1)
  const withCorrection = await find()
  assert(withCorrection.some(t => t.anchors.some(r => r.role === '核对变更' && r.quote.includes('已取消'))))
  await send('validity', { id: pointer, active: false })
  assert.equal((await find()).length, 0)
  await send('validity', { id: pointer, active: true })
  assert((await find()).length > 0)
  assert.equal((await send('overview')).heroScore, prior)
  console.log(
    'Late bridge · absent → grounded → exception linked → removed → restored, no model submission or score change',
  )
}
