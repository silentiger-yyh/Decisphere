import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { Store } from '../src/backend/persistence/storage.ts'
import { makeProfile, commute, day, makeClaim, newDoc, newEntity, asState } from '../src/core/model.ts'
import { analyze } from '../src/core/engine.ts'
import { discover } from '../src/core/extract.ts'
import { archiveIndex, archiveResults, emptyFilters } from '../src/core/archive.ts'
import { mine } from '../src/core/mining.ts'
import { reviewQueue, previewReview } from '../src/core/review.ts'
import { relationScene } from '../src/core/geometry.ts'
import { routes } from '../src/core/traces.ts'
const timings = {}
function measure(label, fn) {
  const t = performance.now(),
    r = fn()
  timings[label] = +(performance.now() - t).toFixed(1)
  return r
}
const db = new Store(':memory:', false)
const sid = db.newSpace('武汉市', '规模回归测试，纯合成')
const p = makeProfile()
const trip = commute('小满', '工作点', 10, 60)
p.metrics = [p.metrics[0], trip]
p.metrics[0].limit = 400
const n = 100,
  total = 10000
const homes = Array.from({ length: n }, (_, i) => newEntity('仿真小区 ' + (i + 1) + ' 栋 1201', '房源'))
const all = Array.from({ length: total }, (_, i) => {
  const t = i % n,
    person = homes[t],
    date = day(-Math.floor(i / n)),
    price = 320 + t
  const amount = 19 + (t % 28)
  return newDoc({
    title: '虚构资料 ' + i,
    date,
    text: person.name + ' 购置总成本 ' + price + ' 万，去工作点 ' + amount + ' 分钟。记录日 ' + date + '。',
    origin: '编号 ' + i,
    targets: [person.id],
    claims: [makeClaim(person.id, p.metrics[0], price), makeClaim(person.id, trip, amount)],
    check: i >= total - 200 ? '待核实' : '已核实',
  })
})
measure('save', () => {
  db.save(sid, 1, { title: '第一批', put: [p, ...homes, ...all.slice(0, 5000)] })
  db.save(sid, 2, { title: '第二批', put: all.slice(5000) })
})
const s = measure('read', () => asState(db.items(sid)))
const a = measure('analyze', () => analyze(s))
assert.equal(a.members.size, 10000)
assert.equal(a.rows.length, n)
assert.equal(a.ready.length, 81)
assert.equal(a.leader?.entity.id, homes[0].id)
const archive = measure('archiveIndex', () => archiveIndex(s, a.asOf))
const hit = measure('findByTerms', () =>
  archiveResults(archive.records, { ...emptyFilters, q: '仿真小区 购置总成本 321万' }),
)
assert.equal(hit.results.length, 100)
const timeHit = measure('findByMonth', () =>
  archiveResults(archive.records, {
    ...emptyFilters,
    basis: '发生日',
    month: day(-12).slice(0, 7),
    target: homes[19].id,
  }),
)
assert(timeHit.results.length > 0 && timeHit.results.every(t => t.date.startsWith(day(-12).slice(0, 7))))
const graph = measure('scene', () => relationScene(s, a, homes[99].id))
assert.equal(graph.nodes.length, n + 1)
assert.equal(graph.links.length, n * 2) // Each trip has a set of checked sources and a separate pending set.
assert.equal(graph.links.find(t => t.from === homes[0].id && !t.hypothetical).docs.length, 98)
assert.equal(graph.links.find(t => t.from === homes[0].id && t.hypothetical).docs.length, 2)
measure('routes', () => routes(a, homes[0].id))
measure('discover', () => discover(s))
measure('mine', () => mine(s))
const q = measure('review', () => reviewQueue(a))
assert.equal(q.length, 400)
const preview = measure('preview', () => previewReview(a, q, { [q[0].id]: { date: '', status: '已核实' } }))
assert.equal(preview.after.firstKey, a.firstKey)
const backup = measure('backup', () => db.backup(sid))
const fork = measure('restoreCopy', () => db.importBackup(backup))
const copy = asState(db.items(fork))
assert.equal(copy.docs.length, total)
assert.equal(db.references(sid, homes[0].id).length, 2)
assert.deepEqual(
  analyze(copy).rows.map(x => [x.entity.id, x.match, x.gate]),
  a.rows.map(x => [x.entity.id, x.match, x.gate]),
)
assert.equal(asState(db.items(fork, 2)).docs.length, 5000)
assert.equal(asState(db.items(sid, 2)).docs.length, 5000)
db.db.close()
console.log(
  'PASS 纯合成 10,000 份资料，20,000 项观测，100 套候选，81 套过门槛。重复图边保留来源，备份恢复逐项一致。',
)
console.log('本次本机耗时 ms · Node 内存数据库，未计浏览器和磁盘开销', timings)
