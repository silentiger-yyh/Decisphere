import test from 'node:test'
import assert from 'node:assert/strict'
import { makeClaim, makeMetric, makeProfile, newDoc, newEntity, asState, day } from '../src/core/model.ts'
import { analyze, groupSources } from '../src/core/engine.ts'
import { sourceAddress } from '../src/core/lineage.ts'
import { evidenceReport } from '../src/engines/decision/evidence.ts'

const topic =
  '云麦庭物业管理处公示，青鹭小区北侧连廊因设备检修，周二晚间20:00至22:00暂停通行，推车的住户请沿东侧便道绕行至车库入口，实测需增加步行时间约12.5分钟。'
const copy = topic.replace('请沿', '请大家沿').replace('约12', '约为12')
const a = newEntity('云麦庭虚构甲', '房源'),
  b = newEntity('云麦庭虚构乙', '房源')
const m = makeMetric('detour', '绕行', '分钟', 0, 30, 40)
function doc(text = topic, price = 12.5) {
  return newDoc({
    text,
    title: '虚构通告',
    check: '已核实',
    source: '虚构站甲',
    targets: [a.id],
    claims: [makeClaim(a.id, m, price)],
  })
}
test('跨站转载 · 网址只去跟踪参数，正文轻改仅保守计一次，不产生额外互证', () => {
  const p = makeProfile()
  p.metrics = [m]
  const x = { ...doc(), url: 'https://test.invalid/post?id=7&utm_campaign=A#段落' }
  const y = { ...doc('网页更新'), url: 'https://test.invalid/post?id=7' }
  const z = { ...doc(copy), url: 'https://else.invalid/7', source: '另一个虚构站' }
  assert.equal(sourceAddress(x.url), y.url)
  assert.notEqual(sourceAddress(y.url), sourceAddress('https://test.invalid/post?id=8'))
  assert.notEqual(
    sourceAddress('https://test.invalid/#/item/3'),
    sourceAddress('https://test.invalid/#/item/4'),
  )
  const s = asState([p, a, x, y, z])
  const links = analyze(s)
  assert.equal(links.members.size, 1)
  assert(links.lineage.suspected.has(links.group.get(x.id)!))
  assert.match(links.lineage.reasons.get(z.id)!.join(''), /疑似/)
  assert.equal(evidenceReport(links.leader!).corroborated, 0)
  assert.equal(links.leader!.cells[0].used.length, 3)
  const separate = { ...z, independent: '独立实测记录，有单独时间与手记' }
  assert.equal(analyze({ ...s, docs: [x, y, separate] }).leader!.cells[0].count, 2)
  assert.equal(groupSources([x, { ...z, independent: '现场记录', url: x.url }]).members.size, 1)
})
test('近似归并禁区 · 地点、对象、时段、否定、数值、日期、独立实测不同', () => {
  const x = doc()
  for (const y of [
    doc(copy.replace('北侧', '西侧')),
    doc(copy.replace('青鹭', '沙鹭')),
    doc(copy.replace('12.5', '125')),
    doc(copy.replace('周二', '周三')),
    doc(copy.replace('20:00', '20:10')),
    doc(copy.replace('暂停通行', '未暂停通行')),
    { ...doc(copy), targets: [b.id], claims: [] },
    { ...doc(copy), date: day(-1) },
    { ...doc(copy), channel: '实地考察' as const },
  ])
    assert.equal(groupSources([x, y]).members.size, 2, y.text)
  x.text = copy
  assert.equal(groupSources([x, doc(copy)]).suspected.size, 0)
})
test('相同来源的冲突仍在，两份空正文不推定同源；超长文本跳过近似检查有计数', () => {
  const p = makeProfile()
  p.metrics = [m]
  const x = { ...doc(), origin: '同一公告' },
    y = { ...doc('修订过的数字为36分钟', 36), origin: x.origin }
  const r = analyze(asState([p, a, x, y])).rows[0]
  assert.equal(r.cells[0].flag, '冲突')
  assert.equal(r.cells[0].used.length, 2)
  assert.equal(groupSources([doc(''), doc('')]).members.size, 2)
  assert.equal(groupSources([doc(topic.repeat(90))]).limited, 1)
})
